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
import { SESSION_KEY, buildSnapshot } from '../../core/utils/reel-stack';
import { ReelsComponent } from './reels.component';

function setup(count = 3) {
  localStorage.clear();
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
  const names = count === 3 ? ['one', 'two', 'three'] : Array.from({ length: count }, (_, i) => `s${i}`);
  const stories: NewsArticle[] = names.map(id => ({
    id, headline: id, category: 'News', source: 'Daily', sourceUrl: `https://example.com/${id}`,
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

describe('Reel history', () => {
  afterEach(() => vi.useRealTimers());

  const extra = (stories: NewsArticle[], ...names: string[]): NewsArticle[] =>
    names.map(id => ({ ...stories[0], id, headline: id, sourceUrl: `https://example.com/${id}` }));
  const ids = (list: NewsArticle[]) => list.map(item => item.id);

  it('keeps the reels the reader was shown when more stories load', () => {
    const { component, stories, scroll } = setup(12);
    scroll(8);
    component['show']([...extra(stories, 'n1', 'n2'), ...[...stories].reverse()]);
    expect(ids(component.articles().slice(0, 10))).toEqual(ids(stories.slice(0, 10)));
    expect(ids(component.articles().slice(10, 12))).toEqual(['n1', 'n2']);
    expect(component.index()).toBe(8);
  });

  it('keeps reels in order when the reader scrolls back up after a load', () => {
    const { component, stories, scroll } = setup(12);
    scroll(6);
    component['show']([...extra(stories, 'n1'), ...stories]);
    scroll(2);
    scroll(0);
    expect(ids(component.articles().slice(0, 8))).toEqual(ids(stories.slice(0, 8)));
  });

  it('only upgrades the first screen of a new feed until the reader moves', () => {
    const { component, stories, scroll } = setup(6);
    component['settled'] = false;
    component['show']([...extra(stories, 'n1'), ...stories]);
    expect(component.articles()[0].id).toBe('n1');
    scroll(1);
    component['show']([...extra(stories, 'n2'), ...component.articles()]);
    expect(component.articles()[0].id).toBe('n1');
    expect(component.articles().some(item => item.id === 'n2')).toBe(true);
    expect(component.articles().findIndex(item => item.id === 'n2')).toBeGreaterThan(1);
  });

  it('saves the stack and puts it back with the same reels and place', () => {
    const { component, stories, scroll } = setup(10);
    scroll(4);
    component['saveStack']();
    const saved = localStorage.getItem(SESSION_KEY);
    expect(saved).not.toBeNull();

    component.articles.set([]);
    component.index.set(0);
    expect(component['restoreStack']()).toBe(true);
    expect(ids(component.articles())).toEqual(ids(stories));
    expect(component.index()).toBe(4);
    expect(component['furthest']).toBe(4);
  });

  it('starts fresh when the saved session is old or for another language', () => {
    const { component, stories } = setup(5);
    const old = buildSnapshot(stories, 2, 2, 'en', '', Date.now() - 7 * 60 * 60 * 1000);
    localStorage.setItem(SESSION_KEY, JSON.stringify(old));
    expect(component['restoreStack']()).toBe(false);
    const hindi = buildSnapshot(stories, 2, 2, 'hi', '', Date.now());
    localStorage.setItem(SESSION_KEY, JSON.stringify(hindi));
    expect(component['restoreStack']()).toBe(false);
  });

  it('refreshes on a pull down at the very top, but not mid-feed or on a small pull', () => {
    const { component, scroll } = setup(5);
    const refresh = vi.spyOn(component, 'refresh').mockImplementation(() => {});
    const touch = (y: number, x = 100) => ({ clientX: x, clientY: y });
    const pull = (from: number, to: number) => {
      component.touchStart({ touches: [touch(from)] } as unknown as TouchEvent);
      component.touchEnd({ changedTouches: [touch(to)] } as unknown as TouchEvent);
    };

    pull(100, 150);
    expect(refresh).not.toHaveBeenCalled();
    pull(100, 260);
    expect(refresh).toHaveBeenCalledOnce();

    scroll(2);
    pull(100, 300);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('draws only the reels near the screen once the stack is long', () => {
    const { component } = setup(150);
    expect(component.nearby(3)).toBe(true);
    expect(component.nearby(80)).toBe(false);
  });
});
