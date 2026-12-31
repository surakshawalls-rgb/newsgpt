import { afterNextRender, Injectable, inject, signal } from '@angular/core';
import { NewsArticle } from '../models/news.models';
import { NewsDbService } from './news-db.service';

const STORAGE_KEY = 'newsgpt-saved-articles-v1';

@Injectable({ providedIn: 'root' })
export class BookmarkService {
  private readonly db = inject(NewsDbService);
  readonly articles = signal<NewsArticle[]>([]);

  constructor() {
    afterNextRender(() => void this.restore());
  }

  has(articleId: string): boolean {
    return this.articles().some((article) => article.id === articleId);
  }

  toggle(article: NewsArticle): void {
    const exists = this.has(article.id);
    const articles = exists
      ? this.articles().filter((saved) => saved.id !== article.id)
      : [article, ...this.articles()];
    this.articles.set(articles);
    this.persist(articles);
    if (exists) void this.db.removeBookmark(article.id);
    else void this.db.putBookmark(article);
  }

  clearLanguage(language: 'hi' | 'en'): void {
    const remaining = this.articles().filter((a) => a.language !== language);
    this.articles.set(remaining);
    this.persist(remaining);
    void this.db.saveBookmarks(remaining);
  }

  private async restore(): Promise<void> {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
      if (Array.isArray(saved)) {
        this.articles.set(saved.filter((article): article is NewsArticle => this.isArticle(article)));
      }
    } catch {
      this.articles.set([]);
    }

    const idbSaved = await this.db.getBookmarks();
    if (idbSaved.length > 0) {
      const merged = new Map<string, NewsArticle>();
      for (const item of idbSaved) merged.set(item.id, item);
      for (const item of this.articles()) {
        if (!merged.has(item.id)) merged.set(item.id, item);
      }
      const next = Array.from(merged.values());
      this.articles.set(next);
      this.persist(next);
    } else if (this.articles().length > 0) {
      await this.db.saveBookmarks(this.articles());
    }
  }

  private persist(articles: NewsArticle[]): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(articles));
    } catch {
      // Storage can be unavailable in private browsing or when its quota is exhausted.
    }
  }

  private isArticle(value: unknown): value is NewsArticle {
    if (typeof value !== 'object' || value === null) return false;
    const article = value as Partial<NewsArticle>;
    return (
      typeof article.id === 'string' &&
      typeof article.headline === 'string' &&
      typeof article.sourceUrl === 'string' &&
      /^https?:\/\//i.test(article.sourceUrl) &&
      (article.language === 'hi' || article.language === 'en')
    );
  }
}
