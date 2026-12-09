import { Subscription } from 'rxjs';
import { LanguageService } from '../../core/services/language.service';
import { Component, signal, inject, effect, OnDestroy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';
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
      error: (error: unknown) => {
        this.articles.set([]);
        this.error.set(this.newsService.userFacingError(error));
        this.loading.set(false);
      },
    });
  }
}
