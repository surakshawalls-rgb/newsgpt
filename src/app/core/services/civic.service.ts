import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { appConfig } from '../config/app.config';
import type { Language } from './language.service';

export type CivicNoticeCategory =
  | 'water'
  | 'power'
  | 'road'
  | 'holiday'
  | 'scheme'
  | 'exam'
  | 'job'
  | 'agriculture'
  | 'event'
  | 'other';

export interface CivicNotice {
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
}

export interface NewsTipInput {
  areaId: string | null;
  title: string;
  description: string;
  contactOptional?: string;
  consent: boolean;
}

export type CorrectionIssueType =
  | 'correction'
  | 'wrong_location'
  | 'duplicate'
  | 'outdated'
  | 'broken_link'
  | 'misleading';

export interface CorrectionReportInput {
  articleId: string;
  issueType: CorrectionIssueType;
  note: string;
  sourceUrl?: string;
  areaId?: string | null;
}

@Injectable({ providedIn: 'root' })
export class CivicService {
  private readonly http = inject(HttpClient);
  private readonly headers = new HttpHeaders({
    apikey: appConfig.supabasePublishableKey,
    'Content-Type': 'application/json',
  });

  /**
   * Loads active, non-expired civic notices for a canonical area.
   * Gracefully returns [] if the migration has not been pushed yet or device is offline.
   */
  async getActiveNotices(areaId: string, language: Language): Promise<CivicNotice[]> {
    const nowIso = new Date().toISOString();
    const params = new HttpParams()
      .set('select', 'id,area_id,category,title,body,authority,official_url,language,issued_at,expires_at')
      .set('area_id', `eq.${areaId}`)
      .set('language', `eq.${language}`)
      .set('status', 'eq.published')
      .set('expires_at', `gt.${nowIso}`)
      .set('order', 'issued_at.desc')
      .set('limit', '10');

    try {
      const rows = await firstValueFrom(
        this.http
          .get<CivicNotice[]>(`${appConfig.supabaseUrl}/rest/v1/civic_notices`, {
            headers: this.headers,
            params,
          })
          .pipe(timeout(6000)),
      );
      return Array.isArray(rows) ? rows.filter((r) => Date.parse(r.expires_at) > Date.now()) : [];
    } catch {
      return [];
    }
  }

  /** Submits a citizen news tip to the private moderation queue (never published directly). */
  async submitTip(input: NewsTipInput): Promise<{ ok: boolean; error?: string; id?: string }> {
    if (!input.consent) {
      return { ok: false, error: 'Consent is required.' };
    }
    if (input.title.trim().length < 5 || input.description.trim().length < 15) {
      return { ok: false, error: 'Please add a clear title (5+ chars) and details (15+ chars).' };
    }

    try {
      const id = await firstValueFrom(
        this.http
          .post<string>(
            `${appConfig.supabaseUrl}/rest/v1/rpc/submit_news_tip`,
            {
              p_area_id: input.areaId,
              p_title: input.title.trim(),
              p_description: input.description.trim(),
              p_contact: input.contactOptional?.trim() || null,
              p_consent: true,
            },
            { headers: this.headers },
          )
          .pipe(timeout(8000)),
      );
      return { ok: true, id };
    } catch {
      return {
        ok: false,
        error: 'Could not reach the newsroom queue right now. Please try again later.',
      };
    }
  }

  /** Submits a correction / wrong-location / broken-link report for editorial review. */
  async submitCorrection(
    input: CorrectionReportInput,
  ): Promise<{ ok: boolean; error?: string; id?: string }> {
    if (!input.articleId.trim() || input.note.trim().length < 5) {
      return { ok: false, error: 'Please briefly describe the issue (5+ chars).' };
    }
    const cleanUrl = input.sourceUrl?.trim();
    if (cleanUrl && !/^https?:\/\//i.test(cleanUrl)) {
      return { ok: false, error: 'Reference link must start with http:// or https://' };
    }

    try {
      const id = await firstValueFrom(
        this.http
          .post<string>(
            `${appConfig.supabaseUrl}/rest/v1/rpc/submit_article_correction`,
            {
              p_article_id: input.articleId.trim(),
              p_issue_type: input.issueType,
              p_note: input.note.trim(),
              p_source_url: cleanUrl || null,
              p_area_id: input.areaId ?? null,
            },
            { headers: this.headers },
          )
          .pipe(timeout(8000)),
      );
      return { ok: true, id };
    } catch {
      return {
        ok: false,
        error: 'Could not submit report right now. Please check your connection and try again.',
      };
    }
  }
}
