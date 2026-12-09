import { TestBed } from '@angular/core/testing';
import { BookmarkService } from './bookmark.service';
import { TopicPreferencesService } from './topic-preferences.service';
import { NewsArticle } from '../models/news.models';

const article: NewsArticle = {
  id: 'article-1',
  headline: 'A saved headline',
  summary: '',
  category: 'खेल',
  location: 'भारत',
  source: 'Example News',
  sourceUrl: 'https://example.com/news',
  publishedAt: '2026-12-08T12:00:00.000Z',
  language: 'hi',
};

describe('saved news and topic preferences', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
  });

  it('persists and removes a bookmarked article', () => {
    const bookmarks = TestBed.inject(BookmarkService);

    bookmarks.toggle(article);
    expect(bookmarks.has(article.id)).toBe(true);
    expect(localStorage.getItem('newsgpt-saved-articles-v1')).toContain(article.id);

    bookmarks.toggle(article);
    expect(bookmarks.has(article.id)).toBe(false);
  });

  it('stores topic preferences by stable topic key', () => {
    const preferences = TestBed.inject(TopicPreferencesService);

    preferences.toggle('खेल');

    expect(preferences.isPreferred('खेल')).toBe(true);
    expect(localStorage.getItem('newsgpt-topic-preferences-v1')).toContain('sports');
  });
});
