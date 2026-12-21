import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting,HttpTestingController } from '@angular/common/http/testing';
import { NewsArticle } from '../models/news.models';
import { NewsPage, NewsService } from './news.service';
import { LanguageService } from './language.service';
describe('NewsService database feed',()=>{it('filters published local Hindi news',()=>{TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting()]});const service=TestBed.inject(NewsService);const http=TestBed.inject(HttpTestingController);service.getByCategory('स्थानीय समाचार').subscribe(rows=>expect(rows).toEqual([]));const req=http.expectOne(r=>r.url.endsWith('/rest/v1/news_articles'));expect(req.request.params.get('feed_topic')).toBe('eq.local-news');expect(req.request.params.get('language')).toBe('eq.hi');req.flush([]);http.verify();});});
describe('NewsService paged feed', () => {
  it('requests the next database range and reports a full page as pageable', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const service = TestBed.inject(NewsService);
    const http = TestBed.inject(HttpTestingController);
    let page: NewsPage | undefined;

    service.getByCategoryPage('व्यापार', 100).subscribe((result) => (page = result));
    const request = http.expectOne((req) => req.url.endsWith('/rest/v1/news_articles'));
    expect(request.request.params.get('limit')).toBe('100');
    expect(request.request.params.get('offset')).toBe('100');
    request.flush(
      Array.from({ length: 100 }, (_, index) => ({
        id: `row-${index}`,
        headline: `Headline ${index}`,
        summary: null,
        language: 'hi',
        original_source_url: `https://example.com/${index}`,
        image_url: null,
        published_at: '2026-12-09T00:00:00.000Z',
        original_published_at: null,
        feed_topic: 'business',
        feed_source: 'Example News',
        is_breaking: false,
      })),
    );

    expect(page?.articles).toHaveLength(100);
    expect(page?.hasMore).toBe(true);
    expect(page?.nextOffset).toBe(200);
    http.verify();
  });

  it('passes the page offset through when falling back to the provider', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const service = TestBed.inject(NewsService);
    const http = TestBed.inject(HttpTestingController);
    let page: NewsPage | undefined;

    service
      .getByCategoryPage('स्थानीय समाचार', 100)
      .subscribe((result) => (page = result));
    http.expectOne((req) => req.url.endsWith('/rest/v1/news_articles')).flush(
      { code: 'PGRST205' },
      { status: 404, statusText: 'Not Found' },
    );
    const providerRequest = http.expectOne((req) => req.url === '/api/news');
    expect(providerRequest.request.params.get('offset')).toBe('100');
    providerRequest.flush({
      articles: [
        {
          title: 'Bhadohi update',
          url: 'https://example.com/story',
          domain: 'Example News',
          seendate: '20261208T120000Z',
        },
      ],
      hasMore: true,
      nextOffset: 200,
    });

    expect(page?.articles).toHaveLength(1);
    expect(page?.hasMore).toBe(true);
    expect(page?.nextOffset).toBe(200);
    http.verify();
  });
});
describe('NewsService location-based local feed', () => {
  it('uses the selected district for local searches and keeps its cache district-specific', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const service = TestBed.inject(NewsService);
    const http = TestBed.inject(HttpTestingController);
    let page: NewsPage | undefined;
    const area = { district: 'Chennai District', state: 'Tamil Nadu' };

    service
      .getByCategoryPage('स्थानीय समाचार', 0, area)
      .subscribe((result) => (page = result));
    http
      .expectOne((req) => req.url.endsWith('/rest/v1/news_articles'))
      .flush([]);
    const request = http.expectOne((req) => req.url === '/api/news');
    expect(request.request.params.get('query')).toBe('Chennai Tamil Nadu');
    expect(request.request.params.get('offset')).toBe('0');
    request.flush({
      articles: [
        {
          title: 'Chennai update',
          url: 'https://example.com/chennai',
          seendate: '20261209T120000Z',
        },
      ],
      hasMore: false,
      nextOffset: 1,
    });

    expect(page?.articles[0].location).toBe('Chennai District');
    expect(service.cacheKey('स्थानीय समाचार', area)).not.toBe(
      service.cacheKey('स्थानीय समाचार', { district: 'Bhadohi', state: 'Uttar Pradesh' }),
    );
    http.verify();
  });
});
describe('NewsService topic mapping',()=>{it('queries newly supported topics using their stable ids',()=>{TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting()]});const service=TestBed.inject(NewsService);const http=TestBed.inject(HttpTestingController);service.getByCategory('प्रौद्योगिकी').subscribe();const req=http.expectOne(r=>r.url.endsWith('/rest/v1/news_articles'));expect(req.request.params.get('feed_topic')).toBe('eq.technology');req.flush([]);http.verify();});});
describe('NewsService language and errors',()=>{it('queries the currently selected English feed',()=>{TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting()]});const service=TestBed.inject(NewsService);const language=TestBed.inject(LanguageService);const http=TestBed.inject(HttpTestingController);language.choose('en');service.getByCategory('स्थानीय समाचार').subscribe();const req=http.expectOne(r=>r.url.endsWith('/rest/v1/news_articles'));expect(req.request.params.get('language')).toBe('eq.en');req.flush([]);http.verify();});it('explains that the feed migration is missing in the selected language',()=>{TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting()]});const service=TestBed.inject(NewsService);const language=TestBed.inject(LanguageService);language.choose('en');const error=new HttpErrorResponse({status:404,error:{code:'PGRST205'}});expect(service.userFacingError(error)).toContain('Apply the Supabase migrations');});});
describe('NewsService missing-database fallback',()=>{it('loads provider articles when the news table is missing',()=>{TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting()]});const service=TestBed.inject(NewsService);const http=TestBed.inject(HttpTestingController);let articles: NewsArticle[]=[];service.getByCategory('स्थानीय समाचार').subscribe(rows=>articles=rows);const databaseRequest=http.expectOne(r=>r.url.endsWith('/rest/v1/news_articles'));databaseRequest.flush({code:'PGRST205'}, {status:404,statusText:'Not Found'});const providerRequest=http.expectOne(r=>r.url==='/api/news'&&r.params.get('query')?.includes('भदोही')===true&&r.params.get('language')==='hi');providerRequest.flush({articles:[{title:'Bhadohi update',url:'https://example.com/story',domain:'Example News',seendate:'20261208T120000Z'}]});expect(articles).toHaveLength(1);expect(articles[0].headline).toBe('Bhadohi update');expect(articles[0].category).toBe('स्थानीय समाचार');http.verify();});});
describe('NewsService localized category fallback',()=>{it('requests English business articles when the selected language is English',()=>{TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting()]});const service=TestBed.inject(NewsService);const language=TestBed.inject(LanguageService);const http=TestBed.inject(HttpTestingController);language.choose('en');service.getByCategory('व्यापार').subscribe();const databaseRequest=http.expectOne(r=>r.url.endsWith('/rest/v1/news_articles'));databaseRequest.flush({code:'PGRST205'}, {status:404,statusText:'Not Found'});const providerRequest=http.expectOne(r=>r.url==='/api/news');expect(providerRequest.request.params.get('language')).toBe('en');expect(providerRequest.request.params.get('query')).toBe('India business OR trade');providerRequest.flush({articles:[]});http.verify();});});
describe('NewsService schema failure caching',()=>{it('uses the provider for other categories after detecting the missing table',()=>{TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting()]});const service=TestBed.inject(NewsService);const http=TestBed.inject(HttpTestingController);service.getByCategory('स्थानीय समाचार').subscribe();http.expectOne(r=>r.url.endsWith('/rest/v1/news_articles')).flush({code:'PGRST205'}, {status:404,statusText:'Not Found'});http.expectOne(r=>r.url==='/api/news').flush({articles:[]});service.getByCategory('व्यापार').subscribe();http.expectNone(r=>r.url.endsWith('/rest/v1/news_articles'));http.expectOne(r=>r.url==='/api/news'&&r.params.get('query')?.includes('व्यापार')===true).flush({articles:[]});http.verify();});});
describe('NewsService browser feed cache',()=>{it('restores cached articles immediately with their saved timestamp',()=>{TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting()]});const service=TestBed.inject(NewsService);const article:NewsArticle={id:'cached-1',headline:'Cached headline',summary:'',category:'व्यापार',location:'',source:'Example',sourceUrl:'https://example.com/news',publishedAt:'2026-12-08T12:00:00.000Z',language:'hi'};service.save('व्यापार',[article]);expect(service.cached('व्यापार')).toEqual([article]);expect(service.cachedAt('व्यापार')).toBeInstanceOf(Date);});});

