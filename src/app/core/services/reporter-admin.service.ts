import { Injectable, inject } from '@angular/core';
import { AuthService } from './auth.service';

export interface ReporterRow {
  user_id: string;
  name: string;
  email: string;
  status: 'pending' | 'approved' | 'suspended';
  area: string | null;
  confirmed: boolean;
}

export interface TrialRow { user_id: string; lifted: boolean; active: boolean; approved: number; waiting: number; approved_needed: number; max_waiting: number; }

export interface VerificationRow {
  user_id: string; name: string; email: string; phone: string;
  id_type: 'voter_id' | 'driving_licence' | 'pan' | 'press_card';
  id_last4: string; selfie_code: string; status: string; has_proof: boolean;
  about: string | null; referral: string | null; reason: string | null;
  submitted_at: string; duplicate: boolean;
}
export interface VerificationDocs { front: string; back: string; selfie: string; proof: string | null; proofIsPdf: boolean; }
export type VerificationAction = 'approve' | 'reject' | 'better_photo';

const BUCKET = 'reporter-verification';

@Injectable({ providedIn: 'root' })
export class ReporterAdminService {
  private readonly auth = inject(AuthService);

  /** Creates the account; the database trigger adds the pending profile. */
  async apply(name: string, email: string, password: string, language: 'hi' | 'en'): Promise<boolean> {
    const { data, error } = await this.auth.db.auth.signUp({
      email,
      password,
      options: {
        data: { reporter_application: 'true', display_name: name, preferred_language: language },
      },
    });
    if (data.session) await this.auth.signOut();
    // An existing email gets the same answer, so accounts cannot be discovered.
    return !error || error.code === 'user_already_exists';
  }

  async list(): Promise<ReporterRow[] | null> {
    const { data, error } = await this.auth.db.rpc('admin_list_reporters');
    return error ? null : (data as ReporterRow[]);
  }

  async listVerifications(): Promise<VerificationRow[] | null> {
    const { data, error } = await this.auth.db.rpc('admin_list_verifications', { p_status: 'submitted' });
    return error ? null : (data as VerificationRow[]);
  }

  /** The database records the view in the audit log, then we make links that expire in 60 seconds. */
  async documents(userId: string): Promise<VerificationDocs | null> {
    const { data, error } = await this.auth.db.rpc('admin_verification_paths', { p_user_id: userId });
    if (error || !data) return null;
    const sign = async (path: string | null): Promise<string | null> => {
      if (!path) return null;
      const result = await this.auth.db.storage.from(BUCKET).createSignedUrl(path, 60);
      return result.data?.signedUrl ?? null;
    };
    const [front, back, selfie, proof] = await Promise.all([
      sign(data.front), sign(data.back), sign(data.selfie), sign(data.proof),
    ]);
    if (!front || !back || !selfie) return null;
    return { front, back, selfie, proof, proofIsPdf: String(data.proof ?? '').endsWith('.pdf') };
  }

  /** Decides, then deletes the stored files. `cleaned` is false if a file could not be deleted. */
  async decide(
    userId: string, action: VerificationAction, reason: string | null, area: string | null,
  ): Promise<{ ok: boolean; cleaned: boolean }> {
    const { data, error } = await this.auth.db.rpc('admin_decide_verification', {
      p_user_id: userId, p_action: action, p_reason: reason, p_area: area,
    });
    if (error) return { ok: false, cleaned: false };
    const paths = (data as string[]) ?? [];
    if (!paths.length) return { ok: true, cleaned: true };
    const removed = await this.auth.db.storage.from(BUCKET).remove(paths);
    return { ok: true, cleaned: !removed.error };
  }

  async trials(): Promise<TrialRow[] | null> {
    const { data, error } = await this.auth.db.rpc('admin_reporter_trials');
    return error ? null : (data as TrialRow[]);
  }

  async setTrialLifted(id: string, lifted: boolean): Promise<boolean> {
    const { error } = await this.auth.db.rpc('admin_set_trial_lifted', { p_user_id: id, p_lifted: lifted });
    return !error;
  }

  async manage(id: string, action: string, area: string | null = null): Promise<boolean> {
    const { error } = await this.auth.db.rpc('admin_manage_reporter', {
      p_user_id: id,
      p_action: action,
      p_area: area,
    });
    return !error;
  }
}
