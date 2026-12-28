import { Injectable, inject, signal } from '@angular/core';
import { AuthService } from './auth.service';
import { IdType, SubmitProblem, mapSubmitError } from '../utils/apply-validation';

export type VerificationStatus = 'none' | 'submitted' | 'needs_better_photo' | 'approved' | 'rejected';

export interface MyVerification {
  status: VerificationStatus;
  reason: string | null;
}

export type SignUpResult =
  | { ok: 'signed_in' | 'check_email' }
  | { error: 'weak_password' | 'rate_limited' | 'captcha' | 'failed' };

export interface SubmitInput {
  phone: string;
  idType: IdType;
  idNumber: string;
  front: string;
  back: string;
  selfie: string;
  proof: string | null;
  about: string | null;
  referral: string | null;
  consent: boolean;
}

export type SubmitResult = { ok: true } | { ok: false; problem: SubmitProblem };

/** Why the last upload failed, so the screen does not blame the internet for a server refusal. */
export type UploadProblem = 'network' | 'too_large' | 'refused' | 'other';

export function classifyUploadError(error: { message?: string; statusCode?: string | number; status?: number }): UploadProblem {
  const text = (error.message ?? '').toLowerCase();
  const status = Number(error.statusCode ?? error.status ?? 0);
  if (status === 413 || text.includes('too large') || text.includes('exceeded the maximum')) return 'too_large';
  if (text.includes('failed to fetch') || text.includes('network') || text.includes('timeout')) return 'network';
  if (status === 400 || status === 401 || status === 403 || status === 404 || text.includes('row-level security') || text.includes('permission') || text.includes('not found') || text.includes('unauthorized')) return 'refused';
  return 'other';
}

const BUCKET = 'reporter-verification';
const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

/**
 * Everything the verified-reporter application talks to Supabase for. Every rule is checked
 * again by the database; nothing here decides who becomes a reporter. ID numbers and file
 * paths are never logged.
 */
@Injectable({ providedIn: 'root' })
export class ReporterApplyService {
  private readonly auth = inject(AuthService);

  /** Set by uploadFile: null after a good upload. */
  readonly lastUploadProblem = signal<UploadProblem | null>(null);

  /**
   * Creates the account (a database trigger adds the pending reporter row). The session is
   * kept, because the next steps upload documents as this user. With email confirmation turned
   * on in Supabase there is no session yet: the answer is "check_email". An email that already
   * exists gets the same answer, so accounts cannot be discovered.
   */
  async signUp(input: {
    name: string;
    email: string;
    password: string;
    language: 'hi' | 'en';
    captchaToken?: string;
  }): Promise<SignUpResult> {
    const { data, error } = await this.auth.db.auth.signUp({
      email: input.email,
      password: input.password,
      options: {
        data: {
          reporter_application: 'true',
          display_name: input.name,
          preferred_language: input.language,
        },
        ...(input.captchaToken && { captchaToken: input.captchaToken }),
      },
    });
    if (error) {
      if (error.code === 'user_already_exists') return { ok: 'check_email' };
      if (error.code === 'weak_password') return { error: 'weak_password' };
      if (error.status === 429 || error.code === 'over_request_rate_limit' || error.code === 'over_email_send_rate_limit') {
        return { error: 'rate_limited' };
      }
      if (error.code === 'captcha_failed') return { error: 'captcha' };
      return { error: 'failed' };
    }
    return { ok: data.session ? 'signed_in' : 'check_email' };
  }

  /** A random 4-digit code to write on paper for the selfie. Only for a pending reporter. */
  async selfieCode(): Promise<string | null> {
    const { data, error } = await this.auth.db.rpc('reporter_get_selfie_code');
    return error || typeof data !== 'string' ? null : data;
  }

  async myVerification(): Promise<MyVerification | null> {
    const { data, error } = await this.auth.db.rpc('reporter_my_verification');
    if (error || !data) return null;
    const row = data as { status?: VerificationStatus; reason?: string | null };
    return { status: row.status ?? 'none', reason: row.reason ?? null };
  }

  /** Uploads one document into this applicant's own folder of the private bucket. */
  async uploadFile(file: Blob, contentType: string): Promise<string | null> {
    this.lastUploadProblem.set(null);
    const extension = EXTENSIONS[contentType];
    if (!extension) return this.failUpload('other');
    const { data: sessionData } = await this.auth.db.auth.getSession();
    const userId = sessionData.session?.user.id;
    if (!userId) return this.failUpload('refused');

    const path = `${userId}/${crypto.randomUUID()}.${extension}`;
    const { error } = await this.auth.db.storage
      .from(BUCKET)
      .upload(path, file, { contentType, upsert: false, cacheControl: '0' });
    if (error) return this.failUpload(classifyUploadError(error as { message?: string; statusCode?: string | number }));
    return path;
  }

  private failUpload(problem: UploadProblem): null {
    this.lastUploadProblem.set(problem);
    return null;
  }

  async submit(input: SubmitInput): Promise<SubmitResult> {
    const { error } = await this.auth.db.rpc('reporter_submit_verification', {
      p_phone: input.phone,
      p_id_type: input.idType,
      p_id_number: input.idNumber,
      p_front: input.front,
      p_back: input.back,
      p_selfie: input.selfie,
      p_proof: input.proof,
      p_about: input.about,
      p_referral: input.referral,
      p_consent: input.consent,
    });
    return error ? { ok: false, problem: mapSubmitError(error.message) } : { ok: true };
  }
}
