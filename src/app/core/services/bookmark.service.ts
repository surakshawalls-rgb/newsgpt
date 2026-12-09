import { afterNextRender, Injectable, signal } from '@angular/core';
import { NewsArticle } from '../models/news.models';

const STORAGE_KEY = 'newsgpt-saved-articles-v1';

@Injectable({ providedIn: 'root' })
export class BookmarkService {
  readonly articles = signal<NewsArticle[]>([]);

  constructor() {
    afterNextRender(() => this.restore());
  }

  has(articleId: string): boolean {
    return this.articles().some((article) => article.id === articleId);
  }

  toggle(article: NewsArticle): void {
    const articles = this.has(article.id)
      ? this.articles().filter((saved) => saved.id !== article.id)
      : [article, ...this.articles()];
    this.articles.set(articles);
    this.persist(articles);
  }

  private restore(): void {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
      if (Array.isArray(saved)) {
        this.articles.set(saved.filter((article): article is NewsArticle => this.isArticle(article)));
      }
    } catch {
      this.articles.set([]);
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
