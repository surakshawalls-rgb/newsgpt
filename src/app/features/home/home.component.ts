import { Component, OnDestroy, signal, inject, computed, effect, untracked, HostListener } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Subscription } from 'rxjs';
import { NewsService, TOPIC_EN } from '../../core/services/news.service';
import { LanguageService } from '../../core/services/language.service';
import { NewsArticle, NEWS_CATEGORIES, NewsCategory } from '../../core/models/news.models';
@Component({selector:'app-home',imports:[DatePipe],templateUrl:'./home.component.html',styleUrl:'./home.component.scss'})
export class HomeComponent implements OnDestroy {
 private service=inject(NewsService); readonly lang=inject(LanguageService); private request?:Subscription; private interval?:ReturnType<typeof setInterval>; private start?:{x:number;y:number};
 readonly articles=signal<NewsArticle[]>([]); readonly loading=signal(true); readonly error=signal(''); readonly activeCategory=signal<NewsCategory>('सभी'); readonly categories=NEWS_CATEGORIES; readonly index=signal(0); readonly topics=signal(false); readonly broken=signal<string[]>([]); readonly article=computed(()=>this.articles()[this.index()]);
 constructor(){effect(()=>{if(!this.lang.selected())return;this.lang.language();this.activeCategory();untracked(()=>this.reload(true));}); if(typeof window!=='undefined')this.interval=setInterval(()=>this.reload(false),60000);}
 label(c:string){return this.lang.t(c,TOPIC_EN[NEWS_CATEGORIES.indexOf(c as NewsCategory)]||c);}
 ngOnDestroy(){this.request?.unsubscribe();clearInterval(this.interval);}
 reload(reset=false){this.request?.unsubscribe();const category=this.activeCategory();if(reset){this.index.set(0);this.articles.set(this.service.cached(category));}this.loading.set(true);this.error.set('');this.request=this.service.getByCategory(category).subscribe({next:rows=>{const id=this.article()?.id;this.articles.set(rows);this.index.set(Math.max(0,rows.findIndex(r=>r.id===id)));this.service.save(category,rows);this.loading.set(false);},error:()=>{this.loading.set(false);this.error.set(this.lang.t('अपडेट उपलब्ध नहीं। फिर प्रयास करें।','Update unavailable. Please retry.'));}});}
 selectCategory(c:NewsCategory){this.topics.set(false);this.activeCategory.set(c);}
 move(n:number){this.index.update(i=>Math.max(0,Math.min(this.articles().length-1,i+n)));}
 openSource(a:NewsArticle){if(/^https?:\/\//i.test(a.sourceUrl))window.open(a.sourceUrl,'_blank','noopener,noreferrer');}
 share(a:NewsArticle){if(navigator.share)void navigator.share({title:a.headline,url:a.sourceUrl}).catch(()=>{});else void navigator.clipboard?.writeText(a.sourceUrl).catch(()=>{});}
 down(e:PointerEvent){if((e.target as HTMLElement).closest('button,a'))return;this.start={x:e.clientX,y:e.clientY};(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);}
 up(e:PointerEvent){const s=this.start;this.start=undefined;if(!s)return;const x=e.clientX-s.x,y=e.clientY-s.y;if(Math.max(Math.abs(x),Math.abs(y))<55)return;if(Math.abs(y)>Math.abs(x)*1.2)this.move(y<0?1:-1);else if(Math.abs(x)>Math.abs(y)*1.2){if(x>0)this.topics.set(true);else {const a=this.article();if(a)this.openSource(a);}}}
 imageFailed(id:string){this.broken.update(ids=>[...ids,id]);}
 cancel(){this.start=undefined;}
 @HostListener('window:keydown',['$event']) key(e:KeyboardEvent){if((e.target as HTMLElement)?.closest('input,textarea,button,a')||this.topics())return;if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();this.move(e.key==='ArrowDown'?1:-1);}if(e.key==='ArrowRight')this.topics.set(true);if(e.key==='ArrowLeft'){const a=this.article();if(a)this.openSource(a);}}
}
