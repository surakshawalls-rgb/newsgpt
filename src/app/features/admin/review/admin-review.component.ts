import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  AdminCivicNotice,
  AdminCorrectionReport,
  AdminNewsTip,
  AdminReviewService,
  CivicNoticeStatus,
  CorrectionStatus,
  TipStatus,
} from '../../../core/services/admin-review.service';
import type { CivicNoticeCategory } from '../../../core/services/civic.service';
import { GeoRegistryService } from '../../../core/services/geo-registry.service';
import type { Language } from '../../../core/services/language.service';

type ReviewTab = 'tips' | 'corrections' | 'notices';

@Component({
  selector: 'app-admin-review',
  imports: [DatePipe, FormsModule, RouterLink],
  template: `
    <div class="wrap">
      <div class="head-row">
        <div class="tabs" role="tablist">
          <button type="button" [class.active]="tab() === 'tips'" (click)="tab.set('tips')">
            नागरिक टिप्स ({{ pendingTipsCount() }})
          </button>
          <button type="button" [class.active]="tab() === 'corrections'" (click)="tab.set('corrections')">
            सुधार रिपोर्ट ({{ openCorrectionsCount() }})
          </button>
          <button type="button" [class.active]="tab() === 'notices'" (click)="tab.set('notices')">
            सार्वजनिक सूचनाएं ({{ notices().length }})
          </button>
        </div>
        <div class="head-actions">
          <button type="button" class="ui-button ui-button-secondary" (click)="reload()">↻ ताज़ा करें</button>
          @if (tab() === 'notices') {
            <button type="button" class="ui-button ui-button-primary" (click)="openNewNotice()">+ नई सूचना</button>
          }
        </div>
      </div>

      @if (message()) {
        <p class="banner" [class.err]="isError()">{{ message() }}</p>
      }

      @if (loading()) {
        <p class="muted">लोड हो रहा है…</p>
      } @else if (tab() === 'tips') {
        <div class="list">
          @for (tip of tips(); track tip.id) {
            <article class="card">
              <div class="top">
                <div>
                  <strong>{{ tip.title }}</strong>
                  <small>{{ areaLabel(tip.area_id) }} · {{ tip.created_at | date:'dd MMM yyyy, h:mm a':'+0530' }}</small>
                </div>
                <span class="pill" [attr.data-status]="tip.status">{{ tip.status }}</span>
              </div>
              <p class="desc">{{ tip.description }}</p>
              @if (tip.contact_optional) {
                <p class="meta">संपर्क: <strong>{{ tip.contact_optional }}</strong></p>
              }
              <div class="actions">
                <input class="ui-input note-input" [(ngModel)]="tipNotes[tip.id]" placeholder="समीक्षा नोट (वैकल्पिक)…" />
                <button type="button" class="ui-button ui-button-secondary" (click)="setTipStatus(tip, 'reviewing')">समीक्षा</button>
                <button type="button" class="ui-button ui-button-primary" (click)="setTipStatus(tip, 'accepted')">स्वीकार</button>
                <button type="button" class="ui-button danger-btn" (click)="setTipStatus(tip, 'rejected')">अस्वीकार</button>
              </div>
            </article>
          } @empty {
            <p class="empty">अभी कोई नागरिक टिप प्राप्त नहीं हुई है।</p>
          }
        </div>
      } @else if (tab() === 'corrections') {
        <div class="list">
          @for (rep of corrections(); track rep.id) {
            <article class="card">
              <div class="top">
                <div>
                  <span class="type-tag">{{ rep.issue_type }}</span>
                  <small>{{ areaLabel(rep.area_id) }} · {{ rep.created_at | date:'dd MMM yyyy, h:mm a':'+0530' }}</small>
                </div>
                <span class="pill" [attr.data-status]="rep.status">{{ rep.status }}</span>
              </div>
              <p class="desc">{{ rep.note }}</p>
              <div class="meta-links">
                <a [routerLink]="['/news', rep.article_id]">खबर देखें</a>
                @if (rep.source_url) {
                  <a [href]="rep.source_url" target="_blank" rel="noopener noreferrer">प्रमाण लिंक ↗</a>
                }
              </div>
              <div class="actions">
                <button type="button" class="ui-button ui-button-primary" (click)="setCorrectionStatus(rep, 'resolved')">हल (Resolved)</button>
                <button type="button" class="ui-button ui-button-secondary" (click)="setCorrectionStatus(rep, 'dismissed')">खारिज (Dismiss)</button>
              </div>
            </article>
          } @empty {
            <p class="empty">अभी कोई सुधार या त्रुटि रिपोर्ट लंबित नहीं है।</p>
          }
        </div>
      } @else {
        @if (!draftViewAvailable()) {
          <p class="banner">नोट: ड्राफ़्ट/समाप्त सूचनाएं व स्थिति परिवर्तन बटन चालू करने के लिए <code>202612310006_admin_review_actions.sql</code> लागू करें। अभी सक्रिय सूचनाएं दिख रही हैं और नई सूचना बनाई जा सकती है।</p>
        }
        <div class="list">
          @for (n of notices(); track n.id) {
            <article class="card">
              <div class="top">
                <div>
                  <strong>{{ n.title }}</strong>
                  <small>{{ areaLabel(n.area_id) }} · {{ n.authority }} · मान्य: {{ n.expires_at | date:'dd MMM yyyy, h:mm a':'+0530' }}</small>
                </div>
                <span class="pill" [attr.data-status]="n.status">{{ n.status }}</span>
              </div>
              <p class="desc">{{ n.body }}</p>
              <div class="meta">
                <span>श्रेणी: <strong>{{ n.category }}</strong></span>
                <span>भाषा: <strong>{{ n.language === 'hi' ? 'हिन्दी' : 'English' }}</strong></span>
                @if (n.official_url) {
                  <a [href]="n.official_url" target="_blank" rel="noopener noreferrer">आधिकारिक लिंक ↗</a>
                }
              </div>
              <div class="actions">
                <button type="button" class="ui-button ui-button-secondary" (click)="openEditNotice(n)">संपादित</button>
                @if (n.status === 'published') {
                  <button type="button" class="ui-button danger-btn" (click)="withdrawNotice(n)">वापस लें (Withdraw)</button>
                }
              </div>
            </article>
          } @empty {
            <p class="empty">अभी कोई सार्वजनिक सूचना दर्ज नहीं है। “+ नई सूचना” से जोड़ें।</p>
          }
        </div>
      }

      @if (editorOpen()) {
        <div class="backdrop" (click)="editorOpen.set(false)">
          <form class="modal" (click)="$event.stopPropagation()" (ngSubmit)="saveNotice()">
            <h2>{{ editId ? 'सार्वजनिक सूचना संपादित करें' : 'नई सार्वजनिक सूचना जोड़ें' }}</h2>
            <div class="grid-2">
              <label>
                जिला
                <select class="ui-input" name="areaId" [(ngModel)]="form.area_id" required>
                  @for (a of areas; track a.id) {
                    <option [value]="a.id">{{ a.nameHi }} ({{ a.nameEn }})</option>
                  }
                </select>
              </label>
              <label>
                श्रेणी
                <select class="ui-input" name="category" [(ngModel)]="form.category">
                  @for (c of categories; track c) {
                    <option [value]="c">{{ c }}</option>
                  }
                </select>
              </label>
            </div>
            <label>
              शीर्षक
              <input class="ui-input" name="title" [(ngModel)]="form.title" required minlength="4" maxlength="180" />
            </label>
            <label>
              विवरण
              <textarea class="ui-input" name="body" rows="3" [(ngModel)]="form.body" required minlength="10" maxlength="2000"></textarea>
            </label>
            <div class="grid-2">
              <label>
                विभाग / प्राधिकरण
                <input class="ui-input" name="authority" [(ngModel)]="form.authority" required maxlength="120" placeholder="उदा: नगर पालिका भदोही" />
              </label>
              <label>
                भाषा
                <select class="ui-input" name="language" [(ngModel)]="form.language">
                  <option value="hi">हिन्दी</option>
                  <option value="en">English</option>
                </select>
              </label>
            </div>
            <div class="grid-2">
              <label>
                समाप्ति तिथि व समय
                <input class="ui-input" type="datetime-local" name="expiresAt" [(ngModel)]="form.expires_at" required />
              </label>
              <label>
                स्थिति
                <select class="ui-input" name="status" [(ngModel)]="form.status">
                  <option value="draft">ड्राफ़्ट (Draft)</option>
                  <option value="published">प्रकाशित (Published)</option>
                  <option value="withdrawn">वापस ली गई (Withdrawn)</option>
                </select>
              </label>
            </div>
            <label>
              आधिकारिक लिंक (वैकल्पिक)
              <input class="ui-input" type="url" name="officialUrl" [(ngModel)]="form.official_url" placeholder="https://..." />
            </label>
            @if (formError()) {
              <p class="err-txt">{{ formError() }}</p>
            }
            <div class="modal-actions">
              <button type="button" class="ui-button ui-button-secondary" (click)="editorOpen.set(false)">रद्द करें</button>
              <button type="submit" class="ui-button ui-button-primary" [disabled]="saving()">
                {{ saving() ? 'सहेजा जा रहा है…' : 'सहेजें' }}
              </button>
            </div>
          </form>
        </div>
      }
    </div>
  `,
  styles: [
    `
      .wrap{display:grid;gap:14px;max-width:980px}
      .head-row{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
      .tabs,.head-actions,.actions,.meta,.meta-links{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
      .tabs button{min-height:38px;padding:0 14px;border:1px solid var(--color-border);border-radius:999px;background:var(--color-surface);color:var(--color-muted);font-size:13px;font-weight:700}
      .tabs button.active{background:var(--color-ink);color:var(--color-surface);border-color:var(--color-ink)}
      .banner{margin:0;padding:10px 14px;border:1px solid var(--color-border);border-radius:12px;background:var(--color-surface-elevated);font-size:13px;color:var(--color-ink)}
      .banner.err{border-color:#dc2626;color:#dc2626}
      .list{display:grid;gap:10px}
      .card{padding:14px 16px;border:1px solid var(--color-border);border-radius:14px;background:var(--color-surface);display:grid;gap:8px}
      .top{display:flex;justify-content:space-between;align-items:flex-start;gap:10px}
      .top strong{display:block;font-size:15px;color:var(--color-ink)}
      .top small,.meta,.muted,.empty{color:var(--color-muted);font-size:12.5px}
      .desc{margin:0;font-size:13.5px;line-height:1.55;color:var(--color-ink)}
      .type-tag{display:inline-block;padding:2px 8px;border-radius:6px;background:var(--color-surface-elevated);color:var(--color-primary);font-size:11.5px;font-weight:800;margin-right:8px}
      .pill{padding:3px 9px;border-radius:999px;background:var(--color-surface-elevated);font-size:11.5px;font-weight:800;text-transform:uppercase}
      .pill[data-status="published"],.pill[data-status="accepted"],.pill[data-status="resolved"]{color:#047857}
      .pill[data-status="rejected"],.pill[data-status="withdrawn"],.pill[data-status="dismissed"]{color:#dc2626}
      .meta a,.meta-links a{color:var(--color-ai,#1d4ed8);font-size:12.5px;font-weight:700;text-decoration:none}
      .note-input{flex:1;min-width:180px;min-height:38px}
      .danger-btn{background:#fee2e2;color:#b91c1c;border:1px solid #fecaca}
      .empty{padding:26px;text-align:center;border:1px dashed var(--color-border);border-radius:14px;background:var(--color-surface)}
      .backdrop{position:fixed;inset:0;background:rgb(0 0 0 / 50%);display:grid;place-items:center;padding:16px;z-index:50}
      .modal{width:min(580px,100%);max-height:92vh;overflow:auto;padding:20px;border-radius:16px;background:var(--color-surface);border:1px solid var(--color-border);display:grid;gap:12px}
      .modal h2{margin:0;font-size:18px;font-weight:800}
      .modal label{display:grid;gap:5px;font-size:12.5px;font-weight:700;color:var(--color-muted)}
      .grid-2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
      .err-txt{margin:0;color:#dc2626;font-size:13px;font-weight:700}
      .modal-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:4px}
      @media(max-width:560px){.grid-2{grid-template-columns:1fr}}
    `,
  ],
})
export class AdminReviewComponent implements OnInit {
  private readonly service = inject(AdminReviewService);
  private readonly geo = inject(GeoRegistryService);

