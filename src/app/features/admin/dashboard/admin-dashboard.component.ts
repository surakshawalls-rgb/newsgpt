import { Component, OnInit, inject, signal } from '@angular/core';
import { AdminStats, AuthService } from '../../../core/services/auth.service';
import { ReporterAdminService } from '../../../core/services/reporter-admin.service';

@Component({
  selector: 'app-admin-dashboard',
  template: `
    <div class="stats">
      <article><span>प्रकाशित खबरें</span><strong>{{ stats()?.published ?? '—' }}</strong></article>
      <article><span>समीक्षा हेतु</span><strong>{{ stats()?.review ?? '—' }}</strong></article>
      <article><span>सक्रिय उपकरण</span><strong>{{ stats()?.devices ?? '—' }}</strong></article>
      <article><span>अद्यतन त्रुटियाँ</span><strong>{{ stats()?.errors ?? '—' }}</strong></article>
      <article><span>लंबित रिपोर्टर</span><strong>{{ pending() ?? '—' }}</strong></article>
    </div>
    @if (statsFailed()) {
      <div class="notice">आँकड़े लोड नहीं हो सके। सुनिश्चित करें कि admin सुरक्षा माइग्रेशन लागू हो चुका है।</div>
    } @else {
      <div class="notice">आप सत्यापित हैं। निष्क्रियता के 15 मिनट बाद आप स्वतः साइन आउट हो जाएँगे।</div>
    }
  `,
  styles: [
    `
      .stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
      .stats article{display:flex;flex-direction:column;gap:12px;padding:18px;border:1px solid var(--color-border);border-radius:var(--radius-card);background:var(--color-surface);box-shadow:var(--shadow-card)}
      .stats span{color:var(--color-muted)}
      .stats strong{font-size:28px}
      .notice{margin-top:18px;padding:16px;border-left:4px solid var(--color-accent);border-radius:var(--radius-control);background:var(--color-surface);color:var(--color-muted)}
      @media(max-width:700px){.stats{grid-template-columns:repeat(2,minmax(0,1fr))}}
    `,
  ],
})
export class AdminDashboardComponent implements OnInit {
  private readonly auth = inject(AuthService);

  readonly stats = signal<AdminStats | null>(null);
  readonly statsFailed = signal(false);
  private readonly reporters = inject(ReporterAdminService);
  readonly pending = signal<number | null>(null);

  async ngOnInit(): Promise<void> {
    const stats = await this.auth.loadStats();
    this.stats.set(stats);
    this.statsFailed.set(stats === null);
    const rows = await this.reporters.list();
    this.pending.set(rows?.filter((r) => r.status === 'pending').length ?? null);
  }
}