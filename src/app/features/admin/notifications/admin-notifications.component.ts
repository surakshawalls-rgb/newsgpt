import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { AuthService, NotificationOverview } from '../../../core/services/auth.service';

const STATUS_LABELS: Record<string, string> = {
  sent: 'भेजी गईं',
  scheduled: 'प्रतीक्षा में',
  sending: 'भेजी जा रही हैं',
  failed: 'विफल',
  skipped: 'छोड़ी गईं',
};
const STATUS_ORDER = ['sent', 'scheduled', 'sending', 'failed', 'skipped'];

@Component({
  selector: 'app-admin-notifications',
  imports: [DatePipe],
  template: `
    @if (loadFailed()) {
      <div class="notice error">
        सूचना जानकारी लोड नहीं हो सकी। जाँचें कि <code>202612160001_notification_control.sql</code>
        Supabase में चलाई जा चुकी है।
        <button type="button" (click)="load()">दोबारा कोशिश करें</button>
      </div>
    } @else if (overview(); as o) {
      <article class="card switch" [class.on]="o.enabled">
        <div class="info">
          <span class="badge">{{ o.enabled ? 'चालू' : 'रुकी हुई' }}</span>
          <h2>{{ o.enabled ? 'सूचनाएँ चालू हैं' : 'सूचनाएँ सभी के लिए रुकी हुई हैं' }}</h2>
          <p>
            @if (o.enabled) {
              पाठकों से सूचनाओं की अनुमति माँगी जाएगी और उन्हें खबरें भेजी जाएँगी।
              रोकने पर सभी उपकरणों पर सूचनाएँ अपने-आप बंद हो जाएँगी (ऐप को पता चलने में कुछ मिनट लग सकते हैं)।
            } @else {
              पाठकों से अनुमति नहीं माँगी जा रही और कोई सूचना नहीं भेजी जा रही।
              चालू करने पर ऐप पाठकों से अनुमति माँगेगा।
            }
          </p>
          @if (o.updated_at) {
            <small>पिछला बदलाव: {{ o.updated_at | date: 'dd MMM y, h:mm a' }}</small>
          }
        </div>

        @if (!confirming()) {
          <button type="button" class="toggle" [disabled]="saving()" (click)="onToggle(o.enabled)">
            {{ o.enabled ? 'सूचनाएँ रोकें' : 'सूचनाएँ चालू करें' }}
          </button>
        } @else {
          <div class="confirm">
            <span>सभी पाठकों के लिए सूचनाएँ रोकें?</span>
            <button type="button" class="danger" [disabled]="saving()" (click)="apply(false)">हाँ, रोकें</button>
            <button type="button" class="ghost" [disabled]="saving()" (click)="confirming.set(false)">रद्द करें</button>
          </div>
        }
      </article>

      @if (actionError()) {
        <div class="notice error">बदलाव सहेजा नहीं जा सका। इंटरनेट जाँचें और दोबारा कोशिश करें।</div>
      }

      <h3>पिछले 7 दिन</h3>
      <div class="stats">
        @for (s of statusRows(o); track s.key) {
          <article [class.bad]="s.key === 'failed' && s.count > 0">
            <span>{{ s.label }}</span><strong>{{ s.count }}</strong>
          </article>
        }
      </div>

      <div class="row-head">
        <h3>हाल की सूचनाएँ</h3>
        <button type="button" class="ghost" (click)="load()">रीफ़्रेश</button>
      </div>
      @if (o.recent.length === 0) {
        <div class="notice">अभी कोई सूचना कतार में नहीं है।</div>
      } @else {
        <div class="table">
          @for (n of o.recent; track n.id) {
            <div class="item">
              <div class="main">
                <strong>{{ n.title || '(शीर्षक नहीं)' }}</strong>
                <small>
                  {{ n.type }} · {{ n.language === 'en' ? 'English' : 'हिन्दी' }} ·
                  {{ n.created_at | date: 'dd MMM, h:mm a' }}
                </small>
                @if (n.last_error) {
                  <small class="err">{{ n.last_error }}</small>
                }
              </div>
              <span class="pill" [attr.data-status]="n.status">{{ label(n.status) }}</span>
            </div>
          }
        </div>
      }
    } @else {
      <div class="notice">लोड हो रहा है…</div>
    }
  `,
  styles: [
    `
      .card{padding:22px;border:1px solid var(--color-border);border-radius:var(--radius-card);background:var(--color-surface);box-shadow:var(--shadow-card);display:flex;justify-content:space-between;align-items:center;gap:20px;flex-wrap:wrap}
      .card.on{border-color:#20c997}
      .info{flex:1;min-width:240px}
      .info h2{margin:8px 0 6px;font-size:20px}
      .info p{margin:0 0 8px;color:var(--color-muted);line-height:1.5}
      .info small{color:var(--color-muted)}
      .badge{display:inline-block;padding:3px 10px;border-radius:999px;background:#fdecea;color:#b3261e;font-size:12px;font-weight:600}
      .on .badge{background:#e3f8f0;color:#0b7a58}
      button{min-height:44px;padding:0 18px;border:0;border-radius:var(--radius-control);cursor:pointer;font:inherit;font-weight:700}
      button:disabled{opacity:.6;cursor:default}
      .toggle{background:var(--color-primary);color:white}
      .on .toggle{background:#fff;color:#b3261e;border:1px solid #b3261e}
      .danger{background:var(--color-danger);color:white}
      .ghost{background:transparent;border:1px solid var(--color-border);color:var(--color-ink)}
      .confirm{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
      h3{margin:26px 0 10px}
      .row-head{display:flex;justify-content:space-between;align-items:center}
      .stats{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px}
      .stats article{display:flex;flex-direction:column;gap:10px;padding:16px;border:1px solid var(--color-border);border-radius:var(--radius-control);background:var(--color-surface)}
      .stats article.bad{border-color:#b3261e}
      .stats span{color:var(--color-muted);font-size:14px}
      .stats strong{font-size:26px}
      .table{display:flex;flex-direction:column;border:1px solid var(--color-border);border-radius:var(--radius-control);background:var(--color-surface);overflow:hidden}
      .item{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px 16px;border-bottom:1px solid var(--color-border)}
      .item:last-child{border-bottom:0}
      .main{display:flex;flex-direction:column;gap:3px;min-width:0}
      .main small{color:var(--color-muted)}
      .main .err{color:var(--color-danger);word-break:break-word}
      .pill{padding:3px 10px;border-radius:999px;background:#eef3f1;color:#38504a;font-size:12px;white-space:nowrap}
      .pill[data-status='sent']{background:#e3f8f0;color:#0b7a58}
      .pill[data-status='failed']{background:#fdecea;color:#b3261e}
      .notice{padding:16px;border-left:4px solid var(--color-accent);border-radius:var(--radius-control);background:var(--color-surface);color:var(--color-muted)}
      .notice.error{border-left-color:var(--color-danger);color:var(--color-danger);display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-top:12px}
      @media(max-width:700px){.stats{grid-template-columns:repeat(2,minmax(0,1fr))}}
    `,
  ],
})
export class AdminNotificationsComponent implements OnInit {
  private readonly auth = inject(AuthService);

  readonly overview = signal<NotificationOverview | null>(null);
  readonly loadFailed = signal(false);
  readonly saving = signal(false);
  readonly confirming = signal(false);
  readonly actionError = signal(false);

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    const data = await this.auth.loadNotificationOverview();
    this.overview.set(data);
    this.loadFailed.set(data === null);
  }

  label(status: string): string {
    return STATUS_LABELS[status] ?? status;
  }

  statusRows(o: NotificationOverview): { key: string; label: string; count: number }[] {
    return STATUS_ORDER.map((key) => ({
      key,
      label: STATUS_LABELS[key],
      count: o.counts[key] ?? 0,
    }));
  }

  onToggle(currentlyOn: boolean): void {
    this.actionError.set(false);
    if (currentlyOn) this.confirming.set(true); // pausing affects every reader: ask first
    else void this.apply(true);
  }

  async apply(allow: boolean): Promise<void> {
    this.saving.set(true);
    this.actionError.set(false);
    const ok = await this.auth.setNotificationsAllowed(allow);
    this.saving.set(false);
    this.confirming.set(false);
    if (!ok) {
      this.actionError.set(true);
      return;
    }
    await this.load();
  }
}