  readonly areas = this.geo.getSelectableAreas();
  readonly categories: CivicNoticeCategory[] = [
    'water',
    'power',
    'road',
    'holiday',
    'scheme',
    'exam',
    'job',
    'agriculture',
    'event',
    'other',
  ];

  readonly tab = signal<ReviewTab>('tips');
  readonly loading = signal(true);
  readonly tips = signal<AdminNewsTip[]>([]);
  readonly corrections = signal<AdminCorrectionReport[]>([]);
  readonly notices = signal<AdminCivicNotice[]>([]);
  readonly draftViewAvailable = signal(true);
  readonly message = signal('');
  readonly isError = signal(false);

  readonly editorOpen = signal(false);
  readonly saving = signal(false);
  readonly formError = signal('');
  editId: string | null = null;
  tipNotes: Record<string, string> = {};

  form: {
    area_id: string;
    category: CivicNoticeCategory;
    title: string;
    body: string;
    authority: string;
    official_url: string;
    language: Language;
    expires_at: string;
    status: CivicNoticeStatus;
  } = this.defaultForm();

  readonly pendingTipsCount = computed(
    () => this.tips().filter((t) => t.status === 'pending' || t.status === 'reviewing').length,
  );
  readonly openCorrectionsCount = computed(
    () => this.corrections().filter((r) => r.status === 'open').length,
  );

