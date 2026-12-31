import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import type { NewsArticle } from '../models/news.models';

export const DB_NAME = 'newsgpt-db';
export const DB_VERSION = 1;

export interface CachedFeedRecord {
  key: string;
  savedAt: number;
  category: string;
  language: 'hi' | 'en';
  articles: NewsArticle[];
}

export interface BookmarkRecord {
  id: string;
  article: NewsArticle;
  savedAt: number;
}

export interface AiCacheRecord<T = unknown> {
  key: string;
  value: T;
  savedAt: number;
  ttlMs: number;
}

export interface TemplateRecord<T = unknown> {
  id: string;
  kind: 'feed' | 'card' | 'reporter';
  version: number;
  payload: T;
  updatedAt: number;
}

export interface ReadingHistoryRecord {
  id: string;
  article: NewsArticle;
  readAt: number;
}

export interface PreferenceRecord<T = unknown> {
  key: string;
  value: T;
  updatedAt: number;
}

export interface StorageStats {
  backend: 'indexeddb' | 'memory';
  cachedFeeds: number;
  cachedArticles: number;
  bookmarks: number;
  aiEntries: number;
  templates: number;
  historyEntries: number;
  estimatedBytes: number | null;
}

const STORES = {
  feeds: 'feeds',
  articles: 'articles',
  bookmarks: 'bookmarks',
  aiCache: 'ai_cache',
  templates: 'templates',
  preferences: 'preferences',
  history: 'history',
} as const;

type StoreName = (typeof STORES)[keyof typeof STORES];

const MAX_HISTORY_ITEMS = 120;
const MAX_CACHED_ARTICLES = 600;
const MAX_STORED_FEEDS = 40;
const PRUNE_INTERVAL_MS = 5 * 60 * 1000;
const MIGRATION_FLAG = 'newsgpt-idb-migrated-v1';

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'of', 'to', 'in', 'on', 'for', 'and', 'or', 'is', 'are', 'was',
  'with', 'at', 'by', 'from', 'as', 'after', 'over', 'says', 'new', 'news',
  'का', 'की', 'के', 'को', 'में', 'से', 'पर', 'ने', 'और', 'या', 'है', 'हैं', 'था', 'थे', 'एक',
]);

/**
 * Offline-first IndexedDB storage engine for NewsGPT.
 * Stores feeds, deduplicated articles for instant local search, bookmarks,
 * AI summaries/briefings, dynamic UI/reporter templates, preferences, and reading history.
 * Gracefully falls back to an in-memory map on SSR or when IndexedDB is unavailable.
 */
@Injectable({ providedIn: 'root' })
export class NewsDbService {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private dbPromise: Promise<IDBDatabase | null> | null = null;
  private readonly memory = new Map<StoreName, Map<string, unknown>>();
  private migrationDone = false;
  private lastPrunedAt = 0;

  readonly ready = signal(false);
  readonly backend = signal<'indexeddb' | 'memory'>('memory');

  constructor() {
    for (const store of Object.values(STORES)) {
      this.memory.set(store, new Map());
    }
    if (this.isBrowser) {
      void this.init();
    } else {
      this.ready.set(true);
    }
  }

  async init(): Promise<void> {
    if (!this.isBrowser) {
      this.ready.set(true);
      return;
    }
    const db = await this.openDb();
    this.backend.set(db ? 'indexeddb' : 'memory');
    if (!this.migrationDone) {
      this.migrationDone = true;
      await this.migrateFromLocalStorage();
      await this.pruneExpired();
    }
    this.ready.set(true);
  }

