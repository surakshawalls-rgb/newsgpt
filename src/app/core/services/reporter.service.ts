import { Injectable, inject } from '@angular/core';
import { AuthService } from './auth.service';
import {
  ReporterProfile,
  STORY_COLUMNS,
  SaveFailure,
  SaveResult,
  Story,
  StoryInput,
  StoryStatus,
} from '../models/story.models';

/**
 * Everything the reporter portal reads and writes. All rules are enforced by the database
 * (row level security and reporter_save_story); this service only talks to it.
 */
@Injectable({ providedIn: 'root' })
export class ReporterService {
  private readonly auth = inject(AuthService);

  async myProfile(): Promise<ReporterProfile | null> {
    const { data, error } = await this.auth.db.rpc('reporter_my_profile');
    return error || !data ? null : (data as ReporterProfile);
  }

  /** Row level security returns only this reporter's own stories. */
  async myStories(): Promise<Story[] | null> {
    const { data, error } = await this.auth.db
      .from('news_articles')
      .select(STORY_COLUMNS)
      .eq('origin', 'reporter')
      .order('updated_at', { ascending: false })
      .limit(100);
    return error ? null : (data as Story[]);
  }

  async getStory(id: string): Promise<Story | null> {
    const { data, error } = await this.auth.db
      .from('news_articles')
      .select(STORY_COLUMNS)
      .eq('origin', 'reporter')
      .eq('id', id)
      .maybeSingle();
    return error || !data ? null : (data as Story);
  }

  async saveStory(input: StoryInput, submit: boolean): Promise<SaveResult> {
    const { data, error } = await this.auth.db.rpc('reporter_save_story', {
      p_id: input.id,
      p_headline: input.headline,
      p_content: input.content,
      p_category: input.category,
      p_area: input.area,
      p_language: input.language,
      p_image_path: input.imagePath,
      p_submit: submit,
    });
    if (error) return { ok: false, reason: this.failureReason(error.code) };
    const row = data as { id: string; status: StoryStatus } | null;
    return row ? { ok: true, id: row.id, status: row.status } : { ok: false, reason: 'failed' };
  }

  /** Uploads an already-shrunk picture into this reporter's own folder. Returns its path. */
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

  private failureReason(code: string | undefined): SaveFailure {
    switch (code) {
      case '22023':
        return 'invalid';
      case 'P0002':
        return 'locked';
      case '54000':
        return 'limit';
      case 'NG001':
        return 'trial';
      case '42501':
        return 'denied';
      default:
        return 'failed';
    }
  }
}
