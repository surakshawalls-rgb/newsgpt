import { Injectable, inject, signal } from '@angular/core';
import { AuthService } from './auth.service';

export interface DashboardStory { id: string; headline: string; status: string; views: number; }
export interface ReporterAlert {
  id: string; kind: 'approved' | 'rejected'; headline: string;
  reason: string | null; read_at: string | null; created_at: string;
}
export interface TrialStatus {
  active: boolean; lifted: boolean; waiting: number; approved: number;
  max_waiting: number; approved_needed: number; remaining: number;
}
export interface MyProfile { display_name: string; coverage_area: string | null; preferred_language: 'hi' | 'en'; }

@Injectable({ providedIn: 'root' })
export class ReporterPortalService {
  private readonly auth = inject(AuthService);
  readonly unread = signal(0);

  private async call<T>(fn: string, args?: Record<string, unknown>): Promise<T | null> {
    const { data, error } = await this.auth.db.rpc(fn, args);
    return error ? null : (data as T);
  }

  dashboard() { return this.call<DashboardStory[]>('reporter_dashboard'); }
  profile() { return this.call<MyProfile>('reporter_my_profile'); }
  trial() { return this.call<TrialStatus>('reporter_trial_status'); }

  async alerts(): Promise<ReporterAlert[] | null> {
    const rows = await this.call<ReporterAlert[]>('reporter_list_alerts');
    if (rows) this.unread.set(rows.filter((a) => !a.read_at).length);
    return rows;
  }

  async markRead(ids: string[]): Promise<void> {
    const { error } = await this.auth.db.rpc('reporter_mark_alerts_read', { p_ids: ids });
    if (!error) this.unread.set(0);
  }

  async saveProfile(name: string, language: string): Promise<boolean> {
    const { error } = await this.auth.db.rpc('reporter_update_profile', { p_name: name, p_language: language });
    return !error;
  }
}
