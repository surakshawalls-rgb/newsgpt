import { Injectable, signal, afterNextRender } from '@angular/core';
export type Language = 'hi' | 'en';
@Injectable({providedIn:'root'})
export class LanguageService {
 readonly language = signal<Language>('hi');
 readonly ready = signal(false);
 readonly selected = signal(false);
 constructor(){ afterNextRender(()=>{try {const v=localStorage.getItem('newsgpt-language'); if(v==='hi'||v==='en'){this.language.set(v);this.selected.set(true);document.documentElement.lang=v;}}catch{} this.ready.set(true);}); }
 choose(v:Language){this.language.set(v);this.selected.set(true);document.documentElement.lang=v;try{localStorage.setItem('newsgpt-language',v);}catch{}}
 t(hi:string,en:string){return this.language()==='hi'?hi:en;}
}
