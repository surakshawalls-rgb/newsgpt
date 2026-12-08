import { Subscription } from 'rxjs';
import { LanguageService } from '../../core/services/language.service';
import { Component, signal, inject, effect, OnDestroy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { NewsService } from '../../core/services/news.service';
import { NewsArticle } from '../../core/models/news.models';

@Component({
  selector: 'app-search',
  imports: [FormsModule, DatePipe],
  templateUrl: './search.component.html',
  styleUrl: './search.component.scss',
})
export class SearchComponent implements OnDestroy {
  private request?: Subscription;
  constructor(){effect(()=>{this.lang.language();this.request?.unsubscribe();this.articles.set([]);this.searched.set(false);this.loading.set(false);this.error.set('');});}
  ngOnDestroy(){this.request?.unsubscribe();}
  readonly lang = inject(LanguageService);
  private readonly newsService = inject(NewsService);
  query = '';
  readonly articles = signal<NewsArticle[]>([]);
  readonly searched = signal(false);
  readonly loading = signal(false);
  readonly error = signal('');

  search(): void {
    const query = this.query.trim();
    if (!query) return;
    this.loading.set(true);
    this.searched.set(true);
    this.error.set('');
    this.request?.unsubscribe();
    this.request = this.newsService.search(query).subscribe({
      next: (articles) => { this.articles.set(articles); this.loading.set(false); },
      error: (error: HttpErrorResponse) => {
        this.articles.set([]);
        this.error.set(
          error.status === 429
            ? 'समाचार सेवा पर अभी अधिक अनुरोध हैं। कुछ मिनट बाद फिर प्रयास करें।'
            : this.lang.t('खबरें लोड नहीं हो सकीं। कृपया दोबारा प्रयास करें।','Unable to load news. Please retry.'),
        );
        this.loading.set(false);
      },
    });
  }
}
