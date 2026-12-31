import { NewsReaderService } from '../../core/services/news-reader.service';
import { ArticleAiInsight, NewsAiService } from '../../core/services/news-ai.service';
import { DatePipe } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationSkipped, Router } from '@angular/router';
import { Subscription, catchError, from, map, mergeMap, of, timeout } from 'rxjs';
import { NEWS_CATEGORIES, NewsArticle, NewsCategory } from '../../core/models/news.models';
import { BookmarkService } from '../../core/services/bookmark.service';
import { LanguageService } from '../../core/services/language.service';
import { LocationService } from '../../core/services/location.service';
import { NewsService, TOPIC_EN } from '../../core/services/news.service';
import { PushNotificationService } from '../../core/services/push-notification.service';

// Keeps every category in the mix without rendering hundreds of full-screen cards.
const PER_CATEGORY = 10;
const SEEN_KEY = 'newsgpt-reels-seen-v1';
const MAX_SEEN = 1000;

function newestFirst(articles: NewsArticle[]): NewsArticle[] {
  const unique = [...new Map(articles.map((article) => [article.id, article])).values()];
  return unique.sort((a, b) => (Date.parse(b.publishedAt) || 0) - (Date.parse(a.publishedAt) || 0));
}

@Component({
  selector: 'app-reels',
  imports: [DatePipe],
  templateUrl: './reels.component.html',
  styleUrl: './reels.component.scss',
})
export class ReelsComponent {
  readonly autoListen = signal(false);
  private narrationTimer?: ReturnType<typeof setTimeout>;
  private narrationVersion = 0;
  private stopping?: Promise<void>;
  private readonly reader = inject(NewsReaderService);
  private readonly ai = inject(NewsAiService);
  readonly tones = ['#be123c', '#1d4ed8', '#0f766e', '#334155'];
  readonly index = signal(0);
  readonly notice = signal('');
  readonly activeInsight = signal<ArticleAiInsight | null>(null);
  readonly insightOpen = signal(false);
  private messageTimer?: ReturnType<typeof setTimeout>;

  private readonly news = inject(NewsService);
  private readonly location = inject(LocationService);
  private readonly feed = viewChild.required<ElementRef<HTMLElement>>('feed');
  private request?: Subscription;
  private readonly push = inject(PushNotificationService);
  readonly lang = inject(LanguageService);
  readonly bookmarks = inject(BookmarkService);
  readonly articles = signal<NewsArticle[]>([]);
  readonly loading = signal(true);
  private readonly browserReady = signal(false);
  readonly newCount = signal<number | null>(null);
  private readonly seen = new Set<string>();

