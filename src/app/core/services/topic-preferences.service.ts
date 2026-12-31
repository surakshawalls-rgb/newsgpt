import { afterNextRender, Injectable, inject, signal } from '@angular/core';
import {
  NEWS_CATEGORIES,
  NewsCategory,
  NEWS_TOPIC_KEYS,
} from '../models/news.models';
import { NewsDbService } from './news-db.service';

const STORAGE_KEY = 'newsgpt-topic-preferences-v1';

@Injectable({ providedIn: 'root' })
export class TopicPreferencesService {
  private readonly db = inject(NewsDbService);
  readonly topics = signal<string[]>([]);
  readonly ready = signal(false);

  constructor() {
    afterNextRender(() => void this.restore());
  }

  isPreferred(category: NewsCategory): boolean {
    const topic = this.topicFor(category);
    return topic !== 'all' && this.topics().includes(topic);
  }

  toggle(category: NewsCategory): void {
    const topic = this.topicFor(category);
    if (topic === 'all') return;

    const topics = this.isPreferred(category)
      ? this.topics().filter((selected) => selected !== topic)
      : [...this.topics(), topic];
    this.topics.set(topics);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(topics));
    } catch {
      // Preferences remain active for this session if storage is unavailable.
    }
    void this.db.setPreference('topics', topics);
  }

  private topicFor(category: NewsCategory): string {
    return NEWS_TOPIC_KEYS[NEWS_CATEGORIES.indexOf(category)];
  }

  private async restore(): Promise<void> {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
      if (Array.isArray(saved)) {
        this.topics.set(this.filterValid(saved));
      }
    } catch {
      this.topics.set([]);
    } finally {
      this.ready.set(true);
    }

    const fromIdb = await this.db.getPreference<unknown>('topics');
    if (Array.isArray(fromIdb) && fromIdb.length > 0 && this.topics().length === 0) {
      this.topics.set(this.filterValid(fromIdb));
    } else if (this.topics().length > 0) {
      void this.db.setPreference('topics', this.topics());
    }
  }

  private filterValid(values: unknown[]): string[] {
    return values.filter(
      (topic): topic is string =>
        typeof topic === 'string' &&
        topic !== 'all' &&
        (NEWS_TOPIC_KEYS as readonly string[]).includes(topic),
    );
  }
}
