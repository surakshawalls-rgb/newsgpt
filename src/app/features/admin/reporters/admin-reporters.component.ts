import { Component, OnInit, inject, signal } from '@angular/core';
import { ReporterAdminService, ReporterRow, TrialRow, VerificationRow } from '../../../core/services/reporter-admin.service';
import { VerificationCardComponent } from './verification-card.component';

@Component({
  selector: 'app-admin-reporters',
  imports: [VerificationCardComponent],
  template: `
    @if (message()) { <p role="status">{{ message() }}</p> }
    <h2>सत्यापन आवेदन ({{ applications().length }})</h2>
    @for (v of applications(); track v.user_id) {
      <app-verification-card [row]="v" (decided)="decided($event)" />
    } @empty {
      <p>कोई नया आवेदन नहीं।</p>
    }
    @if (rows() === null) {
      <p>लोड हो रहा है…</p>
    } @else {
      @for (group of groups; track group.status) {
        <h2>{{ group.label }}</h2>
        @for (r of of(group.status); track r.user_id) {
          <article>
            <strong>{{ r.name }}</strong>
            <small>{{ r.email }}{{ r.confirmed ? '' : ' · ईमेल पुष्टि बाकी' }}</small>
            @if (trialOf(r.user_id); as t) {
              <small>ट्रायल: {{ t.lifted ? 'सीमा हटाई गई' : t.active ? t.approved + '/' + t.approved_needed + ' स्वीकृत · ' + t.waiting + '/' + t.max_waiting + ' प्रतीक्षा में' : 'सीमा हट चुकी' }}</small>
            }
            <div>
              <input #area [value]="r.area ?? ''" maxlength="80" placeholder="ज़िला" aria-label="कवरेज क्षेत्र" />
              <button type="button" [disabled]="busy()" (click)="act(r, 'set_area', area.value)">क्षेत्र सहेजें</button>
              @if (r.status === 'pending') {
                <small>स्वीकृति ऊपर के सत्यापन आवेदन से होती है।</small>
              }
              @if (r.status === 'approved' && trialOf(r.user_id); as t) {
                <button type="button" [disabled]="busy()" (click)="lift(r, !t.lifted)">{{ t.lifted ? 'सीमा वापस लगाएँ' : 'ट्रायल सीमा हटाएँ' }}</button>
              }
              @if (r.status === 'suspended') {
                <button type="button" [disabled]="busy()" (click)="act(r, 'reinstate')">बहाल करें</button>
              } @else {
                <button type="button" [disabled]="busy()" (click)="act(r, 'suspend')">निलंबित करें</button>
              }
            </div>
          </article>
        } @empty {
          <p>कोई नहीं।</p>
        }
      }
    }
  `,
  styles: [`
    article{display:flex;flex-direction:column;gap:8px;padding:14px;margin-bottom:10px;border:1px solid var(--color-border);border-radius:var(--radius-card);background:var(--color-surface)}
    div{display:flex;flex-wrap:wrap;gap:8px}
    input,button{min-height:40px;padding:0 12px;border:1px solid var(--color-border);border-radius:var(--radius-control)}
  `],
})
export class AdminReportersComponent implements OnInit {
  private readonly api = inject(ReporterAdminService);
  readonly rows = signal<ReporterRow[] | null>(null);
  readonly trials = signal<Record<string, TrialRow>>({});
  readonly applications = signal<VerificationRow[]>([]);
  readonly busy = signal(false);
  readonly message = signal('');
  readonly groups = [
    { status: 'pending', label: 'लंबित' },
    { status: 'approved', label: 'स्वीकृत' },
    { status: 'suspended', label: 'निलंबित' },
  ];

  ngOnInit(): Promise<void> {
    return this.load();
  }

  of(status: string): ReporterRow[] {
    return (this.rows() ?? []).filter((r) => r.status === status);
  }

  async act(r: ReporterRow, action: string, area: string | null = null): Promise<void> {
    this.busy.set(true);
    const ok = await this.api.manage(r.user_id, action, area);
    this.message.set(ok ? 'सहेजा गया।' : 'काम पूरा नहीं हुआ।');
    await this.load();
    this.busy.set(false);
  }

  trialOf(userId: string): TrialRow | undefined {
    return this.trials()[userId];
  }

  async lift(r: ReporterRow, lifted: boolean): Promise<void> {
    this.busy.set(true);
    const ok = await this.api.setTrialLifted(r.user_id, lifted);
    this.message.set(ok ? 'सहेजा गया।' : 'काम पूरा नहीं हुआ।');
    await this.load();
    this.busy.set(false);
  }

  async decided(event: { cleaned: boolean }): Promise<void> {
    this.message.set(
      event.cleaned ? 'फ़ैसला सहेजा गया और दस्तावेज़ मिटा दिए गए।' : 'फ़ैसला सहेजा गया, पर कुछ दस्तावेज़ Storage से हाथ से मिटाने होंगे।',
    );
    await this.load();
  }

  private async load(): Promise<void> {
    this.applications.set((await this.api.listVerifications()) ?? []);
    const trialRows = await this.api.trials();
    this.trials.set(Object.fromEntries((trialRows ?? []).map((t) => [t.user_id, t])));
    const rows = await this.api.list();
    if (rows) this.rows.set(rows);
    else this.message.set('सूची लोड नहीं हो सकी। माइग्रेशन लागू करें।');
  }
}