  async ngOnInit(): Promise<void> {
    await this.reload();
  }

  private defaultForm() {
    const plus24h = new Date(Date.now() + 24 * 3_600_000);
    const localIso = new Date(plus24h.getTime() - plus24h.getTimezoneOffset() * 60_000)
      .toISOString()
      .slice(0, 16);
    return {
      area_id: this.areas[0]?.id ?? 'in-up-bhadohi',
      category: 'other' as CivicNoticeCategory,
      title: '',
      body: '',
      authority: '',
      official_url: '',
      language: 'hi' as Language,
      expires_at: localIso,
      status: 'published' as CivicNoticeStatus,
    };
  }

  areaLabel(id: string | null): string {
    const found = this.geo.getById(id);
    return found ? `${found.nameHi} (${found.nameEn})` : 'General';
  }

  async reload(): Promise<void> {
    this.loading.set(true);
    this.message.set('');
    this.isError.set(false);
    const [tipRes, corrRes, noticeRes] = await Promise.all([
      this.service.listTips(),
      this.service.listCorrections(),
      this.service.listNotices(),
    ]);
    this.tips.set(tipRes.tips);
    this.corrections.set(corrRes.reports);
    this.notices.set(noticeRes.notices);
    this.draftViewAvailable.set(noticeRes.draftViewAvailable);
    const err = tipRes.error || corrRes.error || noticeRes.error;
    if (err) {
      this.message.set(err);
      this.isError.set(true);
    }
    this.loading.set(false);
  }

