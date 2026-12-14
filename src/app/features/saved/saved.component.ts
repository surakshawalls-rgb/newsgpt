import { Component, computed, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { BookmarkService } from '../../core/services/bookmark.service';
import { LanguageService } from '../../core/services/language.service';
import { AlertSettingsComponent } from './alert-settings.component';

@Component({
  selector: 'app-saved',
  imports: [DatePipe, RouterLink, AlertSettingsComponent],
  templateUrl: './saved.component.html',
  styleUrl: './saved.component.scss',
})
export class SavedComponent {
  readonly language = inject(LanguageService);
  readonly bookmarks = inject(BookmarkService);
  readonly articles = computed(() =>
    this.bookmarks.articles().filter((article) => article.language === this.language.language()),
  );

  openSource(url: string): void {
    if (/^https?:\/\//i.test(url)) window.open(url, '_blank', 'noopener,noreferrer');
  }
}