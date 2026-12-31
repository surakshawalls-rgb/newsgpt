import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { GeoRegistryService } from '../../../core/services/geo-registry.service';
import {
  IngestionRun,
  NewsProvidersService,
  NewsSource,
  NewsSourceType,
  SourceTrustState,
} from '../../../core/services/news-providers.service';

type ProviderTab = 'sources' | 'coverage' | 'runs';

@Component({
  selector: 'app-admin-providers',
  imports: [FormsModule, DatePipe],
  template: `
    <div class="wrap">
      <div class="head-row">
        <div class="tabs">
          <button type="button" [class.active]="tab() === 'sources'" (click)="tab.set('sources')">स्रोत रजिस्ट्री ({{ sources().length }})</button>
          <button type="button" [class.active]="tab() === 'coverage'" (click)="tab.set('coverage')">जिला कवरेज मैट्रिक्स</button>
          <button type="button" [class.active]="tab() === 'runs'" (click)="openRuns()">इन्जेशन लॉग</button>
        </div>
        @if (!migrationMissing()) {
          <button type="button" class="ui-button ui-button-primary" (click)="openNew()">+ स्रोत जोड़ें</button>
        }
      </div>

      @if (migrationMissing()) {
        <div class="notice warn">
          स्रोत रजिस्ट्री व इन्जेशन लॉग चालू करने के लिए Supabase में <code>202612310004_source_registry_and_clusters.sql</code> लागू करें।
        </div>
      } @else if (tab() === 'sources') {
        <div class="list">
          @for (s of sources(); track s.id) {
            <article class="card" [class.disabled]="!s.enabled">
              <div class="top">
                <div>
                  <strong>{{ s.name }}</strong>
                  <small>{{ s.feed_url }}</small>
                </div>
                <span class="pill" [attr.data-trust]="s.trust_state">{{ s.trust_state }}</span>
              </div>
              <div class="meta">
                <span>प्रकार: <strong>{{ s.source_type }}</strong></span>
                <span>भाषा: <strong>{{ s.language === 'hi' ? 'हिन्दी' : 'English' }}</strong></span>
                <span>अंतराल: <strong>{{ s.poll_interval_minutes }}m</strong></span>
                <span>अधिकार: {{ s.excerpt_allowed ? 'सारांश ✓' : 'केवल शीर्षक' }} · {{ s.image_allowed ? 'चित्र ✓' : 'चित्र ✗' }} · {{ s.auto_publish ? 'ऑटो-पब्लिश ✓' : 'समीक्षा' }}</span>
              </div>
              @if (s.last_error) {
                <p class="err">त्रुटि ({{ s.error_count }}): {{ s.last_error }}</p>
              }
              <div class="actions">
                <button type="button" class="ui-button ui-button-secondary" (click)="openEdit(s)">संपादित</button>
                <button type="button" class="ui-button ui-button-secondary" (click)="toggle(s)">
                  {{ s.enabled ? 'रोकें (Disable)' : 'चालू करें (Enable)' }}
                </button>
              </div>
            </article>
          } @empty {
            <p class="muted">अभी कोई अधिकृत RSS/स्रोत पंजीकृत नहीं है। “+ स्रोत जोड़ें” से सत्यापित स्रोत जोड़ें।</p>
          }
        </div>
      } @else if (tab() === 'coverage') {
        <div class="coverage-grid">
          @for (row of coverageMatrix(); track row.areaId) {
            <article class="cov-card" [class.has]="row.count > 0">
              <strong>{{ row.nameHi }}</strong>
              <small>{{ row.nameEn }}</small>
              <span class="cov-count">{{ row.count > 0 ? row.count + ' सक्रिय स्रोत' : 'स्रोत आवश्यक (केवल रिपोर्टर/खोज)' }}</span>
            </article>
          }
        </div>
      } @else {
        <div class="list">
          @for (r of runs(); track r.id) {
            <article class="card">
              <div class="top">
                <strong>{{ r.source_name }}</strong>
                <span class="pill" [attr.data-trust]="r.status === 'ok' ? 'verified' : 'restricted'">{{ r.status }}</span>
              </div>
              <div class="meta">
                <span>{{ r.started_at | date: 'dd MMM, HH:mm' }}</span>
                <span>प्राप्त: {{ r.fetched_count }}</span>
                <span>स्वीकृत: {{ r.accepted_count }}</span>
                <span>डुप्लीकेट: {{ r.duplicate_count }}</span>
                <span>अमान्य क्षेत्र: {{ r.geo_rejected_count }}</span>
              </div>
              @if (r.sanitized_error) { <p class="err">{{ r.sanitized_error }}</p> }
            </article>
          } @empty {
            <p class="muted">अभी कोई इन्जेशन रन दर्ज नहीं हुआ है।</p>
          }
        </div>
      }

      @if (editingOpen()) {
        <div class="ng-insight-backdrop" (click)="editingOpen.set(false)">
          <section class="ng-insight-sheet animate-fade-up" (click)="$event.stopPropagation()">
            <header class="insight-header">
              <h3>{{ formId() ? 'स्रोत संपादित करें' : 'नया अधिकृत स्रोत जोड़ें' }}</h3>
              <button type="button" class="close-topics" (click)="editingOpen.set(false)">×</button>
            </header>
            <div class="form">
              <label>नाम</label>
              <input class="ui-input" [ngModel]="formName()" (ngModelChange)="formName.set($event)" />
              <label>Feed URL (केवल सार्वजनिक HTTPS)</label>
              <input class="ui-input" type="url" [ngModel]="formUrl()" (ngModelChange)="formUrl.set($event)" placeholder="https://example.com/rss.xml" />
              <div class="two-col">
                <div>
                  <label>प्रकार</label>
                  <select class="ui-input" [ngModel]="formType()" (ngModelChange)="formType.set($event)">
                    <option value="official_notice">Official Notice</option>
                    <option value="local_publisher">Local Publisher</option>
                    <option value="rss">RSS / Atom Feed</option>
                    <option value="gdelt">GDELT Discovery</option>
                    <option value="original">Original Desk</option>
                  </select>
                </div>
                <div>
                  <label>भाषा</label>
                  <select class="ui-input" [ngModel]="formLang()" (ngModelChange)="formLang.set($event)">
                    <option value="hi">हिन्दी</option>
                    <option value="en">English</option>
                  </select>
                </div>
              </div>
              <div class="two-col">
                <div>
                  <label>विश्वास स्तर (Trust State)</label>
                  <select class="ui-input" [ngModel]="formTrust()" (ngModelChange)="formTrust.set($event)">
                    <option value="pending_review">Pending Review</option>
                    <option value="approved">Approved</option>
                    <option value="verified">Verified</option>
                    <option value="restricted">Restricted</option>
                  </select>
                </div>
                <div>
                  <label>पोल अंतराल (मिनट, 15–1440)</label>
                  <input class="ui-input" type="number" min="15" max="1440" [ngModel]="formInterval()" (ngModelChange)="formInterval.set($event)" />
                </div>
              </div>
              <label>अधिकृत क्षेत्र IDs (comma-separated, जैसे: in-up-bhadohi)</label>
              <input class="ui-input" [ngModel]="formAreas()" (ngModelChange)="formAreas.set($event)" />
              <label>लाइसेंस / अधिकार टिप्पणी</label>
              <input class="ui-input" [ngModel]="formLicense()" (ngModelChange)="formLicense.set($event)" />
              <label class="chk"><input type="checkbox" [ngModel]="formExcerpt()" (ngModelChange)="formExcerpt.set($event)" /> सारांश (Excerpt) उपयोग अनुमत</label>
              <label class="chk"><input type="checkbox" [ngModel]="formImage()" (ngModelChange)="formImage.set($event)" /> चित्र (Image) अधिकार सत्यापित</label>
              <label class="chk"><input type="checkbox" [ngModel]="formAuto()" (ngModelChange)="formAuto.set($event)" /> ऑटो-पब्लिश (केवल verified/approved)</label>
              <label class="chk"><input type="checkbox" [ngModel]="formEnabled()" (ngModelChange)="formEnabled.set($event)" /> सक्रिय रखें (Enabled)</label>
              @if (formError()) { <p class="err">{{ formError() }}</p> }
              <div class="insight-actions">
                <button type="button" class="ui-button ui-button-secondary" (click)="editingOpen.set(false)">रद्द करें</button>
                <button type="button" class="ui-button ui-button-primary" (click)="save()" [disabled]="saving()">सहेजें</button>
              </div>
            </div>
          </section>
        </div>
      }
    </div>
  `,
  styles: [
    `
      .wrap{max-width:960px;display:grid;gap:14px}
      .head-row{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px}
      .tabs{display:flex;gap:7px;flex-wrap:wrap}
      .tabs button{min-height:36px;padding:0 13px;border:1px solid var(--color-border);border-radius:999px;background:var(--color-surface);color:var(--color-muted);font-size:13px;font-weight:700}
      .tabs button.active{background:var(--color-ink);border-color:var(--color-ink);color:var(--color-surface)}
      .list{display:grid;gap:10px}
      .card{padding:16px;border:1px solid var(--color-border);border-radius:var(--radius-card);background:var(--color-surface);box-shadow:var(--shadow-card);display:grid;gap:8px}
      .card.disabled{opacity:.72;border-style:dashed}
      .top{display:flex;justify-content:space-between;align-items:flex-start;gap:10px}
      .top small{display:block;color:var(--color-muted);font-size:12px;word-break:break-all}
      .meta{display:flex;flex-wrap:wrap;gap:8px 14px;color:var(--color-muted);font-size:12.5px}
      .pill{padding:2px 9px;border-radius:999px;font-size:11px;font-weight:700;background:var(--color-surface-elevated)}
      .pill[data-trust='verified'],.pill[data-trust='approved']{background:#ecfdf5;color:#047857}
      .pill[data-trust='restricted']{background:var(--color-danger-surface);color:var(--color-danger)}
      .actions{display:flex;gap:8px}
      .err{color:var(--color-danger);font-size:12.5px;margin:0}
      .coverage-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:10px}
      .cov-card{padding:14px;border:1px solid var(--color-border);border-radius:12px;background:var(--color-surface);display:grid;gap:3px}
      .cov-card.has{border-color:#10b981}
      .cov-card small{color:var(--color-muted);font-size:12px}
      .cov-count{font-size:11.5px;font-weight:700;color:var(--color-muted);margin-top:4px}
      .cov-card.has .cov-count{color:#047857}
      .form{display:grid;gap:8px}
      .form label{font-size:12.5px;font-weight:700}
      .two-col{display:grid;grid-template-columns:1fr 1fr;gap:8px}
      .chk{display:flex;align-items:center;gap:8px;font-weight:600}
      .chk input{width:17px;height:17px;accent-color:var(--color-primary)}
      .notice{padding:12px 14px;border-left:4px solid #d97706;border-radius:10px;background:var(--color-surface)}
      .muted{color:var(--color-muted)}
      @media(max-width:600px){.two-col{grid-template-columns:1fr}}
    `,
  ],
})
export class AdminProvidersComponent implements OnInit {
  private readonly service = inject(NewsProvidersService);
  private readonly geo = inject(GeoRegistryService);