  async setTipStatus(tip: AdminNewsTip, status: TipStatus): Promise<void> {
    const res = await this.service.updateTipStatus(tip.id, status, this.tipNotes[tip.id]);
    if (!res.ok) {
      this.message.set(res.error ?? 'Could not update tip status.');
      this.isError.set(true);
      return;
    }
    this.tips.update((list) =>
      list.map((t) => (t.id === tip.id ? { ...t, status, review_note: this.tipNotes[tip.id] ?? t.review_note } : t)),
    );
    this.message.set(`टिप स्थिति अपडेट: ${status}`);
    this.isError.set(false);
  }

  async setCorrectionStatus(rep: AdminCorrectionReport, status: CorrectionStatus): Promise<void> {
    const res = await this.service.updateCorrectionStatus(rep.id, status);
    if (!res.ok) {
      this.message.set(res.error ?? 'Could not update report status.');
      this.isError.set(true);
      return;
    }
    this.corrections.update((list) => list.map((r) => (r.id === rep.id ? { ...r, status } : r)));
    this.message.set(`रिपोर्ट स्थिति अपडेट: ${status}`);
    this.isError.set(false);
  }

  openNewNotice(): void {
    this.editId = null;
    this.form = this.defaultForm();
    this.formError.set('');
    this.editorOpen.set(true);
  }

  openEditNotice(n: AdminCivicNotice): void {
    this.editId = n.id;
    const d = new Date(n.expires_at);
    const localIso = new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
    this.form = {
      area_id: n.area_id,
      category: n.category,
      title: n.title,
      body: n.body,
      authority: n.authority,
      official_url: n.official_url ?? '',
      language: n.language,
      expires_at: localIso,
      status: n.status,
    };
    this.formError.set('');
    this.editorOpen.set(true);
  }

  async saveNotice(): Promise<void> {
    if (this.saving()) return;
    this.saving.set(true);
    this.formError.set('');
    const res = await this.service.saveNotice({
      id: this.editId,
      ...this.form,
      official_url: this.form.official_url.trim() || null,
    });
    this.saving.set(false);
    if (!res.ok) {
      this.formError.set(res.error ?? 'Could not save notice.');
      return;
    }
    this.editorOpen.set(false);
    await this.reload();
    this.message.set('सार्वजनिक सूचना सहेजी गई।');
    this.isError.set(false);
  }

  async withdrawNotice(n: AdminCivicNotice): Promise<void> {
    const res = await this.service.saveNotice({
      id: n.id,
      area_id: n.area_id,
      category: n.category,
      title: n.title,
      body: n.body,
      authority: n.authority,
      official_url: n.official_url,
      language: n.language,
      expires_at: n.expires_at,
      status: 'withdrawn',
    });
    if (!res.ok) {
      this.message.set(res.error ?? 'Could not withdraw notice.');
      this.isError.set(true);
      return;
    }
    await this.reload();
    this.message.set('सूचना वापस ले ली गई।');
    this.isError.set(false);
  }
}
