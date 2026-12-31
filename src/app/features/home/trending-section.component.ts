import { DatePipe } from '@angular/common';
import { Component, computed, inject, input } from '@angular/core';
import { NewsArticle } from '../../core/models/news.models';
import { LanguageService } from '../../core/services/language.service';

const MAX_TRENDING = 5;
const WINDOW_MS = 48 * 60 * 60 * 1000;
// Words too common in headlines to show that two of them are about the same story.
const COMMON_WORDS = new Set(
  (
    'the a an of to in on for and or is are was with at by from as after over says new news ' +
    'today live update updates india uttar pradesh ' +
    'का की के को में से पर ने और या है हैं था थे लिए बाद साथ भी नहीं एक यह वह हुआ हुई हुए ' +
    'किया गया गई गए कर करने होगा समाचार खबर आज भारत उत्तर प्रदेश लाइव'
  ).split(' '),
);

export interface TrendingStory {
  article: NewsArticle;
  sources: number;
  breaking: boolean;
}

function words(headline: string): Set<string> {
  // Google News titles end with " - Publisher", which is not part of the story.
  const title = headline.replace(/\s[-|–—]\s[^-|–—]+$/u, '');
  return new Set(
    title
      .normalize('NFD')
      // Treat common Hindi spelling variants as the same: nukta, chandrabindu, half nasals.
      .replace(/\u093C/g, '')
      .replace(/\u0901/g, '\u0902')
      .replace(/[ङञणनम]\u094D(?=[क-ह])/g, '\u0902')
      .normalize('NFC')
      .toLowerCase()
      // \p{M} keeps Hindi vowel signs attached to their words.
      .split(/[^\p{L}\p{M}\p{N}]+/u)
      .filter((word) => word.length > 1 && !COMMON_WORDS.has(word))
      // Hindi plural endings: "स्कूलों" and "स्कूल" are the same word.
      .map((word) => word.replace(/(?<=[\p{L}\p{M}]{2})(ों|ें|ओं|एं)$/u, '')),
  );
}

function sameStory(a: Set<string>, b: Set<string>): boolean {
  let shared = 0;
  for (const word of a) if (b.has(word)) shared++;
  return shared >= 3 && shared / Math.min(a.size, b.size) >= 0.4;
}

/**
 * Breaking stories and stories reported by several publishers come first.
 * The latest stories fill the remaining places, so every page has the section.
 */
export function findTrending(articles: NewsArticle[]): TrendingStory[] {
  const sorted = articles
    .map((article) => ({ article, time: Date.parse(article.publishedAt) || 0 }))
    .sort((a, b) => b.time - a.time || a.article.id.localeCompare(b.article.id));
  const newest = sorted[0]?.time ?? 0;

  const groups: {
    article: NewsArticle;
    time: number;
    words: Set<string>;
    sources: Set<string>;
    breaking: boolean;
  }[] = [];

  for (const { article, time } of sorted) {
    if (newest - time > WINDOW_MS) continue;
    const tokens = words(article.headline);
    const group = groups.find((candidate) => sameStory(candidate.words, tokens));
    if (group) {
      group.sources.add(article.source);
      group.breaking ||= !!article.breaking;
    } else {
      groups.push({
        article,
        time,
        words: tokens,
        sources: new Set([article.source]),
        breaking: !!article.breaking,
      });
    }
  }

  return groups
    .sort(
      (a, b) =>
        Number(b.breaking) - Number(a.breaking) ||
        b.sources.size - a.sources.size ||
        b.time - a.time,
    )
    .slice(0, MAX_TRENDING)
    .map(({ article, sources, breaking }) => ({ article, sources: sources.size, breaking }));
}

