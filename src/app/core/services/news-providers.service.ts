import { Injectable, inject } from '@angular/core';
import { AuthService } from './auth.service';

export type NewsSourceType = 'original' | 'official_notice' | 'local_publisher' | 'rss' | 'gdelt';
export type SourceTrustState = 'verified' | 'approved' | 'pending_review' | 'restricted';

export interface NewsSource {
  id: string;
  name: string;
  feed_url: string;
  source_type: NewsSourceType;
  language: 'hi' | 'en';
  allowed_areas: string[];
  trust_state: SourceTrustState;
  excerpt_allowed: boolean;
  image_allowed: boolean;
  auto_publish: boolean;
  enabled: boolean;
  poll_interval_minutes: number;
  license_note: string | null;
  last_success_at: string | null;
  error_count: number;
  last_error: string | null;
  updated_at: string;
}

export interface UpsertNewsSourceInput {
  id: string | null;
  name: string;
  feed_url: string;
  source_type: NewsSourceType;
  language: 'hi' | 'en';
  allowed_areas: string[];
  trust_state: SourceTrustState;
  excerpt_allowed: boolean;
  image_allowed: boolean;
  auto_publish: boolean;
  enabled: boolean;
  poll_interval_minutes: number;
  license_note: string | null;
}

export interface IngestionRun {
  id: string;
  source_name: string;
  started_at: string;
  finished_at: string | null;
  status: string;
  fetched_count: number;
  accepted_count: number;
  duplicate_count: number;
  geo_rejected_count: number;
  sanitized_error: string | null;
}

export function isValidPublicFeedUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === '127.0.0.1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

@Injectable({ providedIn: 'root' })
export class NewsProvidersService {
  private readonly auth = inject(AuthService);

  async listSources(): Promise<{ sources: NewsSource[]; migrationMissing: boolean }> {
    const { data, error } = await this.auth.db.rpc('admin_list_news_sources');
    if (error) {
      const missing = error.code === 'PGRST202' || error.code === '42883';
      return { sources: [], migrationMissing: missing };
    }
    return { sources: (data as NewsSource[]) ?? [], migrationMissing: false };
  }

  async saveSource(input: UpsertNewsSourceInput): Promise<{ ok: boolean; error?: string }> {
    if (!isValidPublicFeedUrl(input.feed_url)) {
      return { ok: false, error: 'Only public HTTP(S) feed URLs are allowed (no localhost or private IPs).' };
    }
    if (input.auto_publish && input.trust_state !== 'verified' && input.trust_state !== 'approved') {
      return { ok: false, error: 'Auto-publish requires verified or approved trust state.' };
    }

    const { error } = await this.auth.db.rpc('admin_upsert_news_source', {
      p_id: input.id,
      p_name: input.name.trim(),
      p_feed_url: input.feed_url.trim(),
      p_source_type: input.source_type,
      p_language: input.language,
      p_allowed_areas: input.allowed_areas,
      p_trust_state: input.trust_state,
      p_excerpt_allowed: input.excerpt_allowed,
      p_image_allowed: input.image_allowed,
      p_auto_publish: input.auto_publish,
      p_enabled: input.enabled,
      p_poll_interval_minutes: input.poll_interval_minutes,
      p_license_note: input.license_note,
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  }

  async toggleSource(id: string, enabled: boolean): Promise<boolean> {
    const { error } = await this.auth.db.rpc('admin_toggle_news_source', {
      p_id: id,
      p_enabled: enabled,
    });
    return !error;
  }

  async recentRuns(limit = 30): Promise<IngestionRun[]> {
    const { data, error } = await this.auth.db.rpc('admin_recent_ingestion_runs', {
      p_limit: limit,
    });
    if (error) return [];
    return (data as IngestionRun[]) ?? [];
  }
}
