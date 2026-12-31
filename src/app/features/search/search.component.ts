import { DatePipe } from '@angular/common';
import { Component, OnDestroy, OnInit, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { Subscription } from 'rxjs';
import { NEWS_CATEGORIES, NewsArticle, NewsCategory } from '../../core/models/news.models';
import { BookmarkService } from '../../core/services/bookmark.service';
import { LanguageService } from '../../core/services/language.service';
import { NewsAiService, SearchAiAnswer } from '../../core/services/news-ai.service';
import { NewsDbService } from '../../core/services/news-db.service';
import { NewsService, TOPIC_EN } from '../../core/services/news.service';

@Component({
  selector: 'app-search',
  imports: [FormsModule, DatePipe],
  templateUrl: './search.component.html',
  styleUrl: './search.component.scss',
})
export class SearchComponent implements OnInit, OnDestroy {
  private request?: Subscription;
  private readonly route = inject(ActivatedRoute);
  private readonly newsService = inject(NewsService);
  private readonly db = inject(NewsDbService);
  readonly lang = inject(LanguageService);
  readonly ai = inject(NewsAiService);
  readonly bookmarks = inject(BookmarkService);

  query = '';
  readonly articles = signal<NewsArticle[]>([]);
  readonly offlineMatches = signal<NewsArticle[]>([]);
  readonly aiAnswer = signal<SearchAiAnswer | null>(null);
  readonly suggestions = signal<string[]>([]);
  readonly searched = signal(false);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly selectedCategory = signal<NewsCategory>('सभी');
  readonly categories = NEWS_CATEGORIES.slice(0, 8);

  constructor() {
    effect(() => {
      const language = this.lang.language();
      this.request?.unsubscribe();
      this.articles.set([]);
      this.offlineMatches.set([]);
      this.aiAnswer.set(null);
      this.searched.set(false);
      this.loading.set(false);
      this.error.set('');
      this.suggestions.set(this.ai.suggestedQueries(language, []));
      void this.db.getAllArticles(language).then((cached) => {
        if (cached.length > 0) {
          this.suggestions.set(this.ai.suggestedQueries(language, cached));
        }
      });
    });
  }

  ngOnInit(): void {
    const initial = this.route.snapshot.queryParamMap.get('q');
    if (initial) {
      this.query = initial;
      this.search();
    }
  }

  ngOnDestroy(): void {
    this.request?.unsubscribe();
  }

  label(category: NewsCategory): string {
    const index = NEWS_CATEGORIES.indexOf(category);
    return this.lang.t(category, TOPIC_EN[index] ?? category);
  }

  useSuggestion(term: string): void {
    this.query = term;
    this.search();
  }

  selectCategory(cat: NewsCategory): void {
    this.selectedCategory.set(cat);
    if (this.query.trim()) this.search();
  }

  onQueryInput(): void {
    const q = this.query.trim();
    if (q.length < 2) {
      this.offlineMatches.set([]);
      return;
    }
    const category = this.selectedCategory() === 'सभी' ? undefined : this.selectedCategory();
    void this.db.searchOffline(q, this.lang.language(), category).then((matches) => {
      this.offlineMatches.set(matches);
    });
  }

  search(): void {
    const query = this.query.trim();
    if (!query) return;
    this.loading.set(true);
    this.searched.set(true);
    this.error.set('');
    this.aiAnswer.set(null);

    const category = this.selectedCategory() === 'सभी' ? undefined : this.selectedCategory();
    void this.db.searchOffline(query, this.lang.language(), category).then((localMatches) => {
      this.offlineMatches.set(localMatches);
      if (localMatches.length > 0 && this.articles().length === 0) {
        void this.ai
          .answerQuestion(query, localMatches, this.lang.language())
          .then((ans) => this.aiAnswer.set(ans));
      }
    });

    this.request?.unsubscribe();
    this.request = this.newsService.search(query).subscribe({
      next: (articles) => {
        const filtered =
          this.selectedCategory() === 'सभी'
            ? articles
            : articles.filter((a) => a.category === this.selectedCategory());
        this.articles.set(filtered);
        this.loading.set(false);
        void this.ai
          .answerQuestion(
            query,
            filtered.length > 0 ? filtered : this.offlineMatches(),
            this.lang.language(),
          )
          .then((ans) => this.aiAnswer.set(ans));
      },
      error: (error: unknown) => {
        this.articles.set([]);
        this.error.set(
          this.offlineMatches().length > 0
            ? this.lang.t(
                'ऑफ़लाइन IndexedDB परिणाम दिख रहे हैं।',
                'Showing instant offline IndexedDB results.',
              )
            : this.newsService.userFacingError(error),
        );
        this.loading.set(false);
      },
    });
  }
}
