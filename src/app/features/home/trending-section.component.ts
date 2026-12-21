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
  // Sorting first makes the result independent of the feed's shuffled order.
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

  // Groups are already newest first, so stories with equal weight stay in that order.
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
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <path d="M2 17l7-7 4 4 9-10m-7 0h7v7"/>
          </svg>
          {{ hasTrending() ? lang.t('ट्रेंडिंग खबरें', 'Trending news') : lang.t('ताज़ा सुर्खियां', 'Latest headlines') }}
          <span>{{ stories().length }}</span>
        </summary>
        <ol>
          @for (story of stories(); track story.article.id) {
            <li>
              <a [href]="story.article.sourceUrl" target="_blank" rel="noopener noreferrer">
                <span class="rank" aria-hidden="true">{{ $index + 1 }}</span>
                <h3>{{ story.article.headline }}</h3>
                <time [attr.datetime]="story.article.publishedAt">
                  {{
                    story.article.publishedAt
                      | date
                        : 'dd MMM, h:mm a'
                        : '+0530'
                        : (lang.language() === 'hi' ? 'hi-IN' : 'en-IN')
                  }}
                </time>
                <small>
                  @if (story.article.reporter) { <strong>{{ lang.t('रिपोर्टर', 'Reporter') }}</strong> }
                  @if (story.breaking) {
                    <strong>{{ lang.t('ब्रेकिंग', 'Breaking') }}</strong>
                  }
                  @if (story.sources > 1) {
                    {{ story.sources }} {{ lang.t('स्रोतों पर', 'sources') }}
                  } @else if (!story.breaking) {
                    {{ lang.t('ताज़ा', 'Latest') }}
                  }
                </small>
              </a>
            </li>
          }
        </ol>
      </details>
    }
  `,
  styles: `
    :host { display: block; max-width: var(--reading-width); margin: 20px auto 0; }
    details { background: white; border: 1px solid var(--color-border); border-radius: var(--radius-card); }
    summary {
      display: flex; align-items: center; gap: 12px; padding: 16px 20px;
      cursor: pointer; font-weight: 700; list-style: none; border-radius: inherit;
    }
    summary::-webkit-details-marker { display: none; }
    summary::after {
      content: ''; width: 8px; height: 8px; margin-left: auto;
      border: solid currentColor; border-width: 0 2px 2px 0; transform: rotate(45deg);
    }
    details[open] summary::after { transform: rotate(225deg); }
    svg, summary:hover, a:hover h3 { color: var(--color-primary); }
    span {
      background: var(--color-tint); color: var(--color-primary);
      font-size: 14px; font-weight: 800; padding: 3px 9px; border-radius: 8px;
    }
    ol { margin: 0; padding: 0 18px; list-style: none; }
    a {
      display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 4px 12px;
      padding: 15px 0; border-top: 1px solid var(--color-border);
      text-decoration: none; color: inherit; align-items: start;
    }
    .rank { grid-row: 1 / 4; }
    h3 { margin: 0; font-size: 16px; line-height: 1.6; overflow-wrap: anywhere; }
    time, small { color: var(--color-muted); font-size: 13px; }
    strong { color: var(--color-danger); }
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