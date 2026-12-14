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
  template: `
    <main #feed class="feed" (scroll)="onScroll()">
      @if (loading()) {
        <p class="status" role="status">{{ lang.t('ताज़ा खबरें ला रहे हैं…', 'Getting the latest news…') }}</p>
      }
      @if (!loading() && newCount() !== null) {
        <p class="status" role="status">
          {{ newCount() ? newCount() + lang.t(' नई खबरें', ' new stories') : lang.t('अभी कोई नई खबर नहीं', 'No new stories yet') }}
        </p>
      }
      @for (article of articles(); track article.id) {
        <article class="reel">
          @if (article.imageUrl) {
            <img [src]="article.imageUrl" alt="" loading="lazy" (error)="$any($event.target).hidden = true" />
          }
          <div class="copy">
            <span class="category">{{ label(article.category) }}</span>
            <h2>{{ article.headline }}</h2>
            @if (article.summary) {
              <p>{{ article.summary }}</p>
            }
            <small>
              {{ article.source }} ·
              <time [attr.datetime]="article.publishedAt">
                {{ article.publishedAt | date: 'dd MMM, h:mm a' : '+0530' : (lang.language() === 'hi' ? 'hi-IN' : 'en-IN') }}
              </time>
            </small>
            <div class="actions">
              <a [href]="article.sourceUrl" target="_blank" rel="noopener noreferrer">{{ lang.t('पूरी खबर', 'Read story') }}</a>
              <button type="button" [attr.aria-pressed]="bookmarks.has(article.id)" (click)="bookmarks.toggle(article)">
                {{ bookmarks.has(article.id) ? lang.t('★ सहेजा', '★ Saved') : lang.t('☆ सहेजें', '☆ Save') }}
              </button>
              <button type="button" (click)="share(article)">{{ lang.t('साझा करें', 'Share') }}</button>
            </div>
          </div>
        </article>
      } @empty {
        @if (!loading()) {
          <div class="status">
            <p>{{ lang.t('अभी खबरें नहीं मिल सकीं।', 'Could not get any news right now.') }}</p>
            <button type="button" (click)="refresh()">{{ lang.t('फिर प्रयास करें', 'Try again') }}</button>
          </div>
        }
      }
    </main>
  `,
  styles: `
    :host { display: block; }
    .feed {
      height: calc(100dvh - 68px); max-width: 520px; margin: 0 auto; overflow-y: auto;
      scroll-snap-type: y mandatory; overscroll-behavior: contain; position: relative;
    }
    @media (max-width: 700px) { .feed { height: calc(100dvh - 128px - env(safe-area-inset-bottom)); } }
    .reel {
      display: flex; flex-direction: column; justify-content: flex-end; height: 100%; overflow: hidden;
      scroll-snap-align: start; scroll-snap-stop: always; background: #102a23; color: #fff;
    }
    img { flex: 1; min-height: 0; width: 100%; object-fit: cover; }
    img[hidden] { display: none; }
    .copy { display: flex; flex-direction: column; gap: 12px; padding: 24px 20px; }
    .category {
      align-self: flex-start; padding: 4px 12px; border-radius: 999px; background: #20c997;
      color: #091e34; font-size: 13px; font-weight: 700;
    }
    h2 { margin: 0; font-size: clamp(22px, 6vw, 28px); line-height: 1.45; }
    p { margin: 0; line-height: 1.6; }
    small { color: #cbd5df; }
    .actions { display: flex; flex-wrap: wrap; gap: 10px; }
    a, button {
      padding: 10px 16px; border: 1px solid #5d7d73; border-radius: 999px; background: transparent;
      color: inherit; font: inherit; font-size: 14px; text-decoration: none; cursor: pointer;
    }
    .status { padding: 16px; text-align: center; color: #52635c; }
    .status[role='status'] {
      position: sticky; top: 0; height: 0; padding: 0; z-index: 1; color: #20c997; font-weight: 700;
    }
  `,
})
export class ReelsComponent {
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
      this.request?.unsubscribe();
      this.push.opened.set(null);
    });
  }

  refresh(): void {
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
    if (cached.length) this.markSeen(cached[0].id);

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
    if (article) this.markSeen(article.id);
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
    if (current === 0) {
      this.articles.set(latest);
      if (latest.length) this.markSeen(latest[0].id);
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

  share(article: NewsArticle): void {
    if (navigator.share) {
      void navigator.share({ title: article.headline, url: article.sourceUrl }).catch(() => {});
    } else {
      void navigator.clipboard?.writeText(article.sourceUrl).catch(() => {});
    }
  }
}