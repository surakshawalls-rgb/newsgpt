import { Injectable, inject } from '@angular/core';
import { AuthService } from './auth.service';
import { STORY_COLUMNS, Story, StoryStatus } from '../models/story.models';

export type ReviewFilter = Extract<StoryStatus, 'pending_review' | 'published' | 'rejected'>;
export type ReviewFailure = 'not-waiting' | 'reason' | 'denied' | 'failed';

/**
 * Admin side of the story review. The database allows these calls only to a verified admin
 * (password + MFA) and writes every decision to audit_logs.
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

  async review(id: string, decision: 'approve' | 'reject', reason?: string): Promise<ReviewFailure | null> {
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
}
