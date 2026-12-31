import { DecimalPipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AdminStats, AuthService } from '../../../core/services/auth.service';

@Component({
  selector: 'app-admin-dashboard',
  imports: [RouterLink, DecimalPipe],
  template: `
    <div class="stats">
      <article>
        <span>प्रकाशित खबरें</span>
        <strong>{{ stats() ? (stats()!.published | number) : '—' }}</strong>
      </article>
      <article [class.highlight]="(stats()?.review ?? 0) > 0">
        <span>समीक्षा हेतु</span>
        <strong>{{ stats()?.review ?? '—' }}</strong>
      </article>
      <article>
        <span>सक्रिय उपकरण</span>
        <strong>{{ stats()?.devices ?? '—' }}</strong>
      </article>
      <article [class.warn]="(stats()?.errors ?? 0) > 0">
        <span>अद्यतन त्रुटियाँ</span>
        <strong>{{ stats()?.errors ?? '—' }}</strong>
      </article>
    </div>

    <section class="studio-section">
      <div class="sec-head">
        <h2>AI न्यूज़ स्टूडियो — सीधे प्रकाशित करें</h2>
        <a routerLink="/admin/publish">खोलें →</a>
      </div>
      <div class="launch-grid">
        <a routerLink="/admin/publish" [queryParams]="{ mode: 'scan' }">
          <span class="ico">📰</span>
          <strong>अख़बार स्कैन (OCR)</strong>
          <small>कैमरा से स्कैन कर AI शीर्षक व खबर बनाएं</small>
        </a>
        <a routerLink="/admin/publish" [queryParams]="{ mode: 'image' }">
          <span class="ico">🖼</span>
          <strong>फोटो → AI खबर</strong>
          <small>पोस्टर या नोटिस अपलोड कर ड्राफ्ट तैयार करें</small>
        </a>
        <a routerLink="/admin/publish" [queryParams]="{ mode: 'screenshot' }">
          <span class="ico">📱</span>
          <strong>स्क्रीनशॉट → AI</strong>
          <small>स्क्रीनशॉट पेस्ट करें और अपने शब्द जोड़ें</small>
        </a>
        <a routerLink="/admin/publish" [queryParams]="{ mode: 'youtube' }">
          <span class="ico">▶</span>
          <strong>YouTube → ट्रांसक्रिप्ट</strong>
          <small>वीडियो लिंक से खबर व सारांश तैयार करें</small>
        </a>
      </div>
    </section>

    <div class="quick-links">
      <a class="qcard" routerLink="/admin/news">
        <strong>रिपोर्टर समीक्षा कतार</strong>
        <small>{{ stats()?.review ?? 0 }} खबरें अनुमोदन की प्रतीक्षा में →</small>
      </a>
      <a class="qcard" routerLink="/admin/team">
        <strong>टीम, प्रोफ़ाइल व पदोन्नति</strong>
        <small>सदस्य संपादित करें, सक्रिय/निष्क्रिय करें व ऑडिट लॉग देखें →</small>
      </a>
      <a class="qcard" routerLink="/admin/notifications">
        <strong>सूचना नियंत्रण (Push)</strong>
        <small>ब्रेकिंग न्यूज़ और ब्रीफ़िंग अलर्ट प्रबंधित करें →</small>
      </a>
    </div>

    @if (statsFailed()) {
      <div class="notice error">आँकड़े लोड नहीं हो सके। सुनिश्चित करें कि admin सुरक्षा माइग्रेशन लागू हो चुका है।</div>
    } @else {
      <div class="notice">आप सत्यापित (MFA) हैं। निष्क्रियता के 15 मिनट बाद आप स्वतः साइन आउट हो जाएँगे।</div>
    }
  `,
  styles: [
    `
      .stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
      .stats article{display:flex;flex-direction:column;gap:8px;padding:18px;border:1px solid var(--color-border);border-radius:var(--radius-card);background:var(--color-surface);box-shadow:var(--shadow-card)}
      .stats article.highlight{border-color:var(--color-primary)}
      .stats article.warn{border-color:#d97706}
      .stats span{color:var(--color-muted);font-size:13px;font-weight:600}
      .stats strong{font-size:28px;font-weight:800;letter-spacing:-0.02em;color:var(--color-ink)}
      .studio-section{margin-top:22px}
      .sec-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:10px}
      .sec-head h2{margin:0;font-size:17px;font-weight:800;color:var(--color-ink)}
      .sec-head a{color:var(--color-primary);font-size:13px;font-weight:700;text-decoration:none}
      .launch-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
      .launch-grid a{display:grid;gap:4px;padding:16px;border:1px solid var(--color-border);border-radius:var(--radius-card);background:var(--color-surface);color:var(--color-ink);text-decoration:none;box-shadow:var(--shadow-card);transition:transform 140ms ease,border-color 140ms ease}
      .launch-grid a:hover{border-color:var(--color-primary);transform:translateY(-2px)}
      .ico{font-size:22px;margin-bottom:4px}
      .launch-grid strong{font-size:14.5px;font-weight:800}
      .launch-grid small{font-size:12px;color:var(--color-muted);line-height:1.45}
      .quick-links{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:14px}
      .qcard{display:grid;gap:3px;padding:16px 18px;border:1px solid var(--color-border);border-radius:var(--radius-card);background:var(--color-surface);color:var(--color-ink);text-decoration:none}
      .qcard:hover{border-color:var(--color-primary)}
      .qcard strong{font-size:15px}
      .qcard small{color:var(--color-muted);font-size:12.5px}
      .notice{margin-top:18px;padding:13px 16px;border-left:4px solid var(--color-primary);border-radius:10px;background:var(--color-surface);color:var(--color-muted);font-size:13px}
      .notice.error{border-left-color:var(--color-danger);color:var(--color-danger)}
      @media(max-width:960px){.stats,.launch-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
      @media(max-width:600px){.quick-links{grid-template-columns:1fr}}
    `,
  ],
})
export class AdminDashboardComponent implements OnInit {
  private readonly auth = inject(AuthService);

  readonly stats = signal<AdminStats | null>(null);
  readonly statsFailed = signal(false);

  async ngOnInit(): Promise<void> {
    const stats = await this.auth.loadStats();
    this.stats.set(stats);
    this.statsFailed.set(stats === null);
  }
}
