import { NewsReaderService } from '../../core/services/news-reader.service';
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
import {
  SESSION_KEY,
  areaKey,
  buildSnapshot,
  frozenCount,
  isNearby,
  mergeBelow,
  parseSession,
} from '../../core/utils/reel-stack';

// Keeps every category in the mix without rendering hundreds of full-screen cards.
const PER_CATEGORY = 10;
const SEEN_KEY = 'newsgpt-reels-seen-v1';
const MAX_SEEN = 1000;
// Pull down at the very top by this many pixels to start a fresh feed.
const PULL_DISTANCE = 110;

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
  readonly tones = ['#008c85', '#3057aa', '#ac5234', '#724595'];
  readonly index = signal(0);
  readonly notice = signal('');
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

  // History stack: the lowest reel the reader has reached. Everything down to it (plus the
  // next reel) is frozen: it never moves, and nothing is ever inserted above it.
  private furthest = 0;
  // False only while a brand-new feed is loading and the reader has not moved yet.
  private settled = true;
  private started = false;
  private saveTimer?: ReturnType<typeof setTimeout>;
  private pull: { x: number; y: number } | null = null;

  constructor() {
    afterNextRender(() => {
      this.restoreSeen();
      this.browserReady.set(true);
    });
    // Opening: continue the saved session (same reels, same place) if it is recent, then only
    // add new stories below. A new language or district always starts a fresh feed.
    effect(() => {
      if (!this.browserReady()) return;
      this.lang.language();
      this.location.area();
      this.push.opened();
      untracked(() => {
        const first = !this.started;
        this.started = true;
        if (first && !this.push.opened() && this.restoreStack()) this.refresh(true);
        else this.refresh();
      });
    });
    // Keeps the saved copy of the stack and the reader's place up to date.
    effect(() => {
      if (!this.browserReady()) return;
      this.articles();
      this.index();
      untracked(() => this.scheduleSave());
    });
    // Tapping the Reels icon while already on this page.
    inject(Router)
      .events.pipe(takeUntilDestroyed())
      .subscribe((event) => {
        if (!(event instanceof NavigationSkipped) || event.url !== '/reels') return;
        // Clearing a tapped story refreshes through the effect above.
        if (this.push.opened()) this.push.opened.set(null);
        // Like Instagram: the first tap goes back to the top, a tap at the top refreshes.
        else if (this.index() > 0) this.jumpToTop();
        else this.refresh();
      });
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.messageTimer);
      clearTimeout(this.saveTimer);
      if (this.browserReady()) this.saveStack();
      this.stopAudio();
      this.request?.unsubscribe();
      this.push.opened.set(null);
    });
  }

  /**
   * refresh() starts a fresh feed (the stack is replaced, back to the first reel).
   * refresh(true) only tops up: new stories are added below, nothing the reader has
   * been shown moves.
   */
  refresh(append = false): void {
    this.request?.unsubscribe();
    if (!append) {
      this.index.set(0);
      this.furthest = 0;
      this.settled = false;
      this.stopAudio();
    }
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
    this.loading.set(true);
    if (!append) {
      this.articles.set(this.pinned(cached));
      this.newCount.set(null);
      this.scrollToTop();
      const first = this.articles()[0];
      if (first) {
        this.markSeen(first.id);
        this.queueNarration(first);
      }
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
          this.show(unseenFirst([...fresh, ...cached]), append);
        },
        complete: () => {
          // Offline or every category failed while topping up: keep the stack as it is.
          if (!append || fresh.length) this.show(unseenFirst(fresh.length ? fresh : cached), append);
          this.settled = true;
          this.loading.set(false);
          this.newCount.set(
            !append && fresh.length
              ? unseenFirst(fresh).filter((article) => !seenBefore.has(article.id)).length
              : null,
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
      this.index.set(index);
      this.markSeen(article.id);
      this.queueNarration(article);
    }
    // The reader has moved: from now on this reel, and the ones before it, stay put.
    if (index > this.furthest) this.furthest = index;
    if (index > 0) {
      this.settled = true;
      this.newCount.set(null);
    }
  }

  /** Whether reel number i is drawn in full (a very long stack only draws the nearby ones). */
  nearby(i: number): boolean {
    return isNearby(i, this.index(), this.articles().length);
  }

  touchStart(event: TouchEvent): void {
    const touch = event.touches[0];
    const atTop = this.index() === 0 && this.feed().nativeElement.scrollTop <= 0;
    this.pull = touch && atTop ? { x: touch.clientX, y: touch.clientY } : null;
  }

  touchCancel(): void {
    this.pull = null;
  }

  /** Pulling down at the very top starts a fresh feed, like Instagram. */
  touchEnd(event: TouchEvent): void {
    const start = this.pull;
    this.pull = null;
    const end = event.changedTouches[0];
    if (!start || !end) return;
    const down = end.clientY - start.y;
    const sideways = Math.abs(end.clientX - start.x);
    const atTop = this.index() === 0 && this.feed().nativeElement.scrollTop <= 0;
    if (atTop && down >= PULL_DISTANCE && down > sideways * 2) {
      this.notify(this.lang.t('ताज़ा किया जा रहा है…', 'Refreshing…'));
      this.refresh();
    }
  }

  private jumpToTop(): void {
    this.feed().nativeElement.scrollTo({
      top: 0,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }

  /** Puts a saved session back: the same reels in the same order, at the same place. */
  private restoreStack(): boolean {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(SESSION_KEY);
    } catch {
      return false;
    }
    const saved = parseSession(raw, Date.now(), this.lang.language(), areaKey(this.location.area()));
    if (!saved) return false;
    this.articles.set(saved.items);
    this.index.set(saved.index);
    this.furthest = saved.furthest;
    this.settled = true;
    this.loading.set(false);
    this.newCount.set(null);
    const goToPlace = () => {
      const element = this.feed().nativeElement;
      element.scrollTop = saved.index * element.clientHeight;
    };
    goToPlace();
    // Again after the cards render, or scroll snapping can stay on the first card.
    requestAnimationFrame(() => {
      goToPlace();
      requestAnimationFrame(goToPlace);
    });
    return true;
  }

  private scheduleSave(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.saveStack(), 500);
  }

  private saveStack(): void {
    const items = this.articles();
    if (!items.length) return;
    try {
      const snapshot = buildSnapshot(
        items,
        this.index(),
        this.furthest,
        this.lang.language(),
        areaKey(this.location.area()),
        Date.now(),
      );
      localStorage.setItem(SESSION_KEY, JSON.stringify(snapshot));
    } catch {
      // Without storage, the history is kept only while this page is open.
    }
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

  /**
   * Applies a background load. Reels the reader has been shown stay exactly where they are;
   * only the reels below them change. (Before the reader has moved on a brand-new feed, the
   * first screen may still be upgraded to the freshest story.)
   */
  private show(stories: NewsArticle[], keepTail = false): void {
    const latest = this.pinned(stories);
    const frozen = frozenCount(
      this.furthest,
      this.articles().length,
      this.settled,
      this.autoListen() && this.articles().length > 0,
    );
    if (frozen === 0) {
      if (this.articles()[0]?.id !== latest[0]?.id) this.stopAudio();
      this.articles.set(mergeBelow([], 0, latest));
      if (latest.length) {
        this.markSeen(latest[0].id);
        this.queueNarration(latest[0]);
      }
      this.scrollToTop();
      return;
    }
    this.articles.set(mergeBelow(this.articles(), frozen, latest, keepTail));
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
