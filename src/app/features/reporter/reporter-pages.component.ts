import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { LanguageService } from '../../core/services/language.service';
import { DashboardStory, MyProfile, ReporterAlert, ReporterPortalService, TrialStatus } from '../../core/services/reporter-portal.service';

const CARD = `article{padding:14px;margin-bottom:10px;background:var(--color-surface);border:1px solid var(--color-border);border-radius:var(--radius-card)}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px}
strong{display:block}label{display:block;margin:10px 0 4px}
input,select,button{min-height:40px;padding:0 12px;border:1px solid var(--color-border);border-radius:var(--radius-control)}`;

@Component({
  selector: 'app-reporter-dashboard',
  template: `
    <h1>{{ lang.t('डैशबोर्ड', 'Dashboard') }}</h1>
    @if (failed()) { <p role="alert">{{ lang.t('लोड नहीं हो सका।', 'Could not load.') }}</p> }
    @if (trial(); as t) {
      @if (t.active) {
        <article class="trial" role="note">
          <strong>{{ lang.t('ट्रायल अवधि', 'Trial period') }}</strong>
          {{ lang.t(
            'एक समय पर ' + t.max_waiting + ' खबरें समीक्षा में रह सकती हैं। अभी ' + t.waiting + ' प्रतीक्षा में हैं, आप ' + t.remaining + ' और जमा कर सकते हैं।',
            'You can have ' + t.max_waiting + ' stories in review at a time. ' + t.waiting + ' waiting now, so you can submit ' + t.remaining + ' more.'
          ) }}
          {{ lang.t(
            t.approved_needed + ' खबरें स्वीकृत होने पर सीमा हट जाएगी (' + t.approved + '/' + t.approved_needed + ')।',
            'The limit lifts after ' + t.approved_needed + ' approved stories (' + t.approved + '/' + t.approved_needed + ').'
          ) }}
        </article>
      }
    }
    <div class="grid">
      @for (c of counts(); track c.status) {
        <article>{{ lang.t(c.hi, c.en) }}<strong>{{ c.n }}</strong></article>
      }
    </div>
    <h2>{{ lang.t('हर खबर के व्यू', 'Views per story') }}</h2>
    @for (s of stories(); track s.id) {
      <article><strong>{{ s.headline }}</strong>{{ s.views }} {{ lang.t('व्यू', 'views') }}</article>
    }
  `,
  styles: CARD,
})
export class ReporterDashboardComponent implements OnInit {
  private readonly api = inject(ReporterPortalService);
  readonly lang = inject(LanguageService);
  readonly stories = signal<DashboardStory[]>([]);
  readonly failed = signal(false);
  readonly trial = signal<TrialStatus | null>(null);
  readonly counts = computed(() =>
    [
      { status: 'draft', hi: 'ड्राफ़्ट', en: 'Draft' },
      { status: 'pending_review', hi: 'लंबित', en: 'Pending' },
      { status: 'published', hi: 'प्रकाशित', en: 'Published' },
      { status: 'rejected', hi: 'अस्वीकृत', en: 'Rejected' },
    ].map((c) => ({ ...c, n: this.stories().filter((s) => s.status === c.status).length })),
  );

  async ngOnInit(): Promise<void> {
    const rows = await this.api.dashboard();
    this.failed.set(!rows);
    this.stories.set(rows ?? []);
    this.trial.set(await this.api.trial());
  }
}

@Component({
  selector: 'app-reporter-alerts',
  imports: [DatePipe],
  template: `
    <h1>{{ lang.t('अलर्ट', 'Alerts') }}</h1>
    @if (failed()) { <p role="alert">{{ lang.t('लोड नहीं हो सका।', 'Could not load.') }}</p> }
    @for (a of rows(); track a.id) {
      <article>
        <strong>{{ a.kind === 'approved' ? lang.t('स्वीकृत', 'Approved') : lang.t('अस्वीकृत', 'Rejected') }}{{ a.read_at ? '' : ' •' }}</strong>
        {{ a.headline }}
        @if (a.reason) { <p>{{ lang.t('कारण', 'Reason') }}: {{ a.reason }}</p> }
        <small>{{ a.created_at | date: 'dd MMM, h:mm a' : '+0530' }}</small>
      </article>
    } @empty {
      <p>{{ lang.t('कोई अलर्ट नहीं।', 'No alerts.') }}</p>
    }
  `,
  styles: CARD,
})
export class ReporterAlertsComponent implements OnInit {
  private readonly api = inject(ReporterPortalService);
  readonly lang = inject(LanguageService);
  readonly rows = signal<ReporterAlert[]>([]);
  readonly failed = signal(false);

  async ngOnInit(): Promise<void> {
    const rows = await this.api.alerts();
    this.failed.set(!rows);
    this.rows.set(rows ?? []);
    const unread = (rows ?? []).filter((a) => !a.read_at).map((a) => a.id);
    if (unread.length) await this.api.markRead(unread);
  }
}

@Component({
  selector: 'app-reporter-profile',
  imports: [FormsModule],
  template: `
    <h1>{{ lang.t('प्रोफ़ाइल', 'Profile') }}</h1>
    @if (profile(); as p) {
      <article>
        <label for="pname">{{ lang.t('नाम', 'Display name') }}</label>
        <input id="pname" maxlength="80" [(ngModel)]="p.display_name" />
        <label for="plang">{{ lang.t('पसंदीदा भाषा', 'Preferred language') }}</label>
        <select id="plang" [(ngModel)]="p.preferred_language">
          <option value="hi">हिन्दी</option>
          <option value="en">English</option>
        </select>
        <p>{{ lang.t('कवरेज क्षेत्र', 'Coverage area') }}: {{ p.coverage_area || lang.t('एडमिन ने तय नहीं किया', 'Not set by admin') }}</p>
        <button type="button" (click)="save(p)">{{ lang.t('सहेजें', 'Save') }}</button>
        <button type="button" (click)="signOut()">{{ lang.t('साइन आउट', 'Sign out') }}</button>
      </article>
    }
    <p role="status">{{ message() }}</p>
  `,
  styles: CARD,
})
export class ReporterProfileComponent implements OnInit {
  private readonly api = inject(ReporterPortalService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly lang = inject(LanguageService);
  readonly profile = signal<MyProfile | null>(null);
  readonly message = signal('');

  async ngOnInit(): Promise<void> {
    this.profile.set(await this.api.profile());
    if (!this.profile()) this.message.set(this.lang.t('लोड नहीं हो सका।', 'Could not load.'));
  }

  async save(p: MyProfile): Promise<void> {
    const ok = await this.api.saveProfile(p.display_name, p.preferred_language);
    this.message.set(ok ? this.lang.t('सहेजा गया।', 'Saved.') : this.lang.t('सहेजा नहीं जा सका।', 'Could not save.'));
  }

  async signOut(): Promise<void> {
    await this.auth.signOut();
    await this.router.navigateByUrl('/login', { replaceUrl: true });
  }
}