  constructor() {
    afterNextRender(() => {
      this.restoreSeen();
      this.browserReady.set(true);
    });
    // Loads on opening, and again when the language or district changes.
    effect(() => {
      if (!this.browserReady()) return;
      this.lang.language();
      this.location.area();
      this.push.opened();
      untracked(() => this.refresh());
    });
    // Tapping the Reels icon while already on this page.
    inject(Router)
      .events.pipe(takeUntilDestroyed())
      .subscribe((event) => {
        if (!(event instanceof NavigationSkipped) || event.url !== '/reels') return;
        // Clearing a tapped story refreshes through the effect above.
        if (this.push.opened()) this.push.opened.set(null);
        else this.refresh();
      });
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.messageTimer);
      this.stopAudio();
      this.request?.unsubscribe();
      this.push.opened.set(null);
    });
  }

  refresh(): void {
    this.index.set(0);
    this.stopAudio();
    this.request?.unsubscribe();
    const categories = NEWS_CATEGORIES.slice(1);
    const area = this.location.area();
    // Fixed for this refresh, so the story being read is not pushed away while loading.
    const seenBefore = new Set(this.seen);
    const unseenFirst = (list: NewsArticle[]) => {
      const sorted = newestFirst(list);
      return [
        ...sorted.filter((article) => !seenBefore.has(article.id)),
        ...sorted.filter((article) => seenBefore.has(article.id)),
      ];
    };
    const cached = unseenFirst(
      categories.flatMap((category) =>
        unseenFirst(this.news.cached(category, area)).slice(0, PER_CATEGORY),
      ),
    );
    let fresh: NewsArticle[] = [];
    this.articles.set(this.pinned(cached));
    this.loading.set(true);
    this.newCount.set(null);
    this.scrollToTop();
    const first = this.articles()[0];
    if (first) {
      this.markSeen(first.id);
      this.queueNarration(first);
    }

    this.request = from(categories)
      .pipe(
        mergeMap((category: NewsCategory) =>
          this.news.getByCategoryPage(category, 0, area, true).pipe(
            timeout(45_000),
            map((page) => unseenFirst(page.articles).slice(0, PER_CATEGORY)),
            // One failed category must not stop the others.
            catchError(() => of<NewsArticle[]>([])),
          ),
        ),
      )
      .subscribe({
        next: (batch) => {
          fresh = [...fresh, ...batch];
          this.show(unseenFirst([...fresh, ...cached]));
        },
        complete: () => {
          const latest = unseenFirst(fresh.length ? fresh : cached);
          this.show(latest);
          this.loading.set(false);
          this.newCount.set(
            fresh.length ? latest.filter((article) => !seenBefore.has(article.id)).length : null,
          );
        },
      });
  }

  onScroll(): void {
    const element = this.feed().nativeElement;
    if (!element.clientHeight) return;
    const index = Math.round(element.scrollTop / element.clientHeight);
    const article = this.articles()[index];
    if (article && index !== this.index()) {
      this.stopAudio();
      this.insightOpen.set(false);
      this.activeInsight.set(null);
      this.index.set(index);
      this.markSeen(article.id);
      this.queueNarration(article);
    }
    if (index > 0) this.newCount.set(null);
  }

  /** Puts the story from a tapped notification first. */
  private pinned(list: NewsArticle[]): NewsArticle[] {
    const opened = untracked(() => this.push.opened());
    if (!opened) return list;
    return [
      opened,
      ...list.filter((item) => item.id !== opened.id && item.sourceUrl !== opened.sourceUrl),
    ];
  }

  private markSeen(id: string): void {
    this.seen.add(id);
    try {
      localStorage.setItem(SEEN_KEY, JSON.stringify([...this.seen].slice(-MAX_SEEN)));
    } catch {
      // Without storage, seen stories are remembered only while this page is open.
    }
  }

  private restoreSeen(): void {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]');
      if (Array.isArray(saved)) for (const id of saved) this.seen.add(String(id));
    } catch {
      // Start with nothing seen.
    }
  }

  /** At the top, the newest story leads. Further down, only the stories below can change. */
  private show(stories: NewsArticle[]): void {
    const latest = this.pinned(stories);
    const element = this.feed().nativeElement;
    const current = element.clientHeight ? Math.round(element.scrollTop / element.clientHeight) : 0;
    // Preserve the first reel while narration is enabled and other categories arrive.
    if (current === 0 && !(this.autoListen() && this.articles().length)) {
      if (this.articles()[0]?.id !== latest[0]?.id) this.stopAudio();
      this.articles.set(latest);
      if (latest.length) {
        this.markSeen(latest[0].id);
        this.queueNarration(latest[0]);
      }
      this.scrollToTop();
      return;
    }
    const seen = this.articles().slice(0, current + 1);
    const seenIds = new Set(seen.map((article) => article.id));
    this.articles.set([...seen, ...latest.filter((article) => !seenIds.has(article.id))]);
  }

  private scrollToTop(): void {
    const reset = () => (this.feed().nativeElement.scrollTop = 0);
    reset();
    // Again after the new cards render, or scroll snapping can stay on the old first card.
    requestAnimationFrame(reset);
  }

  label(category: string): string {
    const index = NEWS_CATEGORIES.indexOf(category as NewsCategory);
    return this.lang.t(category, TOPIC_EN[index] ?? category);
  }

  move(direction: number, event?: Event): void {
    event?.preventDefault();
    const feed = this.feed().nativeElement;
    feed.scrollTo({
      top: (this.index() + direction) * feed.clientHeight,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }

  private stopAudio(): void {
    clearTimeout(this.narrationTimer);
    this.narrationVersion++;
    if (this.reader.activeArticleId()) {
      this.stopping = this.reader.stop().catch(() => {});
    }
  }

  listen(article: NewsArticle): void {
    this.stopAudio();
    this.autoListen.update(enabled => !enabled);
    if (this.autoListen()) void this.narrate(article, this.narrationVersion);
  }

  private queueNarration(article: NewsArticle): void {
    if (!this.autoListen()) return;
    const version = this.narrationVersion;
    // Avoid speaking intermediate stories during a fast swipe.
    this.narrationTimer = setTimeout(() => void this.narrate(article, version), 180);
  }

  private async narrate(article: NewsArticle, version: number): Promise<void> {
    if (this.stopping) await this.stopping;
    if (version !== this.narrationVersion || !this.autoListen()) return;
    try {
      await this.reader.toggle(article);
    } catch {
      if (version !== this.narrationVersion) return;
      this.autoListen.set(false);
      this.notify(this.lang.t('आवाज़ उपलब्ध नहीं है', 'Audio unavailable'));
    }
  }

  private notify(message: string): void {
    this.notice.set(message);
    clearTimeout(this.messageTimer);
    this.messageTimer = setTimeout(() => this.notice.set(''), 2400);
  }

  async toggleInsight(article: NewsArticle): Promise<void> {
    if (this.insightOpen() && this.activeInsight()?.articleId === article.id) {
      this.insightOpen.set(false);
      return;
    }
    this.insightOpen.set(true);
    const insight = await this.ai.summarizeArticle(article);
    this.activeInsight.set(insight);
  }

  async share(article: NewsArticle): Promise<void> {
    try {
      if (navigator.share) {
        await navigator.share({ title: article.headline, url: article.sourceUrl });
      } else {
        await navigator.clipboard.writeText(article.sourceUrl);
        this.notify(this.lang.t('लिंक कॉपी किया गया', 'Link copied'));
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        this.notify(this.lang.t('साझा नहीं कर सके', 'Could not share'));
      }
    }
  }
}
