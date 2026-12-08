import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting,HttpTestingController } from '@angular/common/http/testing';
import { NewsService } from './news.service';
describe('NewsService database feed',()=>{it('filters published local Hindi news',()=>{TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting()]});const service=TestBed.inject(NewsService);const http=TestBed.inject(HttpTestingController);service.getByCategory('स्थानीय समाचार').subscribe(rows=>expect(rows).toEqual([]));const req=http.expectOne(r=>r.url.endsWith('/rest/v1/news_articles'));expect(req.request.params.get('feed_topic')).toBe('eq.local-news');expect(req.request.params.get('language')).toBe('eq.hi');req.flush([]);http.verify();});});
