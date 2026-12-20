import { DatePipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LanguageService } from '../../core/services/language.service';
import { ReporterService } from '../../core/services/reporter.service';
import { Story, isEditable, statusLabel, topicLabel } from '../../core/models/story.models';

/** The reporter's own stories with their status. Row level security returns only their own. */
@Component({
  selector: 'app-reporter-stories',
  imports: [RouterLink, DatePipe],
  template: `
    <div class="wrap">
      <div class="top">
        <h1>{{ lang.t('मेरी खबरें', 'My stories') }}</h1>
        <a class="new" routerLink="/reporter/publish">{{ lang.t('+ नई खबर', '+ New story') }}</a>
      </div>

      @if (stories() === null) {
        <p class="muted">{{ failed() ? lang.t('खबरें लोड नहीं हो सकीं।', 'Stories could not be loaded.') : lang.t('लोड हो रहा है…', 'Loading…') }}</p>
      } @else if (stories()!.length === 0) {
        <p class="muted">{{ lang.t('अभी कोई खबर नहीं। पहली खबर लिखें।', 'No stories yet. Write your first one.') }}</p>
      } @else {
        @for (story of stories(); track story.id) {
          <article class="card">
            <div class="line">
              <span class="chip" [class]="'chip ' + story.publication_status">{{ statusLabel(story.publication_status, lang.language()) }}</span>
              <small>{{ topicLabel(story.feed_topic, lang.language()) }} · {{ story.area }} · {{ story.updated_at | date: 'dd MMM, HH:mm' }}</small>
            </div>
            <h2>{{ story.headline }}</h2>
            @if (story.publication_status === 'rejected' && story.rejection_reason) {
              <p class="reason"><strong>{{ lang.t('कारण:', 'Reason:') }}</strong> {{ story.rejection_reason }}</p>
            }
            @if (editable(story)) {
              <a class="edit" [routerLink]="['/reporter/publish', story.id]">{{ lang.t('संपादित करें', 'Edit') }}</a>
            }
          </article>
        }
      }
    </div>
  `,
  styles: [
    `
      .wrap{max-width:720px}
      .top{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px}
      h1{margin:0;font-size:22px;color:#102a23}
      .new{display:inline-flex;min-height:42px;align-items:center;padding:0 14px;border-radius:var(--radius-control);background:var(--color-primary);color:#fff;text-decoration:none;font-size:14px;font-weight:700}
      .card{margin-bottom:12px;padding:16px;border:1px solid var(--color-border);border-radius:var(--radius-card);background:var(--color-surface);box-shadow:var(--shadow-card)}
      .line{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
      small{color:#6c7d78}
      .chip{padding:3px 9px;border-radius:999px;font-size:12px;background:#e6ecea;color:#33433e}
      .chip.pending_review{background:#fff3cd;color:#7a5b00}
      .chip.published{background:#d3f4e5;color:#0d5c44}
      .chip.rejected{background:#fdeeee;color:#8a1f1f}
      h2{margin:8px 0;font-size:17px;line-height:1.35;overflow-wrap:anywhere}
      .reason{margin:6px 0;padding:8px 10px;border-left:4px solid #d64545;background:#fdeeee;color:#8a1f1f;font-size:14px}
      .edit{color:var(--color-primary);font-size:14px}
      .muted{color:#6c7d78}
    `,
  ],
})
export class ReporterStoriesComponent implements OnInit {
  private readonly reporter = inject(ReporterService);
  readonly lang = inject(LanguageService);

  readonly stories = signal<Story[] | null>(null);
  readonly failed = signal(false);

  readonly statusLabel = statusLabel;
  readonly topicLabel = topicLabel;
  editable(story: Story): boolean {
    return isEditable(story.publication_status);
  }

  async ngOnInit(): Promise<void> {
    const stories = await this.reporter.myStories();
    this.failed.set(stories === null);
    this.stories.set(stories);
  }
}
