import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { appConfig } from '../../core/config/app.config';
import { LanguageService } from '../../core/services/language.service';
import { topicLabel } from '../../core/models/story.models';

interface PublicStory {
  headline: string;
  content: string | null;
  summary: string | null;
  image_url: string | null;
  author: string | null;
  area: string | null;
  feed_topic: string;
  language: 'hi' | 'en';
  published_at: string | null;
  original_published_at: string | null;
  origin?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Full page for an approved story written inside NewsGPT (reporter / admin). */
@Component({
  selector: 'app-story',
  imports: [DatePipe, RouterLink],
  template: `
    <main class="story-page">
      <a class="back" routerLink="/">← {{ lang.t('फ़ीड पर लौटें', 'Back to feed') }}</a>
      @if (state() === 'loading') {
        <p class="note" role="status">{{ lang.t('खबर लोड हो रही है…', 'Loading story…') }}</p>
      } @else if (state() === 'missing') {
        <p class="note">{{ lang.t('यह खबर उपलब्ध नहीं है।', 'This story is not available.') }}</p>
      } @else if (state() === 'error') {
        <p class="note" role="alert">
          {{ lang.t('खबर लोड नहीं हो सकी। कृपया फिर प्रयास करें।', 'The story could not be loaded. Please try again.') }}
        </p>
      } @else if (story(); as s) {
        <article>
          <p class="meta">
            <span class="topic">{{ topic(s) }}</span>
            @if (s.origin === 'reporter') { <strong>· {{ lang.t('रिपोर्टर', 'Reporter') }}</strong> }
            @if (s.area) { <span>· {{ s.area }}</span> }
            @if (s.author) { <span>· {{ s.author }}</span> }
            <span>
              ·
              {{ s.original_published_at || s.published_at | date: 'dd MMM yyyy, HH:mm':'+0530':(s.language === 'hi' ? 'hi-IN' : 'en-IN') }}
            </span>
          </p>
          <h1>{{ s.headline }}</h1>
          @if (s.image_url) {
            <img [src]="s.image_url" [alt]="s.headline" decoding="async" />
          }
          <div class="body">{{ s.content || s.summary }}</div>
        </article>
      }
    </main>
  `,
  styles: `
    .story-page { max-width: 760px; margin: 0 auto; padding: 24px 18px 100px; }
    .back { color: #087f5b; font-weight: 700; text-decoration: none; }
    .note { margin-top: 24px; padding: 24px; background: white; border-radius: 12px; color: #526e68; }
    article { margin-top: 16px; padding: 22px; background: white; border: 1px solid #e1e8e5; border-radius: 14px; }
    .meta { margin: 0; color: #526e68; font-size: 0.9rem; }
    .topic { color: #087f5b; font-weight: 700; }
    h1 { margin: 10px 0 16px; line-height: 1.35; }
    img { display: block; width: 100%; max-height: 420px; object-fit: cover; border-radius: 10px; margin-bottom: 16px; }
    .body { white-space: pre-line; line-height: 1.9; font-size: 1.05rem; overflow-wrap: anywhere; }
  `,
})
export class StoryComponent {
  private readonly http = inject(HttpClient);
  readonly lang = inject(LanguageService);
  readonly story = signal<PublicStory | null>(null);
  readonly state = signal<'loading' | 'ready' | 'missing' | 'error'>('loading');

  constructor() {
    const id = inject(ActivatedRoute).snapshot.paramMap.get('id') ?? '';
    if (!UUID.test(id)) {
      this.state.set('missing');
      return;
    }

    const params = new HttpParams()
      .set(
        'select',
        'headline,content,summary,image_url,author,area,feed_topic,language,published_at,original_published_at,origin',
      )
      .set('id', `eq.${id}`)
      .set('publication_status', 'eq.published')
      .set('origin', 'in.(reporter,admin)')
      .set('limit', '1');
    this.http
      .get<PublicStory[]>(`${appConfig.supabaseUrl}/rest/v1/news_articles`, {
        headers: new HttpHeaders({ apikey: appConfig.supabasePublishableKey }),
        params,
      })
      .subscribe({
        next: (rows) => {
          this.story.set(rows[0] ?? null);
          this.state.set(rows[0] ? 'ready' : 'missing');
          if (rows[0]?.origin === 'reporter') this.countView(id);
        },
        error: () => this.state.set('error'),
      });
  }

  /** Counts one view per device per day; the database removes repeats. Never blocks the page. */
  private countView(id: string): void {
    if (typeof window === 'undefined') return;
    try {
      const device = localStorage.getItem('newsgpt-device') ?? crypto.randomUUID();
      localStorage.setItem('newsgpt-device', device);
      this.http
        .post(
          `${appConfig.supabaseUrl}/rest/v1/rpc/record_story_view`,
          { p_article_id: id, p_device: device },
          { headers: new HttpHeaders({ apikey: appConfig.supabasePublishableKey }) },
        )
        .subscribe({ error: () => undefined });
    } catch {
      // Storage or crypto unavailable: skip counting.
    }
  }

  topic(story: PublicStory): string {
    return topicLabel(story.feed_topic, this.lang.language());
  }
}