describe('NewsService reporter stories', () => {
  const reporterRow = {
    id: 'story-1',
    headline: 'Reporter story',
    summary: 'Written by a reporter',
    language: 'hi',
    original_source_url: null,
    image_url: null,
    published_at: '2026-12-20T17:00:00.000Z',
    original_published_at: '2026-12-20T17:00:00.000Z',
    feed_topic: 'local-news',
    feed_source: null,
    is_breaking: false,
    origin: 'reporter',
    author: 'Test Reporter',
    area: 'भदोही',
  };

  it('keeps approved reporter stories that have no outside source link', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const service = TestBed.inject(NewsService);
    const http = TestBed.inject(HttpTestingController);
    let page: NewsPage | undefined;

    service.getByCategoryPage('स्थानीय समाचार').subscribe((result) => (page = result));
    http.expectOne((req) => req.url.endsWith('/rest/v1/news_articles')).flush([
      reporterRow,
      { ...reporterRow, id: 'imported-1', origin: 'imported', author: null },
    ]);

    expect(page?.articles.map((article) => article.id)).toEqual(['story-1']);
    expect(page?.articles[0].source).toBe('Test Reporter');
    expect(page?.articles[0].sourceUrl).toMatch(/^https?:\/\//);
    http.verify();
  });

  it('adds approved reporter stories to the local feed when an area is detected', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const service = TestBed.inject(NewsService);
    const http = TestBed.inject(HttpTestingController);
    let page: NewsPage | undefined;

    service
      .getByCategoryPage('स्थानीय समाचार', 0, { district: 'Bhadohi', state: 'Uttar Pradesh' })
      .subscribe((result) => (page = result));
    const own = http.expectOne((req) => req.url.endsWith('/rest/v1/news_articles'));
    expect(own.request.params.get('origin')).toBe('in.(reporter,admin)');
    expect(own.request.params.get('feed_topic')).toBe('eq.local-news');
    own.flush([reporterRow]);
    http.expectOne((req) => req.url === '/api/news').flush({
      articles: [
        { title: 'Provider story', url: 'https://example.com/p', seendate: '20261220T120000Z' },
      ],
      hasMore: true,
      nextOffset: 1,
    });

    expect(page?.articles.map((article) => article.headline)).toEqual([
      'Reporter story',
      'Provider story',
    ]);
    expect(page?.hasMore).toBe(true);
    expect(page?.nextOffset).toBe(1);
    http.verify();
  });

  it('still shows provider news if the reporter-story lookup fails', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const service = TestBed.inject(NewsService);
    const http = TestBed.inject(HttpTestingController);
    let page: NewsPage | undefined;

    service
      .getByCategoryPage('स्थानीय समाचार', 0, { district: 'Bhadohi', state: 'Uttar Pradesh' })
      .subscribe((result) => (page = result));
    http
      .expectOne((req) => req.url.endsWith('/rest/v1/news_articles'))
      .flush({}, { status: 500, statusText: 'Server Error' });
    http.expectOne((req) => req.url === '/api/news').flush({
      articles: [
        { title: 'Provider story', url: 'https://example.com/p', seendate: '20261220T120000Z' },
      ],
    });

    expect(page?.articles).toHaveLength(1);
    http.verify();
  });

  it('shows reporter stories even when the outside provider is down', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const service = TestBed.inject(NewsService);
    const http = TestBed.inject(HttpTestingController);
    let page: NewsPage | undefined;

    service
      .getByCategoryPage('स्थानीय समाचार', 0, { district: 'Bhadohi', state: 'Uttar Pradesh' })
      .subscribe((result) => (page = result));
    http.expectOne((req) => req.url.endsWith('/rest/v1/news_articles')).flush([reporterRow]);
    http
      .expectOne((req) => req.url === '/api/news')
      .flush({}, { status: 502, statusText: 'Bad Gateway' });

    expect(page?.articles.map((article) => article.id)).toEqual(['story-1']);
    http.verify();
  });
});