import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Story, statusLabel } from '../../core/models/story.models';
import { LanguageService } from '../../core/services/language.service';
import { ReporterService } from '../../core/services/reporter.service';

@Component({
  selector: 'app-reporter-dashboard',
  imports: [RouterLink, DatePipe],
  template: `
    <div class="wrap">
      <h1>{{ lang.t('रिपोर्टर डैशबोर्ड', 'Reporter Dashboard') }}</h1>

      <div class="stats">
        <article><span>{{ lang.t('ड्राफ्ट', 'Drafts') }}</span><strong>{{ counts().draft }}</strong></article>
        <article class="pending"><span>{{ lang.t('समीक्षा में', 'In Review') }}</span><strong>{{ counts().pending_review }}</strong></article>
        <article class="pub"><span>{{ lang.t('प्रकाशित', 'Published') }}</span><strong>{{ counts().published }}</strong></article>
        <article class="rej"><span>{{ lang.t('अस्वीकृत', 'Rejected') }}</span><strong>{{ counts().rejected }}</strong></article>
      </div>

      <h2>{{ lang.t('AI से खबर बनाएं', 'Create with AI Studio') }}</h2>
      <div class="launch-grid">
        <a routerLink="/reporter/publish" [queryParams]="{ mode: 'scan' }">
          <span class="ico">📰</span>
          <strong>{{ lang.t('अख़बार स्कैन', 'Scan Newspaper') }}</strong>
          <small>{{ lang.t('OCR से टेक्स्ट निकालें और AI ड्राफ्ट पाएं', 'OCR scan & AI headline options') }}</small>
        </a>
        <a routerLink="/reporter/publish" [queryParams]="{ mode: 'image' }">
          <span class="ico">🖼</span>
          <strong>{{ lang.t('फोटो → खबर', 'Image → News') }}</strong>
          <small>{{ lang.t('फोटो अपलोड कर ऑटो ड्राफ्ट बनाएं', 'Upload image & auto-draft') }}</small>
        </a>
        <a routerLink="/reporter/publish" [queryParams]="{ mode: 'screenshot' }">
          <span class="ico">📱</span>
          <strong>{{ lang.t('स्क्रीनशॉट → AI', 'Screenshot → AI') }}</strong>
          <small>{{ lang.t('स्क्रीनशॉट + अतिरिक्त शब्द जोड़ें', 'Convert screenshot with your notes') }}</small>
        </a>
        <a routerLink="/reporter/publish" [queryParams]="{ mode: 'youtube' }">
          <span class="ico">▶</span>
          <strong>{{ lang.t('YouTube → खबर', 'YouTube → News') }}</strong>
          <small>{{ lang.t('ट्रांसक्रिप्ट से तुरंत खबर लिखें', 'Draft from video transcript') }}</small>
        </a>
      </div>

      @if (recent().length > 0) {
        <div class="recent-head">
          <h2>{{ lang.t('हाल की खबरें', 'Recent stories') }}</h2>
          <a routerLink="/reporter/stories">{{ lang.t('सभी देखें →', 'View all →') }}</a>
        </div>
        <div class="recent-list">
          @for (story of recent(); track story.id) {
            <a class="recent-card" [routerLink]="['/reporter/publish', story.id]">
              <span class="chip" [class]="'chip ' + story.publication_status">{{ statusLabel(story.publication_status, lang.language()) }}</span>
              <strong>{{ story.headline }}</strong>
              <small>{{ story.updated_at | date: 'dd MMM, HH:mm' }}</small>
            </a>
          }
        </div>
      }
    </div>
  `,
  styles: [
    `
      .wrap{max-width:900px}
      h1{margin:0 0 16px;font-size:24px;font-weight:800;color:var(--color-ink)}
      h2{margin:22px 0 10px;font-size:17px;font-weight:800;color:var(--color-ink)}
      .stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
      .stats article{display:grid;gap:6px;padding:16px;border:1px solid var(--color-border);border-radius:var(--radius-card);background:var(--color-surface);box-shadow:var(--shadow-card)}
      .stats span{font-size:12.5px;font-weight:600;color:var(--color-muted)}
      .stats strong{font-size:26px;font-weight:800;color:var(--color-ink)}
      .stats .pending{border-color:#d97706}
      .stats .pub{border-color:#10b981}
      .stats .rej{border-color:var(--color-danger)}
      .launch-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
      .launch-grid a{display:grid;gap:4px;padding:15px;border:1px solid var(--color-border);border-radius:var(--radius-card);background:var(--color-surface);color:var(--color-ink);text-decoration:none;box-shadow:var(--shadow-card)}
      .launch-grid a:hover{border-color:var(--color-primary)}
      .ico{font-size:22px;margin-bottom:3px}
      .launch-grid strong{font-size:14px;font-weight:800}
      .launch-grid small{font-size:11.5px;color:var(--color-muted);line-height:1.4}
      .recent-head{display:flex;justify-content:space-between;align-items:center}
      .recent-head a{color:var(--color-primary);font-size:13px;font-weight:700;text-decoration:none}
      .recent-list{display:grid;gap:8px}
      .recent-card{display:flex;align-items:center;gap:10px;padding:12px 14px;border:1px solid var(--color-border);border-radius:12px;background:var(--color-surface);color:var(--color-ink);text-decoration:none}
      .recent-card strong{flex:1;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .recent-card small{color:var(--color-muted);font-size:12px}
      .chip{padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700;background:var(--color-surface-elevated);color:var(--color-ink)}
      .chip.published{background:#ecfdf5;color:#047857}
      .chip.pending_review{background:#fef3c7;color:#92400e}
      .chip.rejected{background:var(--color-danger-surface);color:var(--color-danger)}
      @media(max-width:860px){.stats,.launch-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
    `,
  ],
})
export class ReporterDashboardComponent implements OnInit {
  private readonly reporter = inject(ReporterService);
  readonly lang = inject(LanguageService);
  readonly stories = signal<Story[]>([]);
  readonly statusLabel = statusLabel;

  readonly counts = computed(() => {
    const out = { draft: 0, pending_review: 0, published: 0, rejected: 0 };
    for (const s of this.stories()) {
      if (s.publication_status in out) out[s.publication_status as keyof typeof out]++;
    }
    return out;
  });

  readonly recent = computed(() => this.stories().slice(0, 5));

  async ngOnInit(): Promise<void> {
    const list = await this.reporter.myStories();
    if (list) this.stories.set(list);
  }
}
