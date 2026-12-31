import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import type { GeoArea } from '../../core/data/geo-areas';
import type { NewsArticle } from '../../core/models/news.models';
import { CivicNotice, CivicService } from '../../core/services/civic.service';
import { GeoRegistryService } from '../../core/services/geo-registry.service';
import { LanguageService } from '../../core/services/language.service';
import { LocationService } from '../../core/services/location.service';
import { NewsService } from '../../core/services/news.service';

@Component({
  selector: 'app-local-district',
  imports: [DatePipe, FormsModule, RouterLink],
  template: `
    <main class="district-page">
      <a class="back" routerLink="/">← {{ lang.t('होम पर वापस', 'Back to feed') }}</a>

      @if (area(); as a) {
        <header class="hero">
          <div>
            <p class="eyebrow">{{ stateLabel() }}</p>
            <h1>{{ lang.language() === 'hi' ? a.nameHi : a.nameEn }}</h1>
            <p class="sub">{{ lang.t('सत्यापित स्थानीय खबरें और सार्वजनिक सूचनाएं', 'Verified local stories and active public notices') }}</p>
          </div>
          <div class="hero-actions">
            <button type="button" class="ui-button ui-button-primary" (click)="setPrimary(a)">
              {{ isCurrentArea() ? '✓ ' + lang.t('सक्रिय जिला', 'Active district') : lang.t('मेरा जिला बनाएं', 'Set as my district') }}
            </button>
            <button type="button" class="ui-button ui-button-secondary" (click)="tipOpen.set(!tipOpen())">
              {{ lang.t('खबर भेजें (टिप)', 'Send a news tip') }}
            </button>
          </div>
        </header>

        @if (tipOpen()) {
          <section class="panel" aria-label="Send local news tip">
            <h2>{{ lang.t('स्थानीय खबर की सूचना भेजें', 'Submit a local news tip') }}</h2>
            <p class="muted">{{ lang.t('टिप सीधे संपादकीय समीक्षा में जाती है; यह स्वतः प्रकाशित नहीं होती।', 'Tips go to our private editorial review queue and are never posted automatically.') }}</p>
            <form (ngSubmit)="submitTip(a)" class="tip-form">
              <input class="ui-input" name="tipTitle" [(ngModel)]="tipTitle" required minlength="5" maxlength="160"
                [placeholder]="lang.t('संक्षिप्त शीर्षक (उदा: मुख्य सड़क पर जलभराव)', 'Short title (e.g. Waterlogging on Station Road)')" />
              <textarea class="ui-input" name="tipDesc" rows="3" [(ngModel)]="tipDescription" required minlength="15" maxlength="2000"
                [placeholder]="lang.t('कहाँ, कब और क्या हुआ? (15+ अक्षर)', 'What happened, where and when? (15+ chars)')"></textarea>
              <input class="ui-input" name="tipContact" [(ngModel)]="tipContact" maxlength="120"
                [placeholder]="lang.t('संपर्क (वैकल्पिक — फ़ोन/ईमेल)', 'Contact (optional — phone/email)')" />
              <label class="consent">
                <input type="checkbox" name="tipConsent" [(ngModel)]="tipConsent" />
                {{ lang.t('मैं सहमत हूँ कि यह सूचना सत्यापन के लिए संपादकीय टीम द्वारा देखी जाएगी।', 'I consent to the newsroom reviewing this tip for verification.') }}
              </label>
              @if (tipStatus()) { <p class="status">{{ tipStatus() }}</p> }
              <button type="submit" class="ui-button ui-button-primary" [disabled]="tipBusy()">
                {{ tipBusy() ? lang.t('भेजा जा रहा है…', 'Sending…') : lang.t('समीक्षा के लिए भेजें', 'Send for review') }}
              </button>
            </form>
          </section>
        }

        @if (notices().length > 0) {
          <section class="panel" aria-label="Civic notices">
            <h2>{{ lang.t('सक्रिय सार्वजनिक सूचनाएं', 'Active public notices') }}</h2>
            <div class="notice-list">
              @for (n of notices(); track n.id) {
                <article class="notice">
                  <div class="meta">
                    <span class="badge">{{ n.category.toUpperCase() }}</span>
                    <span>{{ n.authority }}</span>
                    <time [attr.datetime]="n.expires_at">{{ lang.t('मान्य:', 'Valid until:') }} {{ n.expires_at | date:'dd MMM':'+0530' }}</time>
                  </div>
                  <h3>{{ n.title }}</h3>
                  <p>{{ n.body }}</p>
                  @if (n.official_url) {
                    <a [href]="n.official_url" target="_blank" rel="noopener noreferrer">{{ lang.t('आधिकारिक लिंक ↗', 'Official link ↗') }}</a>
                  }
                </article>
              }
            </div>
          </section>
        }

        <section class="feed-sec">
          <h2>{{ lang.t('स्थानीय खबरें', 'Local headlines') }}</h2>
          @if (loading()) {
            <p class="muted">{{ lang.t('खबरें लोड हो रही हैं…', 'Loading local stories…') }}</p>
          } @else if (articles().length === 0) {
            <div class="empty">
              <p>{{ lang.t('इस जिले के लिए अभी सत्यापित ताज़ा खबरें उपलब्ध नहीं हैं। हम अन्य शहरों की खबरें यहाँ स्थानीय बताकर नहीं दिखाते।', 'No verified recent stories for this district yet. We do not relabel unrelated cities as local.') }}</p>
              <a class="ui-button ui-button-secondary" routerLink="/">{{ lang.t('प्रदेश व भारत की खबरें देखें', 'Browse State & India feed') }}</a>
            </div>
          } @else {
            <div class="story-list">
              @for (story of articles(); track story.id) {
                <article class="story">
                  <div class="meta">
                    <span class="badge">{{ story.geoLabel || story.source }}</span>
                    <time [attr.datetime]="story.publishedAt">{{ story.publishedAt | date:'dd MMM, h:mm a':'+0530':(lang.language()==='hi'?'hi-IN':'en-IN') }}</time>
                  </div>
                  <a class="headline" [routerLink]="['/news', story.id]">{{ story.headline }}</a>
                  @if (story.summary) { <p>{{ story.summary }}</p> }
                  <div class="links">
                    <a [routerLink]="['/news', story.id]">{{ lang.t('विवरण', 'Details') }}</a>
                    <a [href]="story.sourceUrl" target="_blank" rel="noopener noreferrer">{{ story.source }} ↗</a>
                  </div>
                </article>
              }
            </div>
          }
        </section>

        @if (nearby().length > 0) {
          <section class="panel">
            <h2>{{ lang.t('आस-पास के जिले', 'Nearby districts') }}</h2>
            <div class="chips">
              @for (n of nearby(); track n.id) {
                <a class="chip" [routerLink]="['/local', stateSlug(n), n.nameEn.toLowerCase()]">
                  {{ lang.language() === 'hi' ? n.nameHi : n.nameEn }}
                </a>
              }
            </div>
          </section>
        }
      } @else {
        <section class="empty">
          <h1>{{ lang.t('जिला नहीं मिला', 'District not found') }}</h1>
          <p class="muted">{{ lang.t('यह क्षेत्र हमारी सत्यापित निर्देशिका में अभी उपलब्ध नहीं है।', 'This area is not yet in our verified area registry.') }}</p>
          <a class="ui-button ui-button-primary" routerLink="/">{{ lang.t('होम पर लौटें', 'Return home') }}</a>
        </section>
      }
    </main>
  `,
  styles: [
    `
      .district-page{max-width:820px;margin:0 auto;padding:20px 14px 96px;display:grid;gap:16px}
      .back{color:var(--color-primary);font-size:13.5px;font-weight:700;text-decoration:none}
      .hero{padding:18px;border:1px solid var(--color-border);border-radius:16px;background:var(--color-surface);display:flex;justify-content:space-between;align-items:flex-start;gap:14px;flex-wrap:wrap}
      .eyebrow{margin:0 0 4px;font-size:11px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:var(--color-primary)}
      h1{margin:0;font-size:clamp(26px,4.5vw,34px);font-weight:800;color:var(--color-ink)}
      h2{margin:0 0 10px;font-size:16px;font-weight:800;color:var(--color-ink)}
      .sub,.muted{margin:4px 0 0;font-size:13px;color:var(--color-muted)}
      .hero-actions{display:flex;gap:8px;flex-wrap:wrap}
      .panel,.empty,.story,.notice{padding:14px 16px;border:1px solid var(--color-border);border-radius:14px;background:var(--color-surface)}
      .tip-form{display:grid;gap:10px;margin-top:10px}
      .consent{display:flex;gap:10px;align-items:flex-start;font-size:12.5px;color:var(--color-muted);min-height:44px}
      .consent input{width:18px;height:18px;margin-top:2px;accent-color:var(--color-primary)}
      .status{margin:0;font-size:13px;font-weight:700;color:var(--color-primary)}
      .notice-list,.story-list{display:grid;gap:10px}
      .meta{display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:11.5px;color:var(--color-muted)}
      .badge{padding:2px 8px;border-radius:999px;background:var(--color-surface-elevated);color:var(--color-primary);font-weight:800}
      .notice h3,.headline{margin:6px 0 4px;font-size:16px;font-weight:700;color:var(--color-ink);text-decoration:none;display:block}
      .notice p,.story p{margin:0;font-size:13.5px;line-height:1.55;color:var(--color-muted)}
      .links{display:flex;gap:14px;margin-top:8px;font-size:12.5px;font-weight:700}
      .links a,.notice a{color:var(--color-ai,#1d4ed8);text-decoration:none}
      .chips{display:flex;flex-wrap:wrap;gap:8px}
      .chip{padding:8px 12px;border:1px solid var(--color-border);border-radius:999px;background:var(--color-surface-elevated);color:var(--color-ink);font-size:13px;font-weight:600;text-decoration:none}
      .empty{text-align:center;display:grid;justify-items:center;gap:10px;padding:30px 18px}
    `,
  ],
})
export class LocalDistrictComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly geo = inject(GeoRegistryService);
  private readonly news = inject(NewsService);
  private readonly civic = inject(CivicService);
  readonly location = inject(LocationService);
  readonly lang = inject(LanguageService);

  readonly area = signal<GeoArea | null>(null);
  readonly loading = signal(true);
  readonly articles = signal<NewsArticle[]>([]);
  readonly notices = signal<CivicNotice[]>([]);
  readonly tipOpen = signal(false);
  readonly tipBusy = signal(false);
  readonly tipStatus = signal('');

  tipTitle = '';
  tipDescription = '';
  tipContact = '';
  tipConsent = false;

  readonly stateLabel = computed(() => this.geo.stateName(this.area(), this.lang.language()));
  readonly nearby = computed(() => {
    const a = this.area();
    return a ? this.geo.getNearbyAreas(a.id) : [];
  });
  readonly isCurrentArea = computed(() => {
    const a = this.area();
    return Boolean(a && this.location.canonicalAreaId() === a.id);
  });

  ngOnInit(): void {
    this.route.paramMap.subscribe((params) => {
      const stateParam = (params.get('state') ?? '').replace(/-/g, ' ');
      const districtParam = (params.get('district') ?? '').replace(/-/g, ' ');
      const resolved =
        this.geo.getById(districtParam) ?? this.geo.resolveLegacy(districtParam, stateParam);
      this.area.set(resolved);
      if (resolved) void this.loadDistrict(resolved);
      else this.loading.set(false);
    });
  }

  stateSlug(area: GeoArea): string {
    const st = this.geo.getById(area.stateId);
    return (st?.nameEn ?? 'india').toLowerCase().replace(/\s+/g, '-');
  }

  setPrimary(area: GeoArea): void {
    this.location.selectGeoArea(area);
  }

  private async loadDistrict(area: GeoArea): Promise<void> {
    this.loading.set(true);
    try {
      const [notices, page] = await Promise.all([
        this.civic.getActiveNotices(area.id, this.lang.language()),
        firstValueFrom(
          this.news.getByCategoryPage('स्थानीय समाचार', 0, {
            district: area.nameEn,
            state: this.geo.stateName(area, 'en'),
            areaId: area.id,
          }),
        ),
      ]);
      this.notices.set(notices);
      this.articles.set(
        this.news.rankAndFilterByScope(page.articles, { scope: 'local', area, sort: 'ranked' }),
      );
    } catch {
      this.articles.set([]);
    } finally {
      this.loading.set(false);
    }
  }

  async submitTip(area: GeoArea): Promise<void> {
    if (this.tipBusy()) return;
    this.tipBusy.set(true);
    this.tipStatus.set('');
    const result = await this.civic.submitTip({
      areaId: area.id,
      title: this.tipTitle,
      description: this.tipDescription,
      contactOptional: this.tipContact,
      consent: this.tipConsent,
    });
    this.tipBusy.set(false);
    if (result.ok) {
      this.tipTitle = '';
      this.tipDescription = '';
      this.tipContact = '';
      this.tipConsent = false;
      this.tipStatus.set(
        this.lang.t('धन्यवाद! आपकी टिप संपादकीय समीक्षा के लिए भेजी गई है।', 'Thank you! Your tip has been queued for editorial review.'),
      );
    } else {
      this.tipStatus.set(result.error ?? this.lang.t('भेजने में समस्या आई।', 'Could not send tip.'));
    }
  }
}
