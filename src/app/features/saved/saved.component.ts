import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import type { NewsArticle } from '../../core/models/news.models';
import { BookmarkService } from '../../core/services/bookmark.service';
import { LanguageService } from '../../core/services/language.service';
import { DailyBriefing, NewsAiService } from '../../core/services/news-ai.service';
import { NewsDbService, StorageStats } from '../../core/services/news-db.service';
import { AlertSettingsComponent } from './alert-settings.component';

@Component({
  selector: 'app-saved',
  imports: [DatePipe, RouterLink, FormsModule, AlertSettingsComponent],
  templateUrl: './saved.component.html',
  styleUrl: './saved.component.scss',
})
export class SavedNewsComponent implements OnInit {
  readonly language = inject(LanguageService);
  readonly bookmarks = inject(BookmarkService);
  private readonly db = inject(NewsDbService);
  readonly ai = inject(NewsAiService);

  readonly filterText = signal('');
  readonly stats = signal<StorageStats | null>(null);
  readonly digest = signal<DailyBriefing | null>(null);
  readonly cacheCleared = signal(false);

  readonly articles = computed(() =>
    this.bookmarks.articles().filter((article) => article.language === this.language.language()),
  );

  readonly filteredArticles = computed(() => {
    const q = this.filterText().trim().toLowerCase();
    if (!q) return this.articles();
    return this.articles().filter((a) =>
      `${a.headline} ${a.source} ${a.category}`.toLowerCase().includes(q),
    );
  });

  readonly estimatedReadMinutes = computed(() => this.articles().length * 2);

  async ngOnInit(): Promise<void> {
    await this.refreshStats();
  }

  async refreshStats(): Promise<void> {
    const stats = await this.db.getStats();
    this.stats.set(stats);
  }

  async buildDigest(): Promise<void> {
    const list = this.articles();
    if (list.length === 0) return;
    const summary = await this.ai.generateDailyBriefing(list, this.language.language());
    this.digest.set(summary);
  }

  async clearOfflineCache(): Promise<void> {
    await this.db.clearCache();
    this.cacheCleared.set(true);
    await this.refreshStats();
    setTimeout(() => this.cacheCleared.set(false), 3000);
  }

  formatBytes(bytes: number | null): string {
    if (bytes === null || bytes === 0) return '—';
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  title(article: NewsArticle): string {
    const suffix = ' - ' + article.source;
    return article.headline.endsWith(suffix)
      ? article.headline.slice(0, -suffix.length)
      : article.headline;
  }

  openSource(url: string): void {
    if (/^https?:\/\//i.test(url)) window.open(url, '_blank', 'noopener,noreferrer');
  }
}
