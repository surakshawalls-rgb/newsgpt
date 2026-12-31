import { DatePipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AdminNewsService, ReviewFailure, ReviewFilter } from '../../../core/services/admin-news.service';
import { STORY_TOPIC_KEYS, Story, topicLabel } from '../../../core/models/story.models';

/**
 * News Management: review stories written by reporters. Approving publishes the story,
 * rejecting needs a reason the reporter will see. The database allows this only for a
 * verified admin and logs every decision in audit_logs.
 */
@Component({
  selector: 'app-admin-news',
  imports: [FormsModule, DatePipe],
  template: `
    <div class="tabs" role="tablist">
      @for (tab of tabs; track tab.value) {
        <button type="button" role="tab" [attr.aria-selected]="filter() === tab.value"
                [class.active]="filter() === tab.value" (click)="setFilter(tab.value)">{{ tab.label }}</button>
      }
    </div>

    @if (message()) {
      <p class="msg" role="status">{{ message() }}</p>
    }

    @if (stories() === null) {
      <p class="muted">{{ failed() ? 'खबरें लोड नहीं हो सकीं। reporter माइग्रेशन लागू हैं?' : 'लोड हो रहा है…' }}</p>
    } @else if (stories()!.length === 0) {
      <p class="muted">इस सूची में कोई खबर नहीं।</p>
    } @else {
      @for (story of stories(); track story.id) {
        <article class="card">
          <div class="meta">
            <strong>{{ story.author || '—' }}</strong>
            <span>{{ label(story.feed_topic) }} · {{ story.area }} · {{ story.language === 'hi' ? 'हिन्दी' : 'English' }}</span>
            <span>{{ story.submitted_at | date: 'dd MMM, HH:mm' }}</span>
          </div>
          <h2>{{ story.headline }}</h2>
          @if (story.image_url) {
            <img [src]="story.image_url" alt="" loading="lazy" />
          }
          <p class="body">{{ story.content }}</p>
          @if (story.publication_status === 'rejected' && story.rejection_reason) {
            <p class="reason">कारण: {{ story.rejection_reason }}</p>
          }

          @if (story.publication_status === 'pending_review') {
            @if (rejecting() === story.id) {
              <label [attr.for]="'reason-' + story.id">अस्वीकृति का कारण (रिपोर्टर को दिखेगा)</label>
              <textarea [id]="'reason-' + story.id" rows="3" maxlength="500"
                        [ngModel]="reason()" (ngModelChange)="reason.set($event)"></textarea>
              <div class="actions">
                <button type="button" class="danger" [disabled]="busy() || reason().trim().length < 3"
                        (click)="decide(story, 'reject')">अस्वीकार करें</button>
                <button type="button" class="ghost" (click)="rejecting.set(null)">रद्द करें</button>
              </div>
            } @else if (confirming() === story.id) {
              <div class="actions">
                <button type="button" class="ok" [disabled]="busy()" (click)="decide(story, 'approve')">पक्का: प्रकाशित करें</button>
                <button type="button" class="ghost" (click)="confirming.set(null)">रद्द करें</button>
              </div>
            } @else {
              <div class="actions">
                <button type="button" class="ok" [disabled]="busy()" (click)="confirming.set(story.id)">स्वीकृत करें</button>
                <button type="button" class="danger" [disabled]="busy()" (click)="startReject(story.id)">अस्वीकार करें</button>
              </div>
            }
          }
        </article>
      }
    }
  `,
  styles: [
    `
      .tabs{display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap}
      .tabs button{min-height:40px;padding:0 14px;border:1px solid var(--color-border);border-radius:999px;background:var(--color-surface);cursor:pointer}
      .tabs button.active{background:var(--color-brand);border-color:var(--color-brand);color:#fff}
      .card{max-width:760px;margin-bottom:14px;padding:18px;border:1px solid var(--color-border);border-radius:var(--radius-card);background:var(--color-surface);box-shadow:var(--shadow-card)}
      .meta{display:flex;flex-wrap:wrap;gap:6px 14px;color:var(--color-muted);font-size:13px}
      .meta strong{color:var(--color-ink)}
      h2{margin:8px 0;font-size:19px;line-height:1.35;overflow-wrap:anywhere}
      img{width:100%;max-height:280px;object-fit:cover;border-radius:8px}
      .body{white-space:pre-wrap;line-height:1.65;color:var(--color-ink);overflow-wrap:anywhere}
      .reason{padding:8px 10px;border-left:4px solid var(--color-danger);background:var(--color-danger-surface);color:var(--color-danger);font-size:14px}
      label{display:block;margin-top:8px;font-size:13px;font-weight:600}
      textarea{width:100%;box-sizing:border-box;margin-top:4px;padding:10px;border:1px solid var(--color-border);border-radius:var(--radius-control);font:inherit}
      .actions{display:flex;gap:10px;margin-top:10px;flex-wrap:wrap}
      .actions button{min-height:42px;padding:0 16px;border-radius:var(--radius-control);border:0;font:inherit;font-weight:700;cursor:pointer;color:#fff}
      .ok{background:var(--color-primary)}.danger{background:var(--color-danger)}
      .actions .ghost{background:var(--color-surface);color:var(--color-ink);border:1px solid var(--color-border)}
      button[disabled]{opacity:.55;cursor:not-allowed}
      .msg{max-width:760px;padding:10px 12px;border-left:4px solid var(--color-accent);background:var(--color-surface);color:var(--color-ink)}
      .muted{color:var(--color-muted)}
    `,
  ],
})
export class AdminNewsComponent implements OnInit {
  private readonly service = inject(AdminNewsService);

