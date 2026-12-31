import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NewsArticle } from '../models/news.models';
import { NewsDbService } from './news-db.service';

function makeArticle(overrides: Partial<NewsArticle> & { id: string }): NewsArticle {
  return {
    headline: `Headline ${overrides.id}`,
    summary: 'Summary text for testing offline indexing.',
    category: 'राष्ट्रीय',
    location: 'भदोही',
    source: 'Test Daily',
    sourceUrl: `https://example.com/${overrides.id}`,
    publishedAt: '2026-12-30T10:00:00.000Z',
    language: 'hi',
    ...overrides,
  };
}

describe('NewsDbService', () => {
  let service: NewsDbService;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [NewsDbService] });
    service = TestBed.inject(NewsDbService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('saves and retrieves feeds and supports offline bilingual search', async () => {
    const hiStory = makeArticle({
      id: 'hi-1',
      headline: 'भदोही में नई शिक्षा योजना की घोषणा',
      category: 'शिक्षा',
      language: 'hi',
    });
    const enStory = makeArticle({
      id: 'en-1',
      headline: 'India launches AI education mission for schools',
      category: 'Education',
      language: 'en',
    });

    await service.saveFeed('feed:hi:all', 'सभी', 'hi', [hiStory]);
    await service.saveFeed('feed:en:all', 'सभी', 'en', [enStory]);

    const feed = await service.getFeed('feed:hi:all');
    expect(feed?.articles).toHaveLength(1);
    expect(feed?.articles[0].id).toBe('hi-1');

    const hiMatches = await service.searchOffline('भदोही शिक्षा', 'hi');
    expect(hiMatches.map((a) => a.id)).toContain('hi-1');

    const enMatches = await service.searchOffline('AI mission', 'en');
    expect(enMatches.map((a) => a.id)).toContain('en-1');
  });

  it('stores bookmarks, expires stale AI cache entries, and clears only cache stores', async () => {
    const story = makeArticle({ id: 'keep-me' });
    await service.putBookmark(story);
    await service.saveFeed('temp-feed', 'सभी', 'hi', [story]);
    await service.setAiCache('fresh-ai', { tldr: 'ok' }, 60_000);
    await service.setAiCache('expired-ai', { tldr: 'old' }, -10);

    expect(await service.getAiCache('fresh-ai')).toEqual({ tldr: 'ok' });
    expect(await service.getAiCache('expired-ai')).toBeNull();

    await service.clearCache();
    expect(await service.getFeed('temp-feed')).toBeNull();
    expect(await service.getAiCache('fresh-ai')).toBeNull();
    expect((await service.getBookmarks()).map((a) => a.id)).toContain('keep-me');
  });

  it('records reading history, clears it without touching bookmarks, and returns storage stats', async () => {
    const kept = makeArticle({ id: 'keep-bookmark' });
    await service.putBookmark(kept);
    await service.recordRead(makeArticle({ id: 'hist-1' }));
    const history = await service.getHistory();
    expect(history.map((h) => h.id)).toContain('hist-1');

    const stats = await service.getStats();
    expect(stats.historyEntries).toBeGreaterThanOrEqual(1);

    await service.clearHistory();
    expect(await service.getHistory()).toHaveLength(0);
    expect((await service.getBookmarks()).map((a) => a.id)).toContain('keep-bookmark');
  });
});
