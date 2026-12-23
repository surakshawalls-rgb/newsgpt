import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { NewsArticle } from '../../core/models/news.models';
import { BookmarkService } from '../../core/services/bookmark.service';
import { LanguageService } from '../../core/services/language.service';
import { LocationService } from '../../core/services/location.service';
import { NewsReaderService } from '../../core/services/news-reader.service';
import { NewsService } from '../../core/services/news.service';
import { PushNotificationService } from '../../core/services/push-notification.service';
import { SESSION_KEY, buildSnapshot } from '../../core/utils/reel-stack';
import { ReelsComponent } from './reels.component';

const mk = (id: string, t = '2026-12-22T10:00:00Z'): NewsArticle => ({ id, headline: id, category: 'News', source: 'D', sourceUrl: `https://e.com/${id}`, publishedAt: t, language: 'en', summary: '', location: '' });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function boot(fresh: NewsArticle[], opened: unknown = null) {
  TestBed.configureTestingModule({
    imports: [ReelsComponent],
    providers: [
      provideRouter([]),
      { provide: NewsReaderService, useValue: { activeArticleId: signal(null), toggle: async () => {}, stop: async () => {} } },
      { provide: BookmarkService, useValue: { has: () => false } },
      { provide: LanguageService, useValue: { language: signal('en'), t: (_: string, en: string) => en } },
      { provide: LocationService, useValue: { area: signal(null) } },
      { provide: PushNotificationService, useValue: { opened: signal(opened) } },
      { provide: NewsService, useValue: { cached: () => [], getByCategoryPage: (c: string) => of({ articles: c === 'स्थानीय समाचार' ? fresh : [] }) } },
    ],
  });
  const fixture = TestBed.createComponent(ReelsComponent);
  fixture.detectChanges();
  await sleep(50);
  fixture.detectChanges();
  await sleep(50);
  fixture.detectChanges();
  return fixture.componentInstance;
}

describe('Reels session when the page opens', () => {
  it('loads stories normally on a fresh install', async () => {
    localStorage.clear();
    const c = await boot([mk('a'), mk('b'), mk('c')]);
    expect(c.articles().map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });

  it('restores the same reels and place on reopening, with new stories only below', async () => {
    localStorage.clear();
    const old = ['o1', 'o2', 'o3', 'o4', 'o5'].map((id) => mk(id, '2026-12-22T08:00:00Z'));
    localStorage.setItem(SESSION_KEY, JSON.stringify(buildSnapshot(old, 3, 3, 'en', '', Date.now())));
    const c = await boot([mk('new1', '2026-12-22T11:00:00Z'), mk('new2', '2026-12-22T11:30:00Z')]);
    expect(c.articles().slice(0, 5).map((x) => x.id)).toEqual(['o1', 'o2', 'o3', 'o4', 'o5']);
    expect(c.articles().slice(5).map((x) => x.id).sort()).toEqual(['new1', 'new2']);
    expect(c.index()).toBe(3);
  });

  it('keeps the restored stack untouched when reopened offline', async () => {
    localStorage.clear();
    const old = ['o1', 'o2', 'o3'].map((id) => mk(id));
    localStorage.setItem(SESSION_KEY, JSON.stringify(buildSnapshot(old, 1, 1, 'en', '', Date.now())));
    const c = await boot([]);
    expect(c.articles().map((x) => x.id)).toEqual(['o1', 'o2', 'o3']);
    expect(c.index()).toBe(1);
  });

  it('starts a fresh feed when the saved session is 7 hours old', async () => {
    localStorage.clear();
    const old = ['o1', 'o2'].map((id) => mk(id));
    localStorage.setItem(SESSION_KEY, JSON.stringify(buildSnapshot(old, 1, 1, 'en', '', Date.now() - 7 * 3600_000)));
    const c = await boot([mk('z1'), mk('z2')]);
    expect(c.articles().map((x) => x.id)).toEqual(['z1', 'z2']);
    expect(c.index()).toBe(0);
  });

  it('starts a fresh feed with the story opened from a notification first', async () => {
    localStorage.clear();
    const old = ['o1', 'o2'].map((id) => mk(id));
    localStorage.setItem(SESSION_KEY, JSON.stringify(buildSnapshot(old, 1, 1, 'en', '', Date.now())));
    const c = await boot([mk('z1')], mk('pushed'));
    expect(c.articles()[0].id).toBe('pushed');
  });
});