  private openDb(): Promise<IDBDatabase | null> {
    if (!this.isBrowser || typeof indexedDB === 'undefined') {
      return Promise.resolve(null);
    }
    if (this.dbPromise) return this.dbPromise;

    this.dbPromise = new Promise((resolve) => {
      try {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(STORES.feeds)) {
            db.createObjectStore(STORES.feeds, { keyPath: 'key' });
          }
          if (!db.objectStoreNames.contains(STORES.articles)) {
            const store = db.createObjectStore(STORES.articles, { keyPath: 'id' });
            store.createIndex('by-language', 'language', { unique: false });
            store.createIndex('by-category', 'category', { unique: false });
            store.createIndex('by-published', 'publishedAt', { unique: false });
          }
          if (!db.objectStoreNames.contains(STORES.bookmarks)) {
            const store = db.createObjectStore(STORES.bookmarks, { keyPath: 'id' });
            store.createIndex('by-savedAt', 'savedAt', { unique: false });
          }
          if (!db.objectStoreNames.contains(STORES.aiCache)) {
            db.createObjectStore(STORES.aiCache, { keyPath: 'key' });
          }
          if (!db.objectStoreNames.contains(STORES.templates)) {
            const store = db.createObjectStore(STORES.templates, { keyPath: 'id' });
            store.createIndex('by-kind', 'kind', { unique: false });
          }
          if (!db.objectStoreNames.contains(STORES.preferences)) {
            db.createObjectStore(STORES.preferences, { keyPath: 'key' });
          }
          if (!db.objectStoreNames.contains(STORES.history)) {
            const store = db.createObjectStore(STORES.history, { keyPath: 'id' });
            store.createIndex('by-readAt', 'readAt', { unique: false });
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
        request.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });

    return this.dbPromise;
  }

  private async put<T>(storeName: StoreName, key: string, value: T): Promise<void> {
    this.memory.get(storeName)?.set(key, value);
    const db = await this.openDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).put(value);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  private async putMany<T extends Record<string, unknown>>(
    storeName: StoreName,
    entries: { key: string; value: T }[],
  ): Promise<void> {
    if (entries.length === 0) return;
    const mem = this.memory.get(storeName);
    for (const entry of entries) mem?.set(entry.key, entry.value);
    const db = await this.openDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        for (const entry of entries) store.put(entry.value);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  private async get<T>(storeName: StoreName, key: string): Promise<T | null> {
    const db = await this.openDb();
    if (!db) {
      return (this.memory.get(storeName)?.get(key) as T | undefined) ?? null;
    }
    return new Promise<T | null>((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readonly');
        const request = tx.objectStore(storeName).get(key);
        request.onsuccess = () => resolve((request.result as T | undefined) ?? null);
        request.onerror = () =>
          resolve((this.memory.get(storeName)?.get(key) as T | undefined) ?? null);
      } catch {
        resolve((this.memory.get(storeName)?.get(key) as T | undefined) ?? null);
      }
    });
  }

  private async getAll<T>(storeName: StoreName): Promise<T[]> {
    const db = await this.openDb();
    if (!db) {
      return Array.from(this.memory.get(storeName)?.values() ?? []) as T[];
    }
    return new Promise<T[]>((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readonly');
        const request = tx.objectStore(storeName).getAll();
        request.onsuccess = () => resolve((request.result as T[]) ?? []);
        request.onerror = () =>
          resolve(Array.from(this.memory.get(storeName)?.values() ?? []) as T[]);
      } catch {
        resolve(Array.from(this.memory.get(storeName)?.values() ?? []) as T[]);
      }
    });
  }

