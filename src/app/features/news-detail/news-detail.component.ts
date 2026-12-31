import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { NewsArticle } from '../../core/models/news.models';
import { BookmarkService } from '../../core/services/bookmark.service';
import { CivicService, CorrectionIssueType } from '../../core/services/civic.service';
import { LanguageService } from '../../core/services/language.service';
import { NewsAiService } from '../../core/services/news-ai.service';
import { NewsDbService } from '../../core/services/news-db.service';
import { NewsReaderService } from '../../core/services/news-reader.service';

@Component({
  selector: 'app-news-detail',
  imports: [RouterLink, DatePipe, FormsModule],
  template: `
    <main class="detail-page">
      <a class="back" routerLink="/">← {{ lang.t('खबरों पर वापस', 'Back to feed') }}</a>

      @if (loading()) {
        <p class="muted">{{ lang.t('लोड हो रहा है…', 'Loading…') }}</p>
      } @else if (article(); as a) {
        <article class="card animate-fade-up">
          @if (a.imageUrl) {
            <img [src]="a.imageUrl" [alt]="a.headline" />
          }
          <div class="meta">
            <span class="cat">{{ a.geoLabel || a.category }}</span>
            <time [attr.datetime]="a.publishedAt">{{ a.publishedAt | date: 'dd MMM yyyy, h:mm a':'+0530':(lang.language() === 'hi' ? 'hi-IN' : 'en-IN') }}</time>
          </div>
          <h1>{{ a.headline }}</h1>
          <p class="source-line">
            {{ a.authorName || a.source }}
            @if (a.authorDesignation) { · {{ a.authorDesignation }} }
          </p>

          @if (a.summary) {
            <p class="body">{{ a.summary }}</p>
          } @else {
            <p class="headline-only">
              {{ lang.t('केवल शीर्षक उपलब्ध — पूरा विवरण मूल स्रोत पर पढ़ें।', 'Headline only — read the full article on the original publisher.') }}
            </p>
          }

          @if (facts(); as f) {
            <section class="fact-box" aria-label="5W1H Summary">
              <h2>{{ lang.t('मुख्य तथ्य (5W1H)', 'Key Facts (5W1H)') }}</h2>
              <dl>
                <div><dt>{{ lang.t('स्रोत / कौन', 'Who / Source') }}</dt><dd>{{ f.who }}</dd></div>
                <div><dt>{{ lang.t('कहाँ', 'Where') }}</dt><dd>{{ f.where }}</dd></div>
                <div><dt>{{ lang.t('कब', 'When') }}</dt><dd>{{ f.when }}</dd></div>
                <div><dt>{{ lang.t('क्यों', 'Why') }}</dt><dd>{{ f.why }}</dd></div>
                <div><dt>{{ lang.t('कैसे', 'How') }}</dt><dd>{{ f.how }}</dd></div>
              </dl>
            </section>
          }

          <div class="actions">
            <button type="button" class="ui-button ui-button-secondary" (click)="listen(a)">
              {{ reader.activeArticleId() === a.id ? '■ ' + lang.t('रोकें', 'Stop') : '▶ ' + lang.t('सुनें', 'Listen') }}
            </button>
            <button type="button" class="ui-button ui-button-secondary" (click)="bookmarks.toggle(a)">
              {{ bookmarks.has(a.id) ? '★ ' + lang.t('सहेजा', 'Saved') : '☆ ' + lang.t('सहेजें', 'Save') }}
            </button>
            <a class="ui-button ui-button-primary" [href]="a.sourceUrl" target="_blank" rel="noopener noreferrer">
              {{ lang.t('मूल स्रोत पढ़ें ↗', 'Read original ↗') }}
            </a>
            <button type="button" class="ui-button ui-button-secondary" (click)="reportOpen.set(!reportOpen())">
              {{ lang.t('सुधार / त्रुटि रिपोर्ट', 'Report issue') }}
            </button>
          </div>

          @if (reportOpen()) {
            <form class="report-box" (ngSubmit)="submitReport(a)">
              <select class="ui-input" name="issueType" [(ngModel)]="reportType">
                <option value="wrong_location">{{ lang.t('गलत जिला / स्थान', 'Wrong district / location') }}</option>
                <option value="correction">{{ lang.t('तथ्य सुधार', 'Factual correction') }}</option>
                <option value="duplicate">{{ lang.t('दोहरी खबर', 'Duplicate story') }}</option>
                <option value="broken_link">{{ lang.t('टूटा लिंक', 'Broken link') }}</option>
                <option value="outdated">{{ lang.t('पुरानी सूचना', 'Outdated notice') }}</option>
                <option value="misleading">{{ lang.t('भ्रामक शीर्षक', 'Misleading headline') }}</option>
              </select>
              <textarea class="ui-input" name="reportNote" rows="2" [(ngModel)]="reportNote" required minlength="5" maxlength="1000"
                [placeholder]="lang.t('समस्या संक्षेप में बताएं…', 'Briefly describe the issue…')"></textarea>
              @if (reportStatus()) { <p class="report-status">{{ reportStatus() }}</p> }
              <button type="submit" class="ui-button ui-button-primary" [disabled]="reportBusy()">
                {{ reportBusy() ? lang.t('भेजा जा रहा है…', 'Sending…') : lang.t('रिपोर्ट भेजें', 'Submit report') }}
              </button>
            </form>
          }
        </article>
      } @else {
        <section class="card empty">
          <h1>{{ lang.t('यह खबर नहीं मिली', 'Story not found') }}</h1>
          <p class="muted">{{ lang.t('संभवतः यह खबर हटाई गई है या ऑफ़लाइन कैश में नहीं है।', 'It may have been archived or is not available offline.') }}</p>
          <a class="ui-button ui-button-primary" routerLink="/">{{ lang.t('होम पर लौटें', 'Return home') }}</a>
        </section>
      }
    </main>
  `,
  styles: [
    `
      .detail-page{max-width:780px;margin:0 auto;padding:20px 14px 90px;display:grid;gap:14px}
      .back{color:var(--color-primary);font-size:13.5px;font-weight:700;text-decoration:none}
      .card{padding:20px;border:1px solid var(--color-border);border-radius:var(--radius-card);background:var(--color-surface);box-shadow:var(--shadow-card);display:grid;gap:12px}
      .card img{width:100%;max-height:360px;object-fit:cover;border-radius:12px}
      .meta{display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:12px;color:var(--color-muted)}
      .cat{color:var(--color-primary);font-weight:700}
      h1{margin:0;font-size:clamp(22px,4vw,30px);font-weight:800;line-height:1.35;color:var(--color-ink)}
      .source-line{margin:0;font-size:13px;font-weight:600;color:var(--color-muted)}
      .body{margin:0;font-size:16px;line-height:1.7;color:var(--color-ink)}
      .headline-only{margin:0;padding:12px 14px;border-radius:10px;background:var(--color-surface-elevated);color:var(--color-muted);font-size:13.5px}
      .fact-box{padding:14px;border:1px solid var(--color-border);border-radius:12px;background:var(--color-surface-elevated)}
      .fact-box h2{margin:0 0 10px;font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:var(--color-muted)}
      dl{margin:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
      dt{font-size:11px;font-weight:700;color:var(--color-muted)}
      dd{margin:2px 0 0;font-size:13.5px;color:var(--color-ink)}
      .actions{display:flex;flex-wrap:wrap;gap:8px;padding-top:10px;border-top:1px solid var(--color-border)}
      .report-box{display:grid;gap:8px;padding:12px;border:1px solid var(--color-border);border-radius:12px;background:var(--color-surface-elevated)}
      .report-status{margin:0;font-size:12.5px;font-weight:700;color:var(--color-primary)}
      .empty{text-align:center;justify-items:center;padding:42px 20px}
      .muted{color:var(--color-muted)}
      @media(max-width:560px){dl{grid-template-columns:1fr}}
    `,
  ],
})
export class NewsDetailComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly db = inject(NewsDbService);
  private readonly ai = inject(NewsAiService);
  private readonly civic = inject(CivicService);
  readonly lang = inject(LanguageService);
  readonly bookmarks = inject(BookmarkService);
  readonly reader = inject(NewsReaderService);

  readonly loading = signal(true);
  readonly article = signal<NewsArticle | null>(null);
  readonly reportOpen = signal(false);
  readonly reportBusy = signal(false);
  readonly reportStatus = signal('');
  reportType: CorrectionIssueType = 'wrong_location';
  reportNote = '';
  readonly facts = computed(() => {
    const a = this.article();
    return a ? this.ai.extract5W1H(a, this.lang.language()) : null;
  });

  async ngOnInit(): Promise<void> {
    const id = this.route.snapshot.paramMap.get('id');
    if (id) {
      const decoded = decodeURIComponent(id);
      const cached = await this.db.getAllArticles();
      const fromBook = this.bookmarks.articles().find((a) => a.id === decoded);
      const match = fromBook ?? cached.find((a) => a.id === decoded) ?? null;
      this.article.set(match);
      if (match) void this.db.recordRead(match);
    }
    this.loading.set(false);
  }

  listen(article: NewsArticle): void {
    void this.reader.toggle(article).catch(() => {});
  }

  async submitReport(article: NewsArticle): Promise<void> {
    if (this.reportBusy()) return;
    this.reportBusy.set(true);
    this.reportStatus.set('');
    const result = await this.civic.submitCorrection({
      articleId: article.id,
      issueType: this.reportType,
      note: this.reportNote,
      areaId: article.areaId ?? null,
    });
    this.reportBusy.set(false);
    if (result.ok) {
      this.reportNote = '';
      this.reportStatus.set(
        this.lang.t('धन्यवाद! रिपोर्ट समीक्षा के लिए दर्ज हो गई।', 'Thank you! Report queued for editorial review.'),
      );
    } else {
      this.reportStatus.set(result.error ?? this.lang.t('रिपोर्ट नहीं भेजी जा सकी।', 'Could not submit report.'));
    }
  }
}