  readonly tabs: { value: ReviewFilter; label: string }[] = [
    { value: 'pending_review', label: 'समीक्षा हेतु' },
    { value: 'published', label: 'प्रकाशित' },
    { value: 'rejected', label: 'अस्वीकृत' },
  ];

  readonly filter = signal<ReviewFilter>('pending_review');
  readonly stories = signal<Story[] | null>(null);
  readonly failed = signal(false);
  readonly busy = signal(false);
  readonly message = signal('');
  readonly confirming = signal<string | null>(null);
  readonly rejecting = signal<string | null>(null);
  readonly reason = signal('');

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  label(key: string): string {
    return STORY_TOPIC_KEYS.some((topic) => topic === key) ? topicLabel(key, 'hi') : key;
  }

  async setFilter(value: ReviewFilter): Promise<void> {
    this.filter.set(value);
    this.message.set('');
    await this.load();
  }

  startReject(id: string): void {
    this.confirming.set(null);
    this.reason.set('');
    this.rejecting.set(id);
  }

  async decide(story: Story, decision: 'approve' | 'reject'): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      const failure = await this.service.review(story.id, decision, decision === 'reject' ? this.reason().trim() : undefined);
      this.confirming.set(null);
      this.rejecting.set(null);
      this.message.set(failure ? this.failureText(failure) : decision === 'approve' ? 'खबर प्रकाशित हो गई।' : 'खबर अस्वीकृत की गई।');
      await this.load();
    } finally {
      this.busy.set(false);
    }
  }

  private async load(): Promise<void> {
    this.stories.set(null);
    const stories = await this.service.list(this.filter());
    this.failed.set(stories === null);
    this.stories.set(stories);
  }

  private failureText(failure: ReviewFailure): string {
    switch (failure) {
      case 'not-waiting':
        return 'यह खबर अब समीक्षा में नहीं है। सूची ताज़ा की गई।';
      case 'reason':
        return 'अस्वीकृति का कारण 3 से 500 अक्षर का होना चाहिए।';
      case 'denied':
        return 'अनुमति नहीं है। फिर से साइन इन करें।';
      default:
        return 'कार्रवाई पूरी नहीं हो सकी। थोड़ी देर बाद प्रयास करें।';
    }
  }
}