  readonly tab = signal<ProviderTab>('sources');
  readonly sources = signal<NewsSource[]>([]);
  readonly runs = signal<IngestionRun[]>([]);
  readonly migrationMissing = signal(false);

  readonly editingOpen = signal(false);
  readonly saving = signal(false);
  readonly formError = signal('');
  readonly formId = signal<string | null>(null);
  readonly formName = signal('');
  readonly formUrl = signal('');
  readonly formType = signal<NewsSourceType>('rss');
  readonly formLang = signal<'hi' | 'en'>('hi');
  readonly formTrust = signal<SourceTrustState>('pending_review');
  readonly formInterval = signal(30);
  readonly formAreas = signal('in-up-bhadohi');
  readonly formLicense = signal('');
  readonly formExcerpt = signal(true);
  readonly formImage = signal(false);
  readonly formAuto = signal(false);
  readonly formEnabled = signal(false);

  readonly coverageMatrix = computed(() =>
    this.geo.getSelectableAreas().slice(0, 16).map((area) => ({
      areaId: area.id,
      nameHi: area.nameHi,
      nameEn: area.nameEn,
      count: this.sources().filter((s) => s.enabled && s.allowed_areas.includes(area.id)).length,
    })),
  );

  async ngOnInit(): Promise<void> {
    await this.loadSources();
  }

