import { HttpClient, HttpErrorResponse, HttpHeaders, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import {
  Observable,
  TimeoutError,
  catchError,
  map,
  retry,
  throwError,
  timeout,
  timer,
} from 'rxjs';
import { appConfig } from '../config/app.config';
import type { GeoArea } from '../data/geo-areas';
import {
  NEWS_CATEGORIES,
  NEWS_CATEGORY_LABELS_EN,
  NEWS_TOPIC_KEYS,
  NewsArticle,
  NewsCategory,
} from '../models/news.models';
import { FeedScope, GeoRegistryService } from './geo-registry.service';
import { Language, LanguageService } from './language.service';
import type { LocalNewsArea } from './location.service';
import { NewsDbService } from './news-db.service';

export const TOPIC_KEYS = NEWS_TOPIC_KEYS;
export const TOPIC_EN = NEWS_CATEGORY_LABELS_EN;

const FEED_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const NEWS_PAGE_SIZE = 100;
export const SCOPED_FEED_PAGE_SIZE = 20;

// The APK calls the configured deployed HTTPS origin; web uses same-origin /api/news.
const NEWS_API_URL = `${Capacitor.isNativePlatform() && appConfig.isNativeApiConfigured ? appConfig.webAppUrl : ''}/api/news`;

export interface NewsPage {
  articles: NewsArticle[];
  hasMore: boolean;
  nextOffset: number;
}

export interface RankedFeedOptions {
  scope: FeedScope;
  area: GeoArea | null;
  preferredTopics?: readonly string[];
  sort?: 'ranked' | 'latest';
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
  private readonly db = inject(NewsDbService);
  private readonly geo = inject(GeoRegistryService);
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
      .set(
        'select',
        'id,headline,summary,language,original_source_url,image_url,published_at,original_published_at,feed_topic,feed_source,is_breaking',
      )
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
            let sourceUrl: URL;
            try {
              sourceUrl = new URL(row.original_source_url);
            } catch {
              return [];
            }
            if (sourceUrl.protocol !== 'http:' && sourceUrl.protocol !== 'https:') return [];

            const topicIndex = TOPIC_KEYS.findIndex((key) => key === row.feed_topic);
            const cleanSummary = (row.summary ?? '').trim();
            return [{
              id: row.id,
              headline: row.headline,
              summary: cleanSummary,
              summaryKind: cleanSummary.length > 0 ? ('source_excerpt' as const) : ('headline_only' as const),
              category: NEWS_CATEGORIES[topicIndex] ?? 'सभी',
              location: '',
              source: row.feed_source || sourceUrl.hostname,
              sourceUrl: sourceUrl.toString(),
              imageUrl: this.safeImageUrl(row.image_url),
              publishedAt: row.original_published_at || row.published_at,
              language: row.language,
              breaking: row.is_breaking,
            }];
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

  /**
   * Maps provider articles with STRICT evidence-based location verification.
   * Never blindly labels an unrelated story as belonging to the requested district!
   */
  private mapProviderArticles(
    articles: ProviderArticle[],
    category: NewsCategory,
    localArea?: string,
  ): NewsArticle[] {
    const lang = this.language.language();
    const targetGeo = localArea ? this.geo.resolveLegacy(localArea) : null;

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

      const evidence =
        category === 'स्थानीय समाचार' && targetGeo
          ? this.geo.evaluateArticleGeo(article.title, '', undefined, targetGeo)
          : null;

      const truthfulLocation =
        category === 'स्थानीय समाचार'
          ? evidence?.evidenceType === 'alias_match' && evidence.matchedArea?.id === targetGeo?.id
            ? localArea ?? this.geo.displayName(targetGeo, lang)
            : evidence?.matchedArea
              ? this.geo.displayName(evidence.matchedArea, lang)
              : ''
          : '';

      return [{
        id: sourceUrl.toString(),
        headline: article.title,
        summary: '',
        summaryKind: 'headline_only' as const,
        category,
        location: truthfulLocation,
        areaId: evidence?.matchedArea?.id ?? null,
        geoScope: evidence?.scope,
        geoEvidence: evidence?.evidenceType,
        geoLabel: evidence ? (lang === 'hi' ? evidence.labelHi : evidence.labelEn) : undefined,
        source: article.domain || sourceUrl.hostname,
        sourceUrl: sourceUrl.toString(),
        imageUrl: this.safeImageUrl(article.socialimage ?? null),
        publishedAt: timestamp,
        language: lang,
      }];
    });
  }

  /**
   * Annotates and deterministically filters/ranks stories for a canonical scope
   * (`local`, `nearby`, `state`, `india`, `world`). Never pads strict `local` with unrelated items!
   */
  rankAndFilterByScope(articles: NewsArticle[], options: RankedFeedOptions): NewsArticle[] {
    const lang = this.language.language();
    const preferred = new Set(options.preferredTopics ?? []);
    const now = Date.now();

    const annotated = articles.map((article) => {
      const evidence = this.geo.evaluateArticleGeo(
        article.headline,
        article.summary,
        article.location,
        options.area,
      );
      return {
        ...article,
        areaId: evidence.matchedArea?.id ?? article.areaId ?? null,
        geoScope: evidence.scope,
        geoEvidence: evidence.evidenceType,
        geoLabel: lang === 'hi' ? evidence.labelHi : evidence.labelEn,
      };
    });

    const filtered = options.area
      ? annotated.filter((article) => {
          switch (options.scope) {
            case 'local':
              return article.geoScope === 'local';
            case 'nearby':
              return article.geoScope === 'nearby';
            case 'state':
              return (
                article.geoScope === 'local' ||
                article.geoScope === 'nearby' ||
                article.geoScope === 'state'
              );
            case 'world':
              return article.category === 'अंतरराष्ट्रीय';
            default:
              return true;
          }
        })
      : annotated;

    if (options.sort === 'latest') {
      return [...filtered].sort(
        (a, b) =>
          (Date.parse(b.publishedAt) || 0) - (Date.parse(a.publishedAt) || 0) ||
          a.id.localeCompare(b.id),
      );
    }

    const scoreArticle = (article: NewsArticle): number => {
      const ageHours = Math.max(0, (now - (Date.parse(article.publishedAt) || 0)) / 3_600_000);
      const freshness = Math.max(0, 48 - ageHours) * 0.5;
      const scopeBoost =
        article.geoScope === 'local'
          ? 40
          : article.geoScope === 'nearby'
            ? 22
            : article.geoScope === 'state'
              ? 12
              : 0;
      const evidenceBoost = article.geoEvidence === 'editorial' ? 15 : article.geoEvidence === 'alias_match' ? 8 : 0;
      const breakingBoost = article.breaking ? 30 : 0;
      const topicIdx = NEWS_CATEGORIES.indexOf(article.category as NewsCategory);
      const topicKey = topicIdx >= 0 ? TOPIC_KEYS[topicIdx] : '';
      const prefBoost = topicKey && preferred.has(topicKey) ? 6 : 0;
      return breakingBoost + scopeBoost + evidenceBoost + freshness + prefBoost;
    };

    return [...filtered].sort(
      (a, b) =>
        scoreArticle(b) - scoreArticle(a) ||
        (Date.parse(b.publishedAt) || 0) - (Date.parse(a.publishedAt) || 0) ||
        a.id.localeCompare(b.id),
    );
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
      return this.readFromProvider(
        category,
        this.localAreaQuery(localArea),
        offset,
        localArea.district,
        fresh,
      );
    }
    return this.read(category, undefined, offset, fresh);
  }

  private localAreaQuery(area: LocalNewsArea): string {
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
        ? `:${encodeURIComponent(localArea.areaId ?? `${localArea.district}|${localArea.state}`)}`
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
    const key = this.cacheKey(category, localArea);
    try {
      localStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), articles }));
    } catch {
      // Live feed continues working if local storage is unavailable or full.
    }
    void this.db.saveFeed(key, category, this.language.language(), articles);
  }

  async cachedAsync(
    category: NewsCategory,
    localArea?: LocalNewsArea | null,
  ): Promise<{ articles: NewsArticle[]; savedAt: Date | null }> {
    const key = this.cacheKey(category, localArea);
    const idbFeed = await this.db.getFeed(key, FEED_CACHE_MAX_AGE_MS);
    if (idbFeed && idbFeed.articles.length > 0) {
      return {
        articles: idbFeed.articles.filter((article) => this.isNewsArticle(article)),
        savedAt: new Date(idbFeed.savedAt),
      };
    }
    const local = this.readCachedFeed(category, localArea);
    return {
      articles: local?.articles ?? [],
      savedAt: local ? new Date(local.savedAt) : null,
    };
  }

  async searchOffline(query: string, category?: string): Promise<NewsArticle[]> {
    return this.db.searchOffline(query, this.language.language(), category);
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
