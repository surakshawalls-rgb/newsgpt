import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Story, statusLabel } from '../../core/models/story.models';
import { LanguageService } from '../../core/services/language.service';
import { ReporterService } from '../../core/services/reporter.service';

@Component({
  selector: 'app-reporter-alerts',
  imports: [RouterLink, DatePipe],
  template: `
    <div class="wrap">
      <h1>{{ lang.t('रिपोर्टर अलर्ट व सूचनाएँ', 'Reporter Alerts') }}</h1>
      <p class="sub">{{ lang.t('अस्वीकृति के कारण, प्रकाशन स्थिति और संपादकीय टिप्पणियाँ।', 'Rejection reasons, publication updates, and editorial status notices.') }}</p>

      @if (loading()) {
        <p class="muted">{{ lang.t('लोड हो रहा है…', 'Loading…') }}</p>
      } @else if (alerts().length === 0) {
        <div class="empty">
          <strong>{{ lang.t('कोई नया अलर्ट नहीं', 'All caught up') }}</strong>
          <p class="muted">{{ lang.t('आपकी खबरों की समीक्षा या प्रकाशन होते ही सूचना यहाँ दिखेगी।', 'Updates appear here when your stories are reviewed or published.') }}</p>
        </div>
      } @else {
        <div class="list">
          @for (item of alerts(); track item.id) {
            <article class="card" [class]="'card ' + item.publication_status">
              <div class="top">
                <span class="chip" [class]="'chip ' + item.publication_status">{{ statusLabel(item.publication_status, lang.language()) }}</span>
                <small>{{ (item.reviewed_at || item.updated_at) | date: 'dd MMM, HH:mm' }}</small>
              </div>
              <h2>{{ item.headline }}</h2>
              @if (item.publication_status === 'rejected' && item.rejection_reason) {
                <p class="reason"><strong>{{ lang.t('सुधार हेतु टिप्पणी:', 'Editor note:') }}</strong> {{ item.rejection_reason }}</p>
                <a class="action-link" [routerLink]="['/reporter/publish', item.id]">{{ lang.t('सुधारकर फिर भेजें →', 'Edit & resubmit →') }}</a>
              } @else if (item.publication_status === 'published') {
                <p class="ok-note">{{ lang.t('✓ आपकी यह खबर प्रकाशित हो चुकी है।', '✓ This story is live.') }}</p>
              } @else {
                <p class="muted">{{ lang.t('संपादक की समीक्षा की प्रतीक्षा में है।', 'Waiting for editor review.') }}</p>
              }
            </article>
          }
        </div>
      }
    </div>
  `,
  styles: [
    `
      .wrap{max-width:780px;display:grid;gap:12px}
      h1{margin:0;font-size:24px;font-weight:800;color:var(--color-ink)}
      .sub,.muted{margin:0;color:var(--color-muted);font-size:13.5px}
      .list{display:grid;gap:10px}
      .card{padding:15px 16px;border:1px solid var(--color-border);border-left:4px solid var(--color-border);border-radius:var(--radius-card);background:var(--color-surface);box-shadow:var(--shadow-card);display:grid;gap:6px}
      .card.rejected{border-left-color:var(--color-danger)}
      .card.published{border-left-color:#10b981}
      .card.pending_review{border-left-color:#d97706}
      .top{display:flex;justify-content:space-between;align-items:center;gap:8px}
      h2{margin:0;font-size:16px;font-weight:700;color:var(--color-ink)}
      .chip{padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700;background:var(--color-surface-elevated)}
      .chip.rejected{background:var(--color-danger-surface);color:var(--color-danger)}
      .chip.published{background:#ecfdf5;color:#047857}
      .chip.pending_review{background:#fef3c7;color:#92400e}
      .reason{margin:0;font-size:13.5px;color:var(--color-danger)}
      .ok-note{margin:0;font-size:13px;color:#047857;font-weight:600}
      .action-link{color:var(--color-primary);font-size:13px;font-weight:700;text-decoration:none}
      .empty{padding:36px 20px;text-align:center;border:1px dashed var(--color-border);border-radius:var(--radius-card);background:var(--color-surface)}
    `,
  ],
})
export class ReporterAlertsComponent implements OnInit {
  private readonly reporter = inject(ReporterService);
  readonly lang = inject(LanguageService);
  readonly stories = signal<Story[]>([]);
  readonly loading = signal(true);
  readonly statusLabel = statusLabel;

  readonly alerts = computed(() =>
    this.stories().filter((s) => s.publication_status !== 'draft'),
  );

  async ngOnInit(): Promise<void> {
    const list = await this.reporter.myStories();
    if (list) this.stories.set(list);
    this.loading.set(false);
  }
}
