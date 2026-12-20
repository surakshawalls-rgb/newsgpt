import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NEVER } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NewsArticle } from '../../core/models/news.models';
import { BookmarkService } from '../../core/services/bookmark.service';
import { LanguageService } from '../../core/services/language.service';
import { LocationService } from '../../core/services/location.service';
import { NewsReaderService } from '../../core/services/news-reader.service';
import { NewsService } from '../../core/services/news.service';
import { PushNotificationService } from '../../core/services/push-notification.service';
import { ReelsComponent } from './reels.component';

function setup() {
  vi.useFakeTimers();
  const activeArticleId = signal<string | null>(null);
  const toggle = vi.fn(async (story: NewsArticle) => activeArticleId.set(story.id));
  const stop = vi.fn(async () => activeArticleId.set(null));
  TestBed.configureTestingModule({
    imports: [ReelsComponent],
    providers: [
      provideRouter([]),
      { provide: NewsReaderService, useValue: { activeArticleId, toggle, stop } },
      { provide: BookmarkService, useValue: { has: () => false } },
      { provide: LanguageService, useValue: { language: signal('en'), t: (_: string, en: string) => en } },
      { provide: LocationService, useValue: { area: signal(null) } },
      { provide: PushNotificationService, useValue: { opened: signal(null) } },
      { provide: NewsService, useValue: { cached: () => [], getByCategoryPage: () => NEVER } },
    ],
  });
  const fixture = TestBed.createComponent(ReelsComponent);
  fixture.detectChanges();
  fixture.detectChanges();
  const component = fixture.componentInstance;
  const stories: NewsArticle[] = ['one', 'two', 'three'].map(id => ({
    id, headline: id, category: 'News', source: 'Daily', sourceUrl: 'https://example.com',
    publishedAt: '2026-01-01T00:00:00Z', language: 'en', summary: '', location: '',
  }));
  component.articles.set(stories);
  const feed = fixture.nativeElement.querySelector('main');
  Object.defineProperty(feed, 'clientHeight', { value: 500 });
  const scroll = (index: number) => {
    feed.scrollTop = index * 500;
    component.onScroll();
  };
  return { fixture, component, stories, scroll, toggle, stop, activeArticleId };
}

describe('Reel narration', () => {
  afterEach(() => vi.useRealTimers());

  it('continues after natural completion and stays silent once muted', async () => {
    const { component, stories, scroll, toggle, activeArticleId } = setup();
    scroll(1);
    await vi.advanceTimersByTimeAsync(250);
    expect(toggle).not.toHaveBeenCalled();
    component.listen(stories[1]);
    expect(toggle).toHaveBeenCalledWith(stories[1]);
    activeArticleId.set(null);
    scroll(2);
    await vi.advanceTimersByTimeAsync(250);
    expect(toggle).toHaveBeenLastCalledWith(stories[2]);
    component.listen(stories[2]);
    scroll(1);
    await vi.advanceTimersByTimeAsync(250);
    expect(toggle).toHaveBeenCalledTimes(2);
    expect(component.autoListen()).toBe(false);
  });

  it('interrupts speech, skips intermediate reels and cancels pending speech on exit', async () => {
    const { fixture, component, stories, scroll, toggle, stop } = setup();
    component.listen(stories[0]);
    scroll(1);
    expect(stop).toHaveBeenCalledOnce();
    scroll(2);
    await vi.advanceTimersByTimeAsync(250);
    expect(toggle.mock.calls.map(([article]) => article.id)).toEqual(['one', 'three']);
    scroll(1);
    fixture.destroy();
    await vi.advanceTimersByTimeAsync(250);
    expect(toggle).toHaveBeenCalledTimes(2);
  });
});
