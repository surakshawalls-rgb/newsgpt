import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Observable, map, timeout } from 'rxjs';
import { NewsArticle, NewsCategory, NEWS_CATEGORIES } from '../models/news.models';
import { appConfig } from '../config/app.config';
import { LanguageService } from './language.service';
export const TOPIC_KEYS=['all','local-news','uttar-pradesh','national','politics','education','jobs','business','agriculture','health','sports'];
export const TOPIC_EN=['All','Local news','Uttar Pradesh','National','Politics','Education','Jobs','Business','Agriculture','Health','Sports'];
interface Row {id:string;headline:string;summary:string|null;language:'hi'|'en';original_source_url:string;image_url:string|null;published_at:string;original_published_at:string|null;feed_topic:string;feed_source:string|null;is_breaking:boolean;}
@Injectable({providedIn:'root'})
export class NewsService {
 private http=inject(HttpClient); private lang=inject(LanguageService);
 private headers=new HttpHeaders({apikey:appConfig.supabasePublishableKey});
 private read(category:NewsCategory, query?:string):Observable<NewsArticle[]> {
  const topic=TOPIC_KEYS[NEWS_CATEGORIES.indexOf(category)];
  let params=new HttpParams().set('select','id,headline,summary,language,original_source_url,image_url,published_at,original_published_at,feed_topic,feed_source,is_breaking').set('publication_status','eq.published').set('language','eq.'+this.lang.language()).set('order','published_at.desc,id.desc').set('limit','80');
  if(topic!=='all')params=params.set('feed_topic','eq.'+topic);
  if(query)params=params.set('headline','ilike.*'+query.replace(/[*,()%_\\]/g,' ').trim()+'*');
  return this.http.get<Row[]>(appConfig.supabaseUrl+'/rest/v1/news_articles',{headers:this.headers,params}).pipe(timeout(12000),map(rows=>rows.filter(r=>/^https?:\/\//i.test(r.original_source_url)).map(r=>({id:r.id,headline:r.headline,summary:r.summary||'',category:NEWS_CATEGORIES[TOPIC_KEYS.indexOf(r.feed_topic)]||'सभी',location:'',source:r.feed_source||new URL(r.original_source_url).hostname,sourceUrl:r.original_source_url,imageUrl:r.image_url&&/^https?:\/\//i.test(r.image_url)?r.image_url:undefined,publishedAt:r.original_published_at||r.published_at,language:r.language,breaking:r.is_breaking}))));
 }
 getByCategory(category:NewsCategory){return this.read(category);}
 search(query='भदोही'){return this.read('सभी',query);}
 cacheKey(category:NewsCategory){return 'newsgpt-feed-v2:'+this.lang.language()+':'+category;}
 cached(category:NewsCategory):NewsArticle[]{try{return JSON.parse(localStorage.getItem(this.cacheKey(category))||'[]');}catch{return [];}}
 save(category:NewsCategory,articles:NewsArticle[]){try{localStorage.setItem(this.cacheKey(category),JSON.stringify(articles));}catch{}}
}