  private async delete(storeName: StoreName, key: string): Promise<void> {
    this.memory.get(storeName)?.delete(key);
    const db = await this.openDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  private async clearStore(storeName: StoreName): Promise<void> {
    this.memory.get(storeName)?.clear();
    const db = await this.openDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  // --- Feeds & Articles ---

  async saveFeed(
    key: string,
    category: string,
    language: 'hi' | 'en',
    articles: NewsArticle[],
  ): Promise<void> {
    const record: CachedFeedRecord = {
      key,
      savedAt: Date.now(),
      category,
      language,
      articles,
    };
    await this.put(STORES.feeds, key, record);
    await this.putMany(
      STORES.articles,
      articles.map((article) => ({
        key: article.id,
        value: article as unknown as Record<string, unknown>,
      })),
    );
    if (Date.now() - this.lastPrunedAt > PRUNE_INTERVAL_MS) {
      this.lastPrunedAt = Date.now();
      void this.pruneExpired();
    }
  }

  async getFeed(key: string, maxAgeMs = 24 * 60 * 60 * 1000): Promise<CachedFeedRecord | null> {
    const record = await this.get<CachedFeedRecord>(STORES.feeds, key);
    if (!record) return null;
    const age = Date.now() - record.savedAt;
    if (age < 0 || age > maxAgeMs) return null;
    return record;
  }

  async getAllArticles(language?: 'hi' | 'en'): Promise<NewsArticle[]> {
    const all = await this.getAll<NewsArticle>(STORES.articles);
    const filtered = language ? all.filter((a) => a.language === language) : all;
    return filtered.sort((a, b) => (Date.parse(b.publishedAt) || 0) - (Date.parse(a.publishedAt) || 0));
  }

  async searchOffline(
    query: string,
    language: 'hi' | 'en',
    category?: string,
  ): Promise<NewsArticle[]> {
    const normalized = query.trim().toLowerCase();
    const tokens = normalized
      .split(/[\s,]+/)
      .map((t) => t.trim())
      .filter((t) => t.length > 0 && !STOP_WORDS.has(t));
    if (tokens.length === 0 && !category) return [];

    const pool = await this.getAllArticles(language);
    const scored: { article: NewsArticle; score: number }[] = [];

    for (const article of pool) {
      if (category && category !== 'सभी' && article.category !== category) continue;
      if (tokens.length === 0) {
        scored.push({ article, score: 1 });
        continue;
      }
      const haystack = `${article.headline} ${article.summary} ${article.source} ${article.category} ${article.location}`.toLowerCase();
      let score = 0;
      if (normalized && haystack.includes(normalized)) score += 5;
      for (const token of tokens) {
        if (article.headline.toLowerCase().includes(token)) score += 3;
        else if (haystack.includes(token)) score += 1;
      }
      if (score > 0) scored.push({ article, score });
    }

    return scored
      .sort(
        (a, b) =>
          b.score - a.score ||
          (Date.parse(b.article.publishedAt) || 0) - (Date.parse(a.article.publishedAt) || 0),
      )
      .slice(0, 60)
      .map((item) => item.article);
  }

  // --- Bookmarks ---

  async getBookmarks(): Promise<NewsArticle[]> {
    const records = await this.getAll<BookmarkRecord>(STORES.bookmarks);
    return records.sort((a, b) => b.savedAt - a.savedAt).map((r) => r.article);
  }

  async saveBookmarks(articles: NewsArticle[]): Promise<void> {
    const existing = await this.getAll<BookmarkRecord>(STORES.bookmarks);
    const nextIds = new Set(articles.map((a) => a.id));
    for (const item of existing) {
      if (!nextIds.has(item.id)) await this.delete(STORES.bookmarks, item.id);
    }
    const now = Date.now();
    await this.putMany(
      STORES.bookmarks,
      articles.map((article, index) => ({
        key: article.id,
        value: { id: article.id, article, savedAt: now - index } as unknown as Record<string, unknown>,
      })),
    );
  }

  async putBookmark(article: NewsArticle): Promise<void> {
    const record: BookmarkRecord = { id: article.id, article, savedAt: Date.now() };
    await this.put(STORES.bookmarks, article.id, record);
  }

  async removeBookmark(articleId: string): Promise<void> {
    await this.delete(STORES.bookmarks, articleId);
  }

  // --- AI Cache ---

  async getAiCache<T>(key: string): Promise<T | null> {
    const record = await this.get<AiCacheRecord<T>>(STORES.aiCache, key);
    if (!record) return null;
    if (Date.now() - record.savedAt > record.ttlMs) {
      await this.delete(STORES.aiCache, key);
      return null;
    }
    return record.value;
  }

  async setAiCache<T>(key: string, value: T, ttlMs = 6 * 60 * 60 * 1000): Promise<void> {
    const record: AiCacheRecord<T> = { key, value, savedAt: Date.now(), ttlMs };
    await this.put(STORES.aiCache, key, record);
  }

  // --- Templates ---

  async getTemplate<T>(id: string): Promise<TemplateRecord<T> | null> {
    return this.get<TemplateRecord<T>>(STORES.templates, id);
  }

  async getTemplatesByKind<T>(kind: TemplateRecord['kind']): Promise<TemplateRecord<T>[]> {
    const all = await this.getAll<TemplateRecord<T>>(STORES.templates);
    return all.filter((t) => t.kind === kind);
  }

  async putTemplate<T>(record: TemplateRecord<T>): Promise<void> {
    await this.put(STORES.templates, record.id, record);
  }

  // --- Preferences ---

  async getPreference<T>(key: string): Promise<T | null> {
    const record = await this.get<PreferenceRecord<T>>(STORES.preferences, key);
    return record ? record.value : null;
  }

  async setPreference<T>(key: string, value: T): Promise<void> {
    const record: PreferenceRecord<T> = { key, value, updatedAt: Date.now() };
    await this.put(STORES.preferences, key, record);
  }

  // --- Reading History ---

  async recordRead(article: NewsArticle): Promise<void> {
    const record: ReadingHistoryRecord = { id: article.id, article, readAt: Date.now() };
    await this.put(STORES.history, article.id, record);
    const all = await this.getAll<ReadingHistoryRecord>(STORES.history);
    if (all.length > MAX_HISTORY_ITEMS) {
      const stale = all.sort((a, b) => a.readAt - b.readAt).slice(0, all.length - MAX_HISTORY_ITEMS);
      for (const item of stale) await this.delete(STORES.history, item.id);
    }
  }

  async getHistory(limit = 30): Promise<ReadingHistoryRecord[]> {
    const all = await this.getAll<ReadingHistoryRecord>(STORES.history);
    return all.sort((a, b) => b.readAt - a.readAt).slice(0, limit);
  }

  async clearHistory(): Promise<void> {
    await this.clearStore(STORES.history);
  }

  // --- Diagnostics & Maintenance ---

  async getStats(): Promise<StorageStats> {
    const [feeds, articles, bookmarks, aiEntries, templates, history] = await Promise.all([
      this.getAll(STORES.feeds),
      this.getAll(STORES.articles),
      this.getAll(STORES.bookmarks),
      this.getAll(STORES.aiCache),
      this.getAll(STORES.templates),
      this.getAll(STORES.history),
    ]);
    let estimatedBytes: number | null = null;
    if (this.isBrowser && navigator.storage?.estimate) {
      try {
        const estimate = await navigator.storage.estimate();
        estimatedBytes = estimate.usage ?? null;
      } catch {
        estimatedBytes = null;
      }
    }
    return {
      backend: this.backend(),
      cachedFeeds: feeds.length,
      cachedArticles: articles.length,
      bookmarks: bookmarks.length,
      aiEntries: aiEntries.length,
      templates: templates.length,
      historyEntries: history.length,
      estimatedBytes,
    };
  }

  async clearCache(): Promise<void> {
    await Promise.all([
      this.clearStore(STORES.feeds),
      this.clearStore(STORES.articles),
      this.clearStore(STORES.aiCache),
    ]);
  }

  private async pruneExpired(): Promise<void> {
    const now = Date.now();
    const aiEntries = await this.getAll<AiCacheRecord>(STORES.aiCache);
    for (const entry of aiEntries) {
      if (now - entry.savedAt > entry.ttlMs) {
        await this.delete(STORES.aiCache, entry.key);
      }
    }

    const articles = await this.getAll<NewsArticle>(STORES.articles);
    if (articles.length > MAX_CACHED_ARTICLES) {
      const sorted = articles.sort(
        (a, b) => (Date.parse(a.publishedAt) || 0) - (Date.parse(b.publishedAt) || 0),
      );
      const excess = sorted.slice(0, articles.length - MAX_CACHED_ARTICLES);
      for (const article of excess) {
        await this.delete(STORES.articles, article.id);
      }
    }

    const feeds = await this.getAll<CachedFeedRecord>(STORES.feeds);
    if (feeds.length > MAX_STORED_FEEDS) {
      const staleFeeds = feeds.sort((a, b) => a.savedAt - b.savedAt).slice(0, feeds.length - MAX_STORED_FEEDS);
      for (const feed of staleFeeds) {
        await this.delete(STORES.feeds, feed.key);
      }
    }
  }

  private async migrateFromLocalStorage(): Promise<void> {
    if (!this.isBrowser) return;
    try {
      if (localStorage.getItem(MIGRATION_FLAG)) return;

      // Migrate saved bookmarks
      const rawBookmarks = localStorage.getItem('newsgpt-saved-articles-v1');
      if (rawBookmarks) {
        const parsed: unknown = JSON.parse(rawBookmarks);
        if (Array.isArray(parsed)) {
          const valid = parsed.filter((item): item is NewsArticle => this.isArticle(item));
          if (valid.length > 0) await this.saveBookmarks(valid);
        }
      }

      // Migrate cached feeds
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key?.startsWith('newsgpt-feed-v4:')) continue;
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        const parsed: unknown = JSON.parse(raw);
        if (
          typeof parsed === 'object' &&
          parsed !== null &&
          'articles' in parsed &&
          Array.isArray(parsed.articles)
        ) {
          const parts = key.split(':');
          const language = parts[1] === 'en' ? 'en' : 'hi';
          const category = parts[2] ?? 'सभी';
          const articles = parsed.articles.filter((a: unknown): a is NewsArticle => this.isArticle(a));
          if (articles.length > 0) {
            await this.saveFeed(key, category, language, articles);
          }
        }
      }

      localStorage.setItem(MIGRATION_FLAG, '1');
    } catch {
      // Migration is best-effort and must never break startup.
    }
  }

  private isArticle(value: unknown): value is NewsArticle {
    if (typeof value !== 'object' || value === null) return false;
    const candidate = value as Partial<NewsArticle>;
    return (
      typeof candidate.id === 'string' &&
      typeof candidate.headline === 'string' &&
      typeof candidate.sourceUrl === 'string' &&
      /^https?:\/\//i.test(candidate.sourceUrl) &&
      (candidate.language === 'hi' || candidate.language === 'en')
    );
  }
}
