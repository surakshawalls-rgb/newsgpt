import { HttpClient, HttpErrorResponse, HttpHeaders, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import {
  Observable,
  TimeoutError,
  catchError,
  forkJoin,
  map,
  of,
  retry,
  throwError,
  timer,
  timeout,
} from 'rxjs';
import {
  NEWS_CATEGORIES,
  NEWS_CATEGORY_LABELS_EN,
  NEWS_TOPIC_KEYS,
  NewsArticle,
  NewsCategory,
} from '../models/news.models';
import { appConfig } from '../config/app.config';
import { Language, LanguageService } from './language.service';
import type { LocalNewsArea } from './location.service';

export const TOPIC_KEYS = NEWS_TOPIC_KEYS;
export const TOPIC_EN = NEWS_CATEGORY_LABELS_EN;

const FEED_COLUMNS =
  'id,headline,summary,language,original_source_url,image_url,published_at,original_published_at,feed_topic,feed_source,is_breaking,origin,author,area';

const FEED_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const NEWS_PAGE_SIZE = 100;

// The APK has no server of its own, so it needs the website's full address.
const NEWS_API_URL = `${Capacitor.isNativePlatform() ? appConfig.webAppUrl : ''}/api/news`;

export interface NewsPage {
  articles: NewsArticle[];
  hasMore: boolean;
  nextOffset: number;
}

interface NewsRow {
  id: string;
  headline: string;
  summary: string | null;
  language: 'hi' | 'en';
  original_source_url: string;
  image_url: string | null;
  published_at: string;
  original_published_at: string | null;
  feed_topic: string;
  feed_source: string | null;
  is_breaking: boolean;
  // Stories written inside NewsGPT (reporter / admin) have no outside source link.
  origin?: string | null;
  author?: string | null;
  area?: string | null;
}

interface ProviderArticle {
  title: string;
  url: string;
  seendate?: string;
  domain?: string;
  socialimage?: string;
}

interface ProviderResponse {
  articles?: ProviderArticle[];
  hasMore?: boolean;
  nextOffset?: number;
}

const PROVIDER_FALLBACK_QUERIES: Record<NewsCategory, Record<Language, string>> = {
  सभी: { hi: 'भारत समाचार', en: 'India news' },
  'स्थानीय समाचार': {
    hi: 'भदोही OR "संत रविदास नगर" OR ज्ञानपुर',
    en: 'Bhadohi OR "Sant Ravidas Nagar" OR Gyanpur',
  },
  'उत्तर प्रदेश': { hi: 'उत्तर प्रदेश', en: 'Uttar Pradesh OR UP India' },
  राष्ट्रीय: { hi: 'भारत समाचार', en: 'India national news' },
  अंतरराष्ट्रीय: { hi: 'अंतरराष्ट्रीय समाचार', en: 'international news' },
  राजनीति: { hi: 'भारत की राजनीति', en: 'India politics' },
  शिक्षा: { hi: 'भारत शिक्षा', en: 'India education' },
  रोजगार: { hi: 'भारत नौकरी OR रोजगार', en: 'India jobs OR recruitment' },
  व्यापार: { hi: 'भारत व्यापार', en: 'India business OR trade' },
  कृषि: { hi: 'भारत कृषि', en: 'India agriculture OR farming' },
  स्वास्थ्य: { hi: 'भारत स्वास्थ्य', en: 'India health OR healthcare' },
  खेल: { hi: 'भारत खेल OR क्रिकेट', en: 'India sports OR Indian cricket' },
  प्रौद्योगिकी: { hi: 'भारत प्रौद्योगिकी OR तकनीक', en: 'India technology OR tech' },
  मनोरंजन: { hi: 'भारत मनोरंजन', en: 'India entertainment' },
  'सरकारी योजनाएं': {
    hi: 'भारत सरकारी योजनाएं',
    en: 'India government schemes',
  },
};

@Injectable({ providedIn: 'root' })
export class NewsService {
  private readonly http = inject(HttpClient);
  private readonly language = inject(LanguageService);
  private readonly headers = new HttpHeaders({ apikey: appConfig.supabasePublishableKey });
  private databaseSchemaMissingUntil = 0;

  private read(
    category: NewsCategory,
    query?: string,
    offset = 0,
    fresh = false,
  ): Observable<NewsPage> {
    if (this.databaseSchemaMissingUntil > Date.now()) {
      return this.readFromProvider(category, query, offset, undefined, fresh);
    }

    const topic = TOPIC_KEYS[NEWS_CATEGORIES.indexOf(category)];
    let params = new HttpParams()
      .set('select', FEED_COLUMNS)
      .set('publication_status', 'eq.published')
      .set('language', `eq.${this.language.language()}`)
      .set('order', 'published_at.desc,id.desc')
      .set('limit', String(NEWS_PAGE_SIZE))
      .set('offset', String(offset));

    if (topic !== 'all') params = params.set('feed_topic', `eq.${topic}`);
    if (query) {
      const safeQuery = query.replace(/[*,()%_\\]/g, ' ').trim();
      params = params.set('headline', `ilike.*${safeQuery}*`);
    }

    return this.http
      .get<NewsRow[]>(`${appConfig.supabaseUrl}/rest/v1/news_articles`, {
        headers: this.headers,
        params,
      })
      .pipe(
        timeout(8000),
        retry({
          count: 1,
          delay: (error: unknown) => {
            const retryable =
              error instanceof TimeoutError ||
              (error instanceof HttpErrorResponse && (error.status === 0 || error.status >= 500));
            return retryable ? timer(800) : throwError(() => error);
          },
        }),
        timeout(17000),
        map((rows) => ({
          articles: rows.flatMap((row) => {
            const article = this.mapRow(row);
            return article ? [article] : [];
          }),
          hasMore: rows.length === NEWS_PAGE_SIZE,
          nextOffset: offset + rows.length,
        })),
        catchError((error: unknown) => {
          if (!this.isMissingNewsTable(error)) return throwError(() => error);
          this.databaseSchemaMissingUntil = Date.now() + 60_000;
          return this.readFromProvider(category, query, offset, undefined, fresh);
        }),
      );
  }

  private mapRow(row: NewsRow): NewsArticle | null {
    let sourceUrl: URL | undefined;
    try {
      const parsed = new URL(row.original_source_url);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') sourceUrl = parsed;
    } catch {
      // No usable outside link; handled below.
    }

    // Imported news must link to its original source. Stories written inside NewsGPT
    // (by a reporter or an admin) have no outside link, so they stay in the feed.
    const writtenInApp = row.origin === 'reporter' || row.origin === 'admin';
    if (!sourceUrl && !writtenInApp) return null;

    const topicIndex = TOPIC_KEYS.findIndex((key) => key === row.feed_topic);
    return {
      id: row.id,
      headline: row.headline,
      summary: row.summary ?? '',
      category: NEWS_CATEGORIES[topicIndex] ?? 'सभी',
      location: row.area ?? '',
      source: row.feed_source || sourceUrl?.hostname || row.author || appConfig.name,
      sourceUrl: sourceUrl ? sourceUrl.toString() : this.inAppStoryUrl(row.id),
      imageUrl: this.safeImageUrl(row.image_url),
      publishedAt: row.original_published_at || row.published_at,
      language: row.language,
      breaking: row.is_breaking,
      ...(row.origin === 'reporter' && { reporter: true }),
    };
  }

  private inAppStoryUrl(id: string): string {
    const base = Capacitor.isNativePlatform()
      ? appConfig.webAppUrl
      : typeof window !== 'undefined'
        ? window.location.origin
        : appConfig.webAppUrl;
    return `${base}/story/${encodeURIComponent(id)}`;
  }

  /** Approved reporter/admin local stories. Never fails the feed: any problem gives []. */
  private readOwnLocalStories(): Observable<NewsArticle[]> {
    if (this.databaseSchemaMissingUntil > Date.now()) return of([]);

    const params = new HttpParams()
      .set('select', FEED_COLUMNS)
      .set('publication_status', 'eq.published')
      .set('origin', 'in.(reporter,admin)')
      .set('feed_topic', 'eq.local-news')
      .set('language', `eq.${this.language.language()}`)
      .set('order', 'published_at.desc,id.desc')
      .set('limit', '50');

    return this.http
      .get<NewsRow[]>(`${appConfig.supabaseUrl}/rest/v1/news_articles`, {
        headers: this.headers,
        params,
      })
      .pipe(
        timeout(5000),
        map((rows) =>
          rows.flatMap((row) => {
            const article = this.mapRow(row);
            return article ? [article] : [];
          }),
        ),
        catchError(() => of([] as NewsArticle[])),
      );
  }

  private readFromProvider(
    category: NewsCategory,
    query?: string,
    offset = 0,
    localArea?: string,
    fresh = false,
  ): Observable<NewsPage> {
    const language = this.language.language();
    const providerQuery = query ?? PROVIDER_FALLBACK_QUERIES[category][language];
    let params = new HttpParams()
      .set('query', providerQuery)
      .set('language', language)
      .set('offset', String(offset));
    if (fresh) params = params.set('fresh', '1');

    return this.http
      .get<ProviderResponse>(NEWS_API_URL, { params })
      .pipe(
        map((response) => ({
          articles: this.mapProviderArticles(response.articles ?? [], category, localArea),
          hasMore: response.hasMore ?? (response.articles?.length ?? 0) > 0,
          nextOffset: response.nextOffset ?? offset + (response.articles?.length ?? 0),
        })),
      );
  }

  private mapProviderArticles(
    articles: ProviderArticle[],
    category: NewsCategory,
    localArea?: string,
  ): NewsArticle[] {
    return articles.flatMap((article) => {
      if (typeof article.title !== 'string' || typeof article.url !== 'string') return [];

      let sourceUrl: URL;
      try {
        sourceUrl = new URL(article.url);
      } catch {
        return [];
      }
      if (sourceUrl.protocol !== 'http:' && sourceUrl.protocol !== 'https:') return [];

      const timestamp = this.parseProviderDate(article.seendate);
      if (!timestamp) return [];

      return [{
        id: sourceUrl.toString(),
        headline: article.title,
        summary: '',
        category,
        location: category === 'स्थानीय समाचार' ? localArea ?? 'भदोही' : '',
        source: article.domain || sourceUrl.hostname,
        sourceUrl: sourceUrl.toString(),
        imageUrl: this.safeImageUrl(article.socialimage ?? null),
        publishedAt: timestamp,
        language: this.language.language(),
      }];
    });
  }

  private parseProviderDate(value?: string): string | undefined {
    if (!value) return undefined;
    const compactDate = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z?$/.exec(value);
    const dateValue = compactDate
      ? `${compactDate[1]}-${compactDate[2]}-${compactDate[3]}T${compactDate[4]}:${compactDate[5]}:${compactDate[6]}Z`
      : value;
    const timestamp = Date.parse(dateValue);
    return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : undefined;
  }

  private isMissingNewsTable(error: unknown): boolean {
    if (!(error instanceof HttpErrorResponse) || error.status !== 404) return false;
    const body = error.error;
    return typeof body === 'object' && body !== null && 'code' in body && body.code === 'PGRST205';
  }

  getByCategory(category: NewsCategory): Observable<NewsArticle[]> {
    return this.read(category).pipe(map((page) => page.articles));
  }

  getByCategoryPage(
    category: NewsCategory,
    offset = 0,
    localArea?: LocalNewsArea | null,
    fresh = false,
  ): Observable<NewsPage> {
    if (category === 'स्थानीय समाचार' && localArea) {
      const provider$ = this.readFromProvider(
        category,
        this.localAreaQuery(localArea),
        offset,
        localArea.district,
        fresh,
      );
      if (offset > 0) return provider$;

      // With a detected area, local news comes from the outside provider. Our own approved
      // reporter stories are added in front, so they are not lost.
      return forkJoin({
        provider: provider$.pipe(
          map((page) => ({ page, error: undefined as unknown })),
          catchError((error: unknown) => of({ page: undefined, error })),
        ),
        own: this.readOwnLocalStories(),
      }).pipe(
        map(({ provider, own }) => {
          // If the outside provider is down, our own stories must still show.
          if (!provider.page) {
            if (own.length === 0) throw provider.error;
            return { articles: own, hasMore: false, nextOffset: 0 };
          }
          const ownIds = new Set(own.map((article) => article.id));
          return {
            ...provider.page,
            articles: [
              ...own,
              ...provider.page.articles.filter((article) => !ownIds.has(article.id)),
            ],
          };
        }),
      );
    }
    return this.read(category, undefined, offset, fresh);
  }

  private localAreaQuery(area: LocalNewsArea): string {
    // Map data often names an area "Chennai District", but news says just "Chennai".
    const cleaned = area.district.replace(/["\\]/g, ' ').trim();
    const district = cleaned.replace(/\s+(district|जिला|जनपद)$/i, '').trim() || cleaned;
    const state = area.state.replace(/["\\]/g, ' ').trim();
    return `${district} ${state}`.trim();
  }

  search(query = 'भदोही'): Observable<NewsArticle[]> {
    return this.read('सभी', query).pipe(map((page) => page.articles));
  }

  userFacingError(error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      const body = error.error;
      const code =
        typeof body === 'object' && body !== null && 'code' in body ? body.code : undefined;

      if (error.status === 404 && code === 'PGRST205') {
        return this.language.t(
          'समाचार डेटाबेस तैयार नहीं है। Supabase माइग्रेशन लागू करें।',
          'The news database is not set up yet. Apply the Supabase migrations.',
        );
      }
      if (error.status === 401 || error.status === 403) {
        return this.language.t(
          'समाचार सेवा की अनुमति जाँचें।',
          'Check the Supabase API key and database permissions.',
        );
      }
      if (error.status === 429) {
        return this.language.t(
          'समाचार सेवा पर अधिक अनुरोध हैं। थोड़ी देर बाद फिर प्रयास करें।',
          'The news service is busy. Please retry shortly.',
        );
      }
      if (error.status === 0) {
        return this.language.t(
          'इंटरनेट उपलब्ध नहीं है। सहेजी खबरें दिख रही हों तो बाद में फिर प्रयास करें।',
          'You appear to be offline. If saved news is shown, retry when connected.',
        );
      }
    }

    return this.language.t(
      'अपडेट उपलब्ध नहीं। कृपया थोड़ी देर बाद फिर प्रयास करें।',
      'News could not be updated. Please retry shortly.',
    );
  }

  cacheKey(category: NewsCategory, localArea?: LocalNewsArea | null): string {
    const areaKey =
      category === 'स्थानीय समाचार' && localArea
        ? `:${encodeURIComponent(`${localArea.district}|${localArea.state}`)}`
        : '';
    return `newsgpt-feed-v4:${this.language.language()}:${category}${areaKey}`;
  }

  cached(category: NewsCategory, localArea?: LocalNewsArea | null): NewsArticle[] {
    return this.readCachedFeed(category, localArea)?.articles ?? [];
  }

  cachedAt(category: NewsCategory, localArea?: LocalNewsArea | null): Date | null {
    const cache = this.readCachedFeed(category, localArea);
    return cache ? new Date(cache.savedAt) : null;
  }

  private readCachedFeed(
    category: NewsCategory,
    localArea?: LocalNewsArea | null,
  ): { savedAt: number; articles: NewsArticle[] } | null {
    try {
      const cached: unknown = JSON.parse(
        localStorage.getItem(this.cacheKey(category, localArea)) ?? 'null',
      );
      if (
        typeof cached !== 'object' ||
        cached === null ||
        !('savedAt' in cached) ||
        typeof cached.savedAt !== 'number' ||
        !('articles' in cached) ||
        !Array.isArray(cached.articles)
      ) {
        return null;
      }

      const age = Date.now() - cached.savedAt;
      if (age < 0 || age > FEED_CACHE_MAX_AGE_MS) return null;
      return {
        savedAt: cached.savedAt,
        articles: cached.articles.filter((article): article is NewsArticle =>
          this.isNewsArticle(article),
        ),
      };
    } catch {
      return null;
    }
  }

  save(
    category: NewsCategory,
    articles: NewsArticle[],
    localArea?: LocalNewsArea | null,
  ): void {
    try {
      localStorage.setItem(
        this.cacheKey(category, localArea),
        JSON.stringify({ savedAt: Date.now(), articles }),
      );
    } catch {
      // The live feed continues to work when local storage is unavailable or full.
    }
  }

  private safeImageUrl(value: string | null): string | undefined {
    if (!value) return undefined;
    try {
      const url = new URL(value);
      return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : undefined;
    } catch {
      return undefined;
    }
  }

  private isNewsArticle(value: unknown): value is NewsArticle {
    if (typeof value !== 'object' || value === null) return false;
    const article = value as Partial<NewsArticle>;
    return (
      typeof article.id === 'string' &&
      typeof article.headline === 'string' &&
      typeof article.sourceUrl === 'string' &&
      (article.language === 'hi' || article.language === 'en')
    );
  }
}