import { Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { appConfig } from '../config/app.config';

export type SignInResult =
  | { status: 'verify'; factorId: string }
  | { status: 'enroll' }
  | { status: 'done' }
  | { status: 'denied' };

export interface TotpEnrollment {
  factorId: string;
  qrCode: string;
  secret: string;
}

export interface AdminStats {
  published: number;
  review: number;
  devices: number;
  errors: number;
}

export interface NotificationQueueItem {
  id: string;
  type: string;
  status: string;
  title: string | null;
  language: string | null;
  created_at: string;
  processed_at: string | null;
  last_error: string | null;
}

export interface NotificationOverview {
  enabled: boolean;
  updated_at: string | null;
  counts: Record<string, number>;
  recent: NotificationQueueItem[];
}

/**
 * Admin authentication. The browser checks here are for user experience only;
 * real enforcement is done by Supabase Auth, is_admin() and row level security.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly supabase: SupabaseClient | null = this.isBrowser
    ? createClient(appConfig.supabaseUrl, appConfig.supabasePublishableKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false,
          flowType: 'pkce',
          storageKey: 'newsgpt-admin-auth',
        },
      })
    : null;

  readonly email = signal('');

  private get client(): SupabaseClient {
    if (!this.supabase) throw new Error('Authentication is only available in the browser.');
    return this.supabase;
  }

  /** Password step. Non-admin accounts are signed out immediately with a generic result. */
  async signIn(email: string, password: string): Promise<SignInResult> {
    const { error } = await this.client.auth.signInWithPassword({ email, password });
    if (error) return { status: 'denied' };

    const { data: hasRole, error: roleError } = await this.client.rpc('has_admin_role');
    if (roleError || hasRole !== true) {
      await this.signOut();
      return { status: 'denied' };
    }

    this.email.set(email);
    const { data: aal } = await this.client.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal?.currentLevel === 'aal2') return { status: 'done' };

    const { data: factors } = await this.client.auth.mfa.listFactors();
    const totp = factors?.totp?.find((f) => f.status === 'verified');
    return totp ? { status: 'verify', factorId: totp.id } : { status: 'enroll' };
  }

  async startEnrollment(): Promise<TotpEnrollment | null> {
    // Clear half-finished attempts so repeated tries do not pile up factors.
    const { data: factors } = await this.client.auth.mfa.listFactors();
    for (const f of factors?.all ?? []) {
      if (f.factor_type === 'totp' && f.status === 'unverified') {
        await this.client.auth.mfa.unenroll({ factorId: f.id });
      }
    }
    const { data, error } = await this.client.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: `NewsGPT admin ${new Date().toISOString().slice(0, 10)}`,
    });
    if (error || !data?.totp) return null;
    return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret };
  }

  /** Verifies a 6-digit code for an enrolled (or just enrolled) factor, raising the session to aal2. */
  async verifyCode(factorId: string, code: string): Promise<boolean> {
    const { data: challenge, error } = await this.client.auth.mfa.challenge({ factorId });
    if (error || !challenge) return false;
    const { error: verifyError } = await this.client.auth.mfa.verify({
      factorId,
      challengeId: challenge.id,
      code,
    });
    return !verifyError;
  }

  /** True only for a live session that passed MFA and that the database itself says is an admin. */
  async isAdminVerified(): Promise<boolean> {
    if (!this.supabase) return false;
    const { data: sessionData } = await this.supabase.auth.getSession();
    if (!sessionData.session) return false;
    const { data: aal } = await this.supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal?.currentLevel !== 'aal2') return false;
    const { data, error } = await this.supabase.rpc('is_admin');
    if (error || data !== true) return false;
    this.email.set(sessionData.session.user.email ?? '');
    return true;
  }

  async loadStats(): Promise<AdminStats | null> {
    const { data, error } = await this.client.rpc('admin_dashboard_stats');
    return error ? null : (data as AdminStats);
  }

  async loadNotificationOverview(): Promise<NotificationOverview | null> {
    const { data, error } = await this.client.rpc('admin_notification_overview', {
      recent_limit: 20,
    });
    return error ? null : (data as NotificationOverview);
  }

  /** The admin master switch: true allows notifications for everyone, false pauses them. */
  async setNotificationsAllowed(allow: boolean): Promise<boolean> {
    const { error } = await this.client.rpc('admin_set_notifications', {
      allow_notifications: allow,
    });
    return !error;
  }

  async signOut(): Promise<void> {
    if (!this.supabase) return;
    await this.supabase.auth.signOut();
    this.email.set('');
  }
}