@Component({
  selector: 'app-trending',
  imports: [DatePipe],
  template: `
    @if (stories().length > 0) {
      <details>
        <summary>
          <span class="icon-wrap" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
              <path d="M2 17l7-7 4 4 9-10m-7 0h7v7"/>
            </svg>
          </span>
          <span class="title">
            {{ hasTrending() ? lang.t('ट्रेंडिंग खबरें', 'Trending news') : lang.t('ताज़ा सुर्खियां', 'Latest headlines') }}
          </span>
          <span class="count">{{ stories().length }}</span>
        </summary>
        <ol>
          @for (story of stories(); track story.article.id) {
            <li>
              <a [href]="story.article.sourceUrl" target="_blank" rel="noopener noreferrer">
                <span class="rank" aria-hidden="true">{{ $index + 1 }}</span>
                <h3>{{ story.article.headline }}</h3>
                <div class="meta-line">
                  <time [attr.datetime]="story.article.publishedAt">
                    {{
                      story.article.publishedAt
                        | date
                          : 'dd MMM, h:mm a'
                          : '+0530'
                          : (lang.language() === 'hi' ? 'hi-IN' : 'en-IN')
                    }}
                  </time>
                  @if (story.breaking) {
                    <strong class="breaking">{{ lang.t('ब्रेकिंग', 'Breaking') }}</strong>
                  } @else if (story.sources > 1) {
                    <small class="multi">{{ story.sources }} {{ lang.t('स्रोतों पर', 'sources') }}</small>
                  } @else {
                    <small>{{ lang.t('ताज़ा', 'Latest') }}</small>
                  }
                </div>
              </a>
            </li>
          }
        </ol>
      </details>
    }
  `,
  styles: `
    :host { display: block; max-width: var(--reading-width); margin: 22px auto 0; }
    details {
      background: var(--color-surface);
      border: 1px solid var(--color-border);
      border-radius: var(--radius-card);
      box-shadow: var(--shadow-card);
      overflow: hidden;
    }
    summary {
      display: flex; align-items: center; gap: 12px; padding: 15px 18px;
      cursor: pointer; font-weight: 700; color: var(--color-ink);
      list-style: none; user-select: none;
    }
    summary::-webkit-details-marker { display: none; }
    summary::after {
      content: ''; width: 8px; height: 8px; margin-left: auto;
      border: solid var(--color-muted); border-width: 0 2px 2px 0;
      transform: rotate(45deg); transition: transform 150ms ease;
    }
    details[open] summary::after { transform: rotate(225deg); }
    .icon-wrap {
      width: 32px; height: 32px; border-radius: 10px;
      display: grid; place-items: center;
      background: var(--color-tint); color: var(--color-primary);
    }
    .count {
      background: var(--color-ai-soft); color: var(--color-ai);
      font-size: 12px; font-weight: 800; padding: 2px 9px; border-radius: 999px;
    }
    ol { margin: 0; padding: 0 18px 4px; list-style: none; }
    a {
      display: grid; grid-template-columns: 28px minmax(0, 1fr); gap: 4px 12px;
      padding: 14px 0; border-top: 1px solid var(--color-border);
      text-decoration: none; color: inherit; align-items: start;
    }
    a:hover h3 { color: var(--color-primary); }
    .rank {
      grid-row: 1 / 3; width: 26px; height: 26px; border-radius: 8px;
      display: grid; place-items: center; font-size: 12px; font-weight: 800;
      background: var(--color-surface-elevated); color: var(--color-primary);
      border: 1px solid var(--color-border);
    }
    h3 { margin: 0; font-size: 15px; line-height: 1.5; color: var(--color-ink); overflow-wrap: anywhere; }
    .meta-line { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    time, small { color: var(--color-muted); font-size: 12px; }
    .multi { color: var(--color-primary); font-weight: 700; }
    .breaking { color: var(--color-danger); font-size: 12px; font-weight: 800; }
  `,
})
export class TrendingSectionComponent {
  readonly articles = input<NewsArticle[]>([]);
  readonly lang = inject(LanguageService);
  readonly stories = computed(() => findTrending(this.articles()));
  readonly hasTrending = computed(() =>
    this.stories().some((story) => story.breaking || story.sources > 1),
  );
}
