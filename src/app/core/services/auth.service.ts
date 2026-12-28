import { Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { appConfig } from '../config/app.config';

/** The one answer the database gives after sign-in. The app routes only by this. */
export type AccountRole = 'admin' | 'reporter' | 'reporter_pending' | 'none';

export type SignInResult =
  | { status: 'verify'; factorId: string }
  | { status: 'enroll' }
  | { status: 'done' }
  | { status: 'reporter' }
  | { status: 'pending' }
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

  /** The signed-in Supabase client, shared with the reporter and admin data services. */
  get db(): SupabaseClient {
    return this.client;
  }

  /**
   * Asks the database for this account's role. If the role function is not installed yet
   * (migration not applied), it falls back to the old admin-only check, so admin sign-in
   * keeps working.
   */
  async getRole(): Promise<AccountRole> {
    if (!this.supabase) return 'none';
    const { data, error } = await this.supabase.rpc('get_my_role');
    if (!error) {
      return data === 'admin' || data === 'reporter' || data === 'reporter_pending' ? data : 'none';
    }
    const { data: hasRole, error: legacyError } = await this.supabase.rpc('has_admin_role');
    return !legacyError && hasRole === true ? 'admin' : 'none';
  }

  /**
   * Password step. The database decides the role:
   *  - admin: continues to the authenticator-code step
   *  - reporter: signed in, password only (the session is kept; the password never is)
   *  - reporter_pending: signed out again, the caller shows "waiting for approval"
   *    (unless keepPendingSession is true: the verified-reporter application screen needs
   *    the session to show the status and to upload documents)
   *  - anything else: signed out with the same generic answer as a wrong password
   */
  async signIn(email: string, password: string, keepPendingSession = false): Promise<SignInResult> {
    const { error } = await this.client.auth.signInWithPassword({ email, password });
    if (error) return { status: 'denied' };

    const role = await this.getRole();
    if (role === 'reporter') {
      this.email.set(email);
      return { status: 'reporter' };
    }
    if (role === 'reporter_pending') {
      if (!keepPendingSession) await this.signOut();
      return { status: 'pending' };
    }
    if (role !== 'admin') {
      await this.signOut();
      return { status: 'denied' };
    }

    this.email.set(email);
    // Testing switch: when the admin two-step check is paused in the database, password is enough.
    if (!(await this.mfaRequired())) return { status: 'done' };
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

  /**
   * Whether admins must pass the authenticator code. The database owns this switch
   * (app_settings 'admin_mfa'). Anything other than a clear "false" means required, so a
   * missing function or a failed call can never turn the check off.
   */
  private async mfaRequired(): Promise<boolean> {
    if (!this.supabase) return true;
    const { data, error } = await this.supabase.rpc('admin_mfa_required');
    if (error) return true;
    return data !== false;
  }

  /** True only for a live session that passed MFA (unless paused) and that the database says is an admin. */
  async isAdminVerified(): Promise<boolean> {
    if (!this.supabase) return false;
    const { data: sessionData } = await this.supabase.auth.getSession();
    if (!sessionData.session) return false;
    if (await this.mfaRequired()) {
      const { data: aal } = await this.supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aal?.currentLevel !== 'aal2') return false;
    }
    const { data, error } = await this.supabase.rpc('is_admin');
    if (error || data !== true) return false;
    this.email.set(sessionData.session.user.email ?? '');
    return true;
  }

  /** True only for a live session that the database says belongs to an approved reporter. */
  async isReporterVerified(): Promise<boolean> {
    if (!this.supabase) return false;
    const { data: sessionData } = await this.supabase.auth.getSession();
    if (!sessionData.session) return false;
    if ((await this.getRole()) !== 'reporter') return false;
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
