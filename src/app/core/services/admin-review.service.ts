import { Injectable, inject } from '@angular/core';
import { AuthService } from './auth.service';
import type { CivicNoticeCategory, CorrectionIssueType } from './civic.service';
import type { Language } from './language.service';

export type TipStatus = 'pending' | 'reviewing' | 'assigned' | 'accepted' | 'rejected';
export type CorrectionStatus = 'open' | 'resolved' | 'dismissed';
export type CivicNoticeStatus = 'draft' | 'published' | 'expired' | 'withdrawn';

export interface AdminNewsTip {
  id: string;
  area_id: string | null;
  title: string;
  description: string;
  contact_optional: string | null;
  consent_given: boolean;
  status: TipStatus;
  review_note: string | null;
  created_at: string;
}

export interface AdminCorrectionReport {
  id: string;
  article_id: string;
  area_id: string | null;
  issue_type: CorrectionIssueType;
  note: string;
  source_url: string | null;
  status: CorrectionStatus;
  created_at: string;
}

export interface AdminCivicNotice {
  id: string;
  area_id: string;
  category: CivicNoticeCategory;
  title: string;
  body: string;
  authority: string;
  official_url: string | null;
  language: Language;
  issued_at: string;
  expires_at: string;
  status: CivicNoticeStatus;
}

export interface UpsertCivicNoticeInput {
  id: string | null;
  area_id: string;
  category: CivicNoticeCategory;
  title: string;
  body: string;
  authority: string;
  official_url: string | null;
  language: Language;
  expires_at: string;
  status: CivicNoticeStatus;
}

export function validateCivicNoticeInput(input: UpsertCivicNoticeInput): string | null {
  if (!input.area_id.trim()) return 'Please select a district.';
  if (input.title.trim().length < 4 || input.title.trim().length > 180) {
    return 'Title must be between 4 and 180 characters.';
  }
  if (input.body.trim().length < 10 || input.body.trim().length > 2000) {
    return 'Details must be between 10 and 2000 characters.';
  }
  if (input.authority.trim().length < 2 || input.authority.trim().length > 120) {
    return 'Authority name must be between 2 and 120 characters.';
  }
  const url = input.official_url?.trim();
  if (url && !/^https?:\/\//i.test(url)) {
    return 'Official link must start with http:// or https://';
  }
  const expiry = Date.parse(input.expires_at);
  if (!Number.isFinite(expiry) || expiry <= Date.now()) {
    return 'Expiry date/time must be in the future.';
  }
  return null;
}

@Injectable({ providedIn: 'root' })
export class AdminReviewService {
  private readonly auth = inject(AuthService);

  async listTips(limit = 50): Promise<{ tips: AdminNewsTip[]; error?: string }> {
    const { data, error } = await this.auth.db.rpc('admin_list_news_tips', { p_limit: limit });
    if (error) return { tips: [], error: error.message };
    return { tips: (data as AdminNewsTip[]) ?? [] };
  }

  async updateTipStatus(
    id: string,
    status: TipStatus,
    reviewNote?: string,
  ): Promise<{ ok: boolean; error?: string; migrationMissing?: boolean }> {
    const { error } = await this.auth.db.rpc('admin_update_tip_status', {
      p_id: id,
      p_status: status,
      p_review_note: reviewNote?.trim() || null,
    });
    if (error) {
      const missing = error.code === 'PGRST202' || error.code === '42883';
      return { ok: false, error: missing ? 'Push 202612310006_admin_review_actions.sql to enable status updates.' : error.message, migrationMissing: missing };
    }
    return { ok: true };
  }

  async listCorrections(limit = 50): Promise<{ reports: AdminCorrectionReport[]; error?: string }> {
    const { data, error } = await this.auth.db.rpc('admin_list_corrections', { p_limit: limit });
    if (error) return { reports: [], error: error.message };
    return { reports: (data as AdminCorrectionReport[]) ?? [] };
  }

  async updateCorrectionStatus(
    id: string,
    status: CorrectionStatus,
  ): Promise<{ ok: boolean; error?: string; migrationMissing?: boolean }> {
    const { error } = await this.auth.db.rpc('admin_update_correction_status', {
      p_id: id,
      p_status: status,
    });
    if (error) {
      const missing = error.code === 'PGRST202' || error.code === '42883';
      return { ok: false, error: missing ? 'Push 202612310006_admin_review_actions.sql to enable status updates.' : error.message, migrationMissing: missing };
    }
    return { ok: true };
  }

  async listNotices(limit = 50): Promise<{ notices: AdminCivicNotice[]; draftViewAvailable: boolean; error?: string }> {
    const { data, error } = await this.auth.db.rpc('admin_list_civic_notices', { p_limit: limit });
    if (!error) {
      return { notices: (data as AdminCivicNotice[]) ?? [], draftViewAvailable: true };
    }
    // Graceful fallback to public published notices when 202612310006 isn't pushed yet.
    if (error.code === 'PGRST202' || error.code === '42883') {
      const fallback = await this.auth.db
        .from('civic_notices')
        .select('id,area_id,category,title,body,authority,official_url,language,issued_at,expires_at,status')
        .order('created_at', { ascending: false })
        .limit(limit);
      return {
        notices: (fallback.data as AdminCivicNotice[]) ?? [],
        draftViewAvailable: false,
      };
    }
    return { notices: [], draftViewAvailable: false, error: error.message };
  }

  async saveNotice(input: UpsertCivicNoticeInput): Promise<{ ok: boolean; id?: string; error?: string }> {
    const validationError = validateCivicNoticeInput(input);
    if (validationError) return { ok: false, error: validationError };

    const { data, error } = await this.auth.db.rpc('admin_upsert_civic_notice', {
      p_id: input.id,
      p_area_id: input.area_id,
      p_category: input.category,
      p_title: input.title.trim(),
      p_body: input.body.trim(),
      p_authority: input.authority.trim(),
      p_official_url: input.official_url?.trim() || null,
      p_language: input.language,
      p_expires_at: new Date(input.expires_at).toISOString(),
      p_status: input.status,
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true, id: data as string };
  }
}