  async loadSources(): Promise<void> {
    const res = await this.service.listSources();
    this.migrationMissing.set(res.migrationMissing);
    this.sources.set(res.sources);
  }

  async openRuns(): Promise<void> {
    this.tab.set('runs');
    this.runs.set(await this.service.recentRuns(30));
  }

  openNew(): void {
    this.formId.set(null);
    this.formName.set('');
    this.formUrl.set('');
    this.formType.set('rss');
    this.formLang.set('hi');
    this.formTrust.set('pending_review');
    this.formInterval.set(30);
    this.formAreas.set('in-up-bhadohi');
    this.formLicense.set('');
    this.formExcerpt.set(true);
    this.formImage.set(false);
    this.formAuto.set(false);
    this.formEnabled.set(false);
    this.formError.set('');
    this.editingOpen.set(true);
  }

  openEdit(s: NewsSource): void {
    this.formId.set(s.id);
    this.formName.set(s.name);
    this.formUrl.set(s.feed_url);
    this.formType.set(s.source_type);
    this.formLang.set(s.language);
    this.formTrust.set(s.trust_state);
    this.formInterval.set(s.poll_interval_minutes);
    this.formAreas.set(s.allowed_areas.join(', '));
    this.formLicense.set(s.license_note ?? '');
    this.formExcerpt.set(s.excerpt_allowed);
    this.formImage.set(s.image_allowed);
    this.formAuto.set(s.auto_publish);
    this.formEnabled.set(s.enabled);
    this.formError.set('');
    this.editingOpen.set(true);
  }

  async save(): Promise<void> {
    this.saving.set(true);
    this.formError.set('');
    try {
      const areas = this.formAreas()
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean);
      const res = await this.service.saveSource({
        id: this.formId(),
        name: this.formName(),
        feed_url: this.formUrl(),
        source_type: this.formType(),
        language: this.formLang(),
        allowed_areas: areas,
        trust_state: this.formTrust(),
        excerpt_allowed: this.formExcerpt(),
        image_allowed: this.formImage(),
        auto_publish: this.formAuto(),
        enabled: this.formEnabled(),
        poll_interval_minutes: Number(this.formInterval()) || 30,
        license_note: this.formLicense().trim() || null,
      });
      if (!res.ok) {
        this.formError.set(res.error || 'Could not save source.');
        return;
      }
      this.editingOpen.set(false);
      await this.loadSources();
    } finally {
      this.saving.set(false);
    }
  }

  async toggle(s: NewsSource): Promise<void> {
    if (await this.service.toggleSource(s.id, !s.enabled)) {
      await this.loadSources();
    }
  }
}
