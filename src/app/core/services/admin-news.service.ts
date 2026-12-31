import { Injectable, inject } from '@angular/core';
import { AuthService } from './auth.service';
import { STORY_COLUMNS, Story, StoryStatus } from '../models/story.models';

export type ReviewFilter = Extract<StoryStatus, 'pending_review' | 'published' | 'rejected'>;
export type ReviewFailure = 'not-waiting' | 'reason' | 'denied' | 'failed';
export type AdminPublishFailure = 'migration-missing' | 'invalid' | 'denied' | 'failed';

export interface AdminPublishInput {
  headline: string;
  content: string;
  category: string;
  area: string;
  language: 'hi' | 'en';
  imagePath: string | null;
  sourceUrl?: string | null;
  isBreaking?: boolean;
  publish: boolean;
}

export type AdminPublishResult =
  | { ok: true; id: string; status: string }
  | { ok: false; reason: AdminPublishFailure };

/**
 * Admin side of story publishing & review. The database enforces password + MFA (is_admin())
 * and writes every action to audit_logs.
 */
@Injectable({ providedIn: 'root' })
export class AdminNewsService {
  private readonly auth = inject(AuthService);

  async list(filter: ReviewFilter): Promise<Story[] | null> {
    const { data, error } = await this.auth.db
      .from('news_articles')
      .select(STORY_COLUMNS)
      .eq('origin', 'reporter')
      .eq('publication_status', filter)
      .order('submitted_at', { ascending: filter === 'pending_review', nullsFirst: false })
      .limit(50);
    return error ? null : (data as Story[]);
  }

  async review(
    id: string,
    decision: 'approve' | 'reject',
    reason?: string,
  ): Promise<ReviewFailure | null> {
    const { error } = await this.auth.db.rpc('admin_review_story', {
      p_id: id,
      p_decision: decision,
      p_reason: reason ?? null,
    });
    if (!error) return null;
    if (error.code === 'P0002') return 'not-waiting';
    if (error.code === '22023') return 'reason';
    if (error.code === '42501') return 'denied';
    return 'failed';
  }

  async publishStory(input: AdminPublishInput): Promise<AdminPublishResult> {
    const { data, error } = await this.auth.db.rpc('admin_publish_story', {
      p_headline: input.headline,
      p_content: input.content,
      p_category: input.category,
      p_area: input.area,
      p_language: input.language,
      p_image_path: input.imagePath,
      p_source_url: input.sourceUrl ?? null,
      p_is_breaking: Boolean(input.isBreaking),
      p_publish: input.publish,
    });

    if (error) {
      if (error.code === 'PGRST202' || error.code === '42883') {
        return { ok: false, reason: 'migration-missing' };
      }
      if (error.code === '22023') return { ok: false, reason: 'invalid' };
      if (error.code === '42501') return { ok: false, reason: 'denied' };
      return { ok: false, reason: 'failed' };
    }

    const row = data as { id: string; status: string } | null;
    return row ? { ok: true, id: row.id, status: row.status } : { ok: false, reason: 'failed' };
  }

  async uploadImage(image: Blob): Promise<string | null> {
    const { data: userData } = await this.auth.db.auth.getUser();
    const userId = userData.user?.id;
    if (!userId) return null;

    const path = `${userId}/${crypto.randomUUID()}.jpg`;
    const { error } = await this.auth.db.storage
      .from('story-images')
      .upload(path, image, { contentType: 'image/jpeg', upsert: false, cacheControl: '31536000' });
    return error ? null : path;
  }
}
