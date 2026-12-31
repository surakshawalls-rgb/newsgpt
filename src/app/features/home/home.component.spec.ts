import { provideRouter, Router } from '@angular/router';
import { registerLocaleData } from '@angular/common';
import localeHi from '@angular/common/locales/hi';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { Observable, of } from 'rxjs';
import { vi } from 'vitest';
import { NewsArticle, NewsCategory } from '../../core/models/news.models';
import { BookmarkService } from '../../core/services/bookmark.service';
import { LanguageService } from '../../core/services/language.service';
import { NewsPage, NewsService } from '../../core/services/news.service';
import { LocationService } from '../../core/services/location.service';
import { TopicPreferencesService } from '../../core/services/topic-preferences.service';
import { NewsReaderService } from '../../core/services/news-reader.service';
import { HomeComponent } from './home.component';

describe('HomeComponent carousel', () => {
  let fixture: ComponentFixture<HomeComponent>;
  let responsePage: NewsPage;
  let cachedArticles: NewsArticle[];
  let lastPageRequest: { category: NewsCategory; offset?: number } | undefined;

  beforeEach(async () => {
    responsePage = { articles: [], hasMore: false, nextOffset: 0 };
    cachedArticles = [];
    lastPageRequest = undefined;
    await TestBed.configureTestingModule({
      imports: [HomeComponent],
      providers: [
        provideRouter([]),
        {
          provide: NewsService,
          useValue: {
            cached: () => cachedArticles,
            cachedAt: () => null,
            getByCategory: () => of([]),
            getByCategoryPage: (
              category: NewsCategory,
              offset?: number,
            ): Observable<NewsPage> => {
              lastPageRequest = { category, offset };
              return of(responsePage);
            },
            save: () => {},
            userFacingError: () => '',
          },
        },
        {
          provide: LanguageService,
          useValue: { selected: signal(false), language: signal('hi'), t: (hi: string) => hi },
        },
        {
          provide: TopicPreferencesService,
          useValue: { ready: signal(false), topics: signal([]), toggle: () => {} },
        },
        { provide: BookmarkService, useValue: { has: () => false, toggle: () => {} } },
        {
          provide: NewsReaderService,
          useValue: {
            activeArticleId: signal(null),
            toggle: vi.fn().mockResolvedValue(undefined),
            stop: vi.fn().mockResolvedValue(undefined),
            voicesLoaded: signal(false),
            voicesLoading: signal(false),
            voices: signal([]),
            selectedVoices: signal({ hi: '', en: '' }),
            voicesFor: () => [],
            hasVoiceForLocale: () => false,
            loadVoices: vi.fn().mockResolvedValue(undefined),
            selectVoice: vi.fn(),
          },
        },
        {
          provide: LocationService,
          useValue: {
            ready: signal(true),
            area: signal(null),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(HomeComponent);
    fixture.detectChanges();
    fixture.componentInstance.articles.set([article('one'), article('two')]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fixture.destroy();
  });

  it('switches between ranked headlines, local news and the full feed by URL', async () => {
    const component = fixture.componentInstance;
    const router = TestBed.inject(Router);
    component.articles.set(Array.from({ length: 8 }, (_, i) => ({
      ...article(String(i)), breaking: i === 7,
    })));
    component.currentIndex.set(3);
    component.hasMore.set(true);
    await router.navigateByUrl('/?topic=top');
    expect(component.currentIndex()).toBe(0);
    expect(component.displayArticles()).toHaveLength(5);
    expect(component.currentArticle()?.id).toBe('7');
    component.currentIndex.set(4);
    const load = vi.spyOn(component, 'loadMore');
    component.nextArticle();
    expect(load).not.toHaveBeenCalled();
    await router.navigateByUrl('/?topic=local-news');
    expect(component.activeCategory()).toBe('स्थानीय समाचार');
    expect(component.topNews()).toBe(false);
    await router.navigateByUrl('/');
    expect(component.displayArticles()).toHaveLength(8);
  });

  it('keeps trending links collapsed outside the swipe area', () => {
    registerLocaleData(localeHi, 'hi-IN');
    fixture.componentInstance.loading.set(false);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const panel = root.querySelector('app-trending details') as HTMLDetailsElement;
    expect(panel.open).toBe(false);
    expect(panel.closest('.carousel-stage')).toBeNull();
    panel.querySelector('summary')!.click();
    expect(panel.open).toBe(true);
    expect(panel.querySelectorAll('a').length).toBeGreaterThan(0);
    expect(fixture.componentInstance.currentIndex()).toBe(0);
  });

  it('moves to the next story on a left swipe and the previous story on a right swipe', () => {
    const component = fixture.componentInstance;

    component.onTouchStart(touchEvent('touchstart', 140, 50));
    component.onTouchEnd(touchEvent('touchend', 70, 55));
    expect(component.currentIndex()).toBe(1);

    component.onTouchStart(touchEvent('touchstart', 70, 55));
    component.onTouchEnd(touchEvent('touchend', 140, 50));
    expect(component.currentIndex()).toBe(0);
  });

  it('does not navigate on a vertical swipe', () => {
    const component = fixture.componentInstance;
    component.onTouchStart(touchEvent('touchstart', 140, 20));
    component.onTouchEnd(touchEvent('touchend', 70, 120));

    expect(component.currentIndex()).toBe(0);
  });

  it('loads the next page when advancing past the last story', () => {
    const component = fixture.componentInstance;
    component.articles.set(Array.from({ length: 100 }, (_, index) => article(String(index))));
    component.currentIndex.set(99);
    component.hasMore.set(true);
    component.nextOffset.set(100);
    responsePage = {
      articles: [article('100')],
      hasMore: false,
      nextOffset: 101,
    };

    component.nextArticle();

    expect(lastPageRequest).toEqual({ category: 'सभी', offset: 100 });
    expect(component.currentIndex()).toBe(100);
    expect(component.articles()).toHaveLength(101);
    expect(component.hasMore()).toBe(false);
  });

  it('ranks breaking and newer stories deterministically instead of random shuffling', () => {
    const component = fixture.componentInstance;
    responsePage = {
      articles: [
        { ...article('older'), publishedAt: '2026-12-08T00:00:00.000Z' },
        { ...article('newer'), publishedAt: '2026-12-10T00:00:00.000Z' },
        { ...article('urgent'), publishedAt: '2026-12-07T00:00:00.000Z', breaking: true },
      ],
      hasMore: false,
      nextOffset: 3,
    };
    component.isOnline.set(true);

    component.reload(true);

    expect(component.articles().map((story) => story.id)).toEqual([
      'urgent',
      'newer',
      'older',
    ]);
  });

  it('shows cached stories and skips requests while offline', () => {
    const component = fixture.componentInstance;
    cachedArticles = [article('cached-one'), article('cached-two')];
    component.offline();

    component.reload(true);

    expect(component.isOnline()).toBe(false);
    expect(component.articles().map((story) => story.id)).toHaveLength(2);
    expect(lastPageRequest).toBeUndefined();
  });

  it('refreshes the feed when connectivity returns', () => {
    const component = fixture.componentInstance;
    component.lang.selected.set(true);
    component.offline();

    component.online();

    expect(component.isOnline()).toBe(true);
    expect(lastPageRequest?.category).toBe('सभी');
  });

  it('starts reading the selected story', () => {
    const component = fixture.componentInstance;
    const articleToRead = article('listen');
    component.toggleReader(articleToRead);

    expect(component.reader.toggle).toHaveBeenCalledWith(articleToRead);
  });

  it('loads device voices when opening reader settings', () => {
    const component = fixture.componentInstance;

    component.toggleReaderSettings();

    expect(component.reader.loadVoices).toHaveBeenCalledOnce();
  });

  it('keeps Indian English available in reader settings while the interface is in Hindi', () => {
    const component = fixture.componentInstance;
    component.articles.set([]);
    component.toggleReaderSettings();
    fixture.detectChanges();

    const englishVoice = fixture.nativeElement.querySelector(
      '#reader-voice-en option[value=""]',
    ) as HTMLOptionElement;

    expect(englishVoice.textContent).toContain('en-IN');
  });

  it('can refresh the voice list after a device voice is installed', () => {
    const component = fixture.componentInstance;

    component.refreshReaderVoices();

    expect(component.reader.loadVoices).toHaveBeenCalledWith(true);
  });

  it('closes the voice panel from its close button', () => {
    const component = fixture.componentInstance;
    component.articles.set([]);
    component.toggleReaderSettings();
    fixture.detectChanges();

    const closeButton = fixture.nativeElement.querySelector(
      '#reader-voice-panel .close-topics',
    ) as HTMLButtonElement;
    closeButton.click();

    expect(component.readerSettings()).toBe(false);
  });
});

function article(id: string): NewsArticle {
  return {
    id,
    headline: `Story ${id}`,
    summary: '',
    category: 'राष्ट्रीय',
    location: '',
    source: 'Test source',
    sourceUrl: `https://example.com/${id}`,
    publishedAt: '2026-12-09T00:00:00.000Z',
    language: 'hi',
  };
}

function touchEvent(type: string, clientX: number, clientY: number): TouchEvent {
  const event = new Event(type) as TouchEvent;
  const touch = { clientX, clientY };
  Object.defineProperty(event, type === 'touchstart' ? 'touches' : 'changedTouches', {
    value: [touch],
  });
  return event;
}
