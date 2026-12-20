import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NEWS_TOPIC_KEYS } from '../../core/models/news.models';
import {
  Component,
  HostListener,
  NgZone,
  OnDestroy,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { Subscription } from 'rxjs';
import {
  NEWS_PAGE_SIZE,
  NewsService,
  TOPIC_EN,
  TOPIC_KEYS,
} from '../../core/services/news.service';
import { LanguageService } from '../../core/services/language.service';
import type { Language } from '../../core/services/language.service';
import { NewsArticle, NEWS_CATEGORIES, NewsCategory } from '../../core/models/news.models';
import { BookmarkService } from '../../core/services/bookmark.service';
import { TopicPreferencesService } from '../../core/services/topic-preferences.service';
import { LocationService } from '../../core/services/location.service';
import { NewsReaderService } from '../../core/services/news-reader.service';
import { TrendingSectionComponent, findTrending } from './trending-section.component';

@Component({
  selector: 'app-home',
  imports: [DatePipe, TrendingSectionComponent],
  templateUrl: './home.component.html',
  styleUrl: './home.component.scss',
})
export class HomeComponent implements OnDestroy {
  private readonly service = inject(NewsService);
  private readonly zone = inject(NgZone);
  private request?: Subscription;
  private moreRequest?: Subscription;
  private refreshInterval?: ReturnType<typeof setInterval>;

  readonly lang = inject(LanguageService);
  readonly location = inject(LocationService);
  readonly bookmarks = inject(BookmarkService);
  readonly reader = inject(NewsReaderService);
  readonly preferences = inject(TopicPreferencesService);
  readonly categories = NEWS_CATEGORIES;
  readonly quickTopics: NewsCategory[] = ['राष्ट्रीय', 'अंतरराष्ट्रीय'];
  readonly skeletonCards = [0, 1, 2, 3, 4, 5];
  readonly articles = signal<NewsArticle[]>([]);
  readonly loading = signal(true);
  readonly refreshing = signal(false);
  readonly error = signal('');
  private readonly router = inject(Router);
  readonly topNews = signal(false);
  readonly activeCategory = signal<NewsCategory>('सभी');
  readonly currentIndex = signal(0);
  readonly isOnline = signal(typeof navigator === 'undefined' ? true : navigator.onLine);
  readonly hasMore = signal(false);
  readonly loadingMore = signal(false);
  readonly retryMore = signal(false);
  readonly readerError = signal('');
  readonly nextOffset = signal(0);
  readonly topics = signal(false);
  readonly lastUpdated = signal<Date | null>(null);
  readonly readerSettings = signal(false);
  private touchStart?: { x: number; y: number };

  readonly displayArticles = computed(() => {
    const articles = this.articles();
    if (this.topNews()) return findTrending(articles).map(story => story.article);
    const preferred = this.preferences.topics();
    if (this.activeCategory() !== 'सभी' || preferred.length === 0) return articles;

    return [...articles].sort(
      (a, b) =>
        Number(!preferred.includes(this.topicFor(a.category))) -
        Number(!preferred.includes(this.topicFor(b.category))),
    );
  });
  readonly currentArticle = computed(() => this.displayArticles()[this.currentIndex()] ?? null);

  constructor() {
    inject(ActivatedRoute).queryParamMap.pipe(takeUntilDestroyed()).subscribe(params => {
      const topic = params.get('topic');
      const category = NEWS_CATEGORIES[NEWS_TOPIC_KEYS.findIndex(key => key === topic)] ?? 'सभी';
      this.stopReader();
      this.topics.set(false);
      this.currentIndex.set(0);
      this.topNews.set(topic === 'top');
      this.activeCategory.set(category);
    });

    effect(() => {
      if (!this.lang.selected() || !this.preferences.ready() || !this.location.ready()) return;
      this.lang.language();
      this.activeCategory();
      this.location.area();
      untracked(() => this.reload(true));
    });

    if (typeof window !== 'undefined') {
      this.zone.runOutsideAngular(() => {
        this.refreshInterval = setInterval(() => {
          if (!document.hidden && navigator.onLine) this.zone.run(() => this.reload());
        }, 60_000);
      });
    }
  }

  label(category: string): string {
    const index = NEWS_CATEGORIES.indexOf(category as NewsCategory);
    return this.lang.t(category, TOPIC_EN[index] || category);
  }

  private topicFor(category: string): string {
    const index = NEWS_CATEGORIES.indexOf(category as NewsCategory);
    return index < 0 ? 'all' : TOPIC_KEYS[index];
  }

  ngOnDestroy(): void {
    this.request?.unsubscribe();
    this.moreRequest?.unsubscribe();
    if (this.refreshInterval) clearInterval(this.refreshInterval);
    if (this.reader.activeArticleId()) {
      void this.reader.stop().catch((error: unknown) => {
        console.error('Could not stop the news reader.', error);
      });
    }
  }

  reload(reset = false): void {
    if (reset) this.stopReader();
    this.request?.unsubscribe();
    this.moreRequest?.unsubscribe();
    const category = this.activeCategory();
    const localArea = this.location.area();

    if (reset) {
      this.currentIndex.set(0);
      const cached = this.shuffleArticles(this.service.cached(category, localArea));
      this.articles.set(cached);
      this.nextOffset.set(cached.length);
      this.hasMore.set(cached.length >= NEWS_PAGE_SIZE);
      this.lastUpdated.set(this.service.cachedAt(category, localArea));
    }

    const retainedArticles = this.articles().slice(NEWS_PAGE_SIZE);
    const retainedOffset = this.nextOffset();
    const retainedHasMore = this.hasMore();
    const hasCachedArticles = this.articles().length > 0;
    this.loadingMore.set(false);
    this.retryMore.set(false);
    this.loading.set(!hasCachedArticles);
    this.refreshing.set(hasCachedArticles);
    this.error.set('');

    if (!this.isOnline()) {
      this.loading.set(false);
      this.refreshing.set(false);
      return;
    }

    this.request = this.service.getByCategoryPage(category, 0, localArea).subscribe({
      next: (page) => {
        const firstPage = this.shuffleArticles(page.articles);
        const firstPageIds = new Set(firstPage.map((article) => article.id));
        const retained = retainedArticles.filter((article) => !firstPageIds.has(article.id));
        const articles = [...firstPage, ...retained];
        this.articles.set(articles);
        this.currentIndex.update((index) => Math.min(index, Math.max(0, articles.length - 1)));
        this.nextOffset.set(
          retained.length ? Math.max(page.nextOffset, retainedOffset) : page.nextOffset,
        );
        this.hasMore.set(page.hasMore || (retained.length > 0 && retainedHasMore));
        this.service.save(category, articles, localArea);
        this.lastUpdated.set(new Date());
        this.loading.set(false);
        this.refreshing.set(false);
      },
      error: (error: unknown) => {
        this.loading.set(false);
        this.refreshing.set(false);
        this.error.set(this.service.userFacingError(error));
      },
    });
  }

  selectCategory(category: NewsCategory | 'top'): void {
    const topic = category === 'top' ? 'top' : NEWS_TOPIC_KEYS[NEWS_CATEGORIES.indexOf(category)];
    this.topics.set(false);
    void this.router.navigate(['/'], { queryParams: topic === 'all' ? {} : { topic } });
  }

  toggleTopics(): void {
    this.topics.update((open) => !open);
  }

  toggleReaderSettings(): void {
    this.readerSettings.update((open) => !open);
    if (this.readerSettings() && !this.reader.voicesLoaded() && !this.reader.voicesLoading()) {
      this.loadReaderVoices();
    }
  }

  refreshReaderVoices(): void {
    this.loadReaderVoices(true);
  }

  private loadReaderVoices(force = false): void {
    this.readerError.set('');
    void this.reader.loadVoices(force).catch((error: unknown) => {
      console.error('Could not load available speech voices.', error);
      this.readerError.set(
        this.lang.t(
          'इस डिवाइस की आवाज़ों को लोड नहीं किया जा सका।',
          'Could not load this device’s available voices.',
        ),
      );
    });
  }

  changeReaderVoice(language: Language, event: Event): void {
    if (!(event.target instanceof HTMLSelectElement)) return;
    try {
      this.reader.selectVoice(language, event.target.value);
      this.readerError.set('');
    } catch (error) {
      console.error('Could not select the speech voice.', error);
      this.readerError.set(
        this.lang.t(
          'इस आवाज़ को चुना नहीं जा सका।',
          'That voice could not be selected.',
        ),
      );
    }
  }

  togglePreference(category: NewsCategory): void {
    this.preferences.toggle(category);
  }

  previousArticle(): void {
    if (this.currentIndex() > 0) {
      this.stopReader();
      this.currentIndex.update((index) => index - 1);
    }
  }

  nextArticle(): void {
    if (this.loadingMore()) return;
    this.stopReader();
    if (this.currentIndex() < this.displayArticles().length - 1) {
      this.currentIndex.update((index) => index + 1);
    } else if (!this.topNews() && this.hasMore()) {
      this.loadMore();
    }
  }

  loadMore(): void {
    if (!this.hasMore() || this.loadingMore()) return;
    const category = this.activeCategory();
    const localArea = this.location.area();
    const offset = this.nextOffset();
    this.loadingMore.set(true);
    this.retryMore.set(false);
    this.error.set('');

    this.moreRequest = this.service.getByCategoryPage(category, offset, localArea).subscribe({
      next: (page) => {
        const current = this.articles();
        const currentIds = new Set(current.map((article) => article.id));
        const additions = this.shuffleArticles(
          page.articles.filter((article) => !currentIds.has(article.id)),
        );
        const articles = [...current, ...additions];
        this.articles.set(articles);
        this.nextOffset.set(page.nextOffset);
        this.hasMore.set(page.hasMore && additions.length > 0);
        this.loadingMore.set(false);
        this.service.save(category, articles, localArea);
        if (additions.length > 0) {
          const preferredIndex = this.displayArticles().findIndex(
            (article) => article.id === additions[0].id,
          );
          this.currentIndex.set(preferredIndex >= 0 ? preferredIndex : current.length);
        }
      },
      error: (error: unknown) => {
        this.loadingMore.set(false);
        this.retryMore.set(true);
        this.error.set(this.service.userFacingError(error));
      },
    });
  }

  onTouchStart(event: TouchEvent): void {
    const touch = event.touches[0];
    if (touch) this.touchStart = { x: touch.clientX, y: touch.clientY };
  }

  onTouchEnd(event: TouchEvent): void {
    const start = this.touchStart;
    const touch = event.changedTouches[0];
    this.touchStart = undefined;
    if (!start || !touch) return;

    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;
    if (Math.abs(deltaX) < 45 || Math.abs(deltaX) <= Math.abs(deltaY)) return;
    if (deltaX < 0) this.nextArticle();
    else this.previousArticle();
  }

  @HostListener('document:visibilitychange')
  visibilityChanged(): void {
    this.isOnline.set(navigator.onLine);
    if (!document.hidden && navigator.onLine && this.lang.selected()) this.reload();
  }

  @HostListener('window:online')
  online(): void {
    this.isOnline.set(true);
    if (this.lang.selected()) this.reload();
  }

  @HostListener('window:offline')
  offline(): void {
    this.isOnline.set(false);
  }

  private shuffleArticles(articles: NewsArticle[]): NewsArticle[] {
    const shuffled = [...articles];
    for (let index = shuffled.length - 1; index > 0; index--) {
      const randomIndex = Math.floor(Math.random() * (index + 1));
      [shuffled[index], shuffled[randomIndex]] = [shuffled[randomIndex], shuffled[index]];
    }
    return shuffled;
  }

  openSource(article: NewsArticle): void {
    if (/^https?:\/\//i.test(article.sourceUrl)) {
      window.open(article.sourceUrl, '_blank', 'noopener,noreferrer');
    }
  }

  share(article: NewsArticle): void {
    if (navigator.share) {
      void navigator.share({ title: article.headline, url: article.sourceUrl }).catch(() => {});
    } else {
      void navigator.clipboard?.writeText(article.sourceUrl).catch(() => {});
    }
  }

  toggleReader(article: NewsArticle): void {
    this.readerError.set('');
    void this.reader.toggle(article).catch((error: unknown) => {
      console.error('Could not read the selected news story.', error);
      this.readerError.set(
        this.lang.t(
          'इस खबर को पढ़ने के लिए टेक्स्ट-टू-स्पीच सुविधा उपलब्ध नहीं है।',
          'Text-to-speech is unavailable for this story on this device.',
        ),
      );
    });
  }

  private stopReader(): void {
    if (!this.reader.activeArticleId()) return;
    void this.reader.stop().catch((error: unknown) => {
      console.error('Could not stop the news reader.', error);
      this.readerError.set(
        this.lang.t('रीडर बंद नहीं हो सका।', 'The news reader could not be stopped.'),
      );
    });
  }
}