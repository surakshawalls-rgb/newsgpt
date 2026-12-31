import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { LanguageService } from '../../core/services/language.service';
import { NewsDbService, ReadingHistoryRecord } from '../../core/services/news-db.service';

@Component({
  selector: 'app-history',
  imports: [DatePipe, FormsModule, RouterLink],
  template: `
    <main class="history-page">
      <header class="head">
        <div>
          <p class="eyebrow">{{ lang.t('आपकी पठन गतिविधि', 'ON-DEVICE READING LOG') }}</p>
          <h1>{{ lang.t('पढ़ी गई खबरें', 'Reading History') }}</h1>
          <p class="sub">{{ lang.t('यह सूची केवल आपके डिवाइस पर रहती है और कभी लॉगिन नहीं मांगती।', 'Stored locally on your device only. Bookmarks stay separate.') }}</p>
        </div>
        <div class="head-actions">
          <a class="ui-button ui-button-secondary" routerLink="/saved">{{ lang.t('सहेजी खबरें', 'Saved') }}</a>
          @if (records().length > 0) {
            <button type="button" class="clear-btn" (click)="clear()">
              {{ cleared() ? lang.t('✓ साफ़ हुआ', '✓ Cleared') : lang.t('इतिहास साफ़ करें', 'Clear history') }}
            </button>
          }
        </div>
      </header>

      <div class="toolbar">
        <input
          type="search"
          class="ui-input"
          [ngModel]="query()"
          (ngModelChange)="query.set($event)"
          [placeholder]="lang.t('इतिहास में खोजें…', 'Search history…')"
        />
        <div class="chips" role="group" [attr.aria-label]="lang.t('भाषा फ़िल्टर', 'Language filter')">
          <button type="button" [class.active]="langFilter() === 'current'" (click)="langFilter.set('current')">
            {{ lang.language() === 'hi' ? 'हिन्दी' : 'English' }}
          </button>
          <button type="button" [class.active]="langFilter() === 'all'" (click)="langFilter.set('all')">
            {{ lang.t('सभी', 'All') }}
          </button>
        </div>
      </div>

      @if (filtered().length === 0) {
        <section class="empty">
          <h2>{{ lang.t('कोई पठन इतिहास नहीं', 'No reading history yet') }}</h2>
          <p>{{ lang.t('जो खबरें आप खोलकर पढ़ेंगे, वे यहाँ आसानी से दोबारा मिलेंगी।', 'Stories you open to read will appear here for quick access.') }}</p>
          <a class="ui-button ui-button-primary" routerLink="/">{{ lang.t('खबरें पढ़ें', 'Browse news') }}</a>
        </section>
      } @else {
        <section class="list">
          @for (item of filtered(); track item.id) {
            <article class="row">
              <div class="meta">
                <span class="cat">{{ item.article.geoLabel || item.article.source }}</span>
                <time [attr.datetime]="item.readAt">{{ item.readAt | date:'dd MMM, h:mm a':'+0530':(lang.language()==='hi'?'hi-IN':'en-IN') }}</time>
              </div>
              <a class="title" [routerLink]="['/news', item.id]">{{ item.article.headline }}</a>
              <div class="links">
                <a [routerLink]="['/news', item.id]">{{ lang.t('विवरण खोलें', 'Open story') }}</a>
                <a [href]="item.article.sourceUrl" target="_blank" rel="noopener noreferrer">{{ lang.t('मूल स्रोत ↗', 'Original ↗') }}</a>
              </div>
            </article>
          }
        </section>
      }
    </main>
  `,
  styles: [
    `
      .history-page{max-width:780px;margin:0 auto;padding:24px 14px 96px;display:grid;gap:14px}
      .head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}
      .eyebrow{margin:0 0 4px;font-size:11px;font-weight:800;letter-spacing:.12em;color:var(--color-primary)}
      h1{margin:0;font-size:clamp(24px,4vw,32px);font-weight:800;color:var(--color-ink)}
      .sub{margin:4px 0 0;font-size:13px;color:var(--color-muted)}
      .head-actions{display:flex;gap:8px;align-items:center}
      .clear-btn{min-height:40px;padding:0 12px;border:1px solid var(--color-border);border-radius:10px;background:var(--color-surface);color:var(--color-primary);font-weight:700;font-size:13px}
      .toolbar{display:flex;gap:10px;flex-wrap:wrap}
      .toolbar .ui-input{flex:1;min-width:190px}
      .chips{display:flex;gap:6px}
      .chips button{min-height:40px;padding:0 12px;border:1px solid var(--color-border);border-radius:999px;background:var(--color-surface);color:var(--color-muted);font-weight:700;font-size:12.5px}
      .chips button.active{background:var(--color-ink);color:var(--color-surface);border-color:var(--color-ink)}
      .list{display:grid;gap:10px}
      .row{padding:14px;border:1px solid var(--color-border);border-radius:14px;background:var(--color-surface);display:grid;gap:6px}
      .meta{display:flex;justify-content:space-between;gap:8px;font-size:12px;color:var(--color-muted)}
      .cat{color:var(--color-primary);font-weight:700}
      .title{font-size:15.5px;font-weight:700;line-height:1.45;color:var(--color-ink);text-decoration:none}
      .links{display:flex;gap:14px;font-size:12.5px;font-weight:700}
      .links a{color:var(--color-ai,#1d4ed8);text-decoration:none}
      .empty{text-align:center;padding:42px 20px;border:1px solid var(--color-border);border-radius:16px;background:var(--color-surface);display:grid;justify-items:center;gap:8px}
      .empty h2,.empty p{margin:0}
      .empty p{color:var(--color-muted);font-size:13.5px}
    `,
  ],
})
export class HistoryComponent implements OnInit {
  readonly lang = inject(LanguageService);
  private readonly db = inject(NewsDbService);

  readonly records = signal<ReadingHistoryRecord[]>([]);
  readonly query = signal('');
  readonly langFilter = signal<'current' | 'all'>('current');
  readonly cleared = signal(false);

  readonly filtered = computed(() => {
    const q = this.query().trim().toLowerCase();
    const filterLang = this.langFilter() === 'current' ? this.lang.language() : null;
    return this.records().filter((r) => {
      if (filterLang && r.article.language !== filterLang) return false;
      if (!q) return true;
      return `${r.article.headline} ${r.article.source} ${r.article.location}`.toLowerCase().includes(q);
    });
  });

  async ngOnInit(): Promise<void> {
    this.records.set(await this.db.getHistory(120));
  }

  async clear(): Promise<void> {
    await this.db.clearHistory();
    this.records.set([]);
    this.cleared.set(true);
    setTimeout(() => this.cleared.set(false), 2500);
  }
}
