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
      <section aria-labelledby="trending-title">
        <h2 id="trending-title">
          {{ topic() }}:
          {{
            hasTrending()
              ? lang.t('ट्रेंडिंग खबरें', 'trending news')
              : lang.t('ताज़ा सुर्खियां', 'latest headlines')
          }}
        </h2>
        <ol>
          @for (story of stories(); track story.article.id) {
            <li>
              <a [href]="story.article.sourceUrl" target="_blank" rel="noopener noreferrer">
                @if (story.article.imageUrl) {
                  <img
                    [src]="story.article.imageUrl"
                    alt=""
                    loading="lazy"
                    decoding="async"
                    (error)="$any($event.target).hidden = true"
                  />
                }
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
      </section>
    }
  `,
  styles: `
    :host { display: block; }
    section { margin: 0 0 24px; animation: appear 300ms ease-out; }
    h2 { margin: 0 0 12px; color: #102a23; font-size: 20px; }
    ol {
      display: flex; gap: 12px; margin: 0; padding: 2px 2px 10px; list-style: none;
      overflow-x: auto; scroll-snap-type: x mandatory; scroll-behavior: smooth;
      overscroll-behavior-x: contain;
    }
    li { flex: 0 0 min(280px, 80%); scroll-snap-align: start; }
    a {
      display: flex; flex-direction: column; gap: 8px; box-sizing: border-box; height: 100%;
      padding: 14px 16px; border: 1px solid #e1e9e5; border-radius: 14px;
      background: #fff; color: #102a23; text-decoration: none;
    }
    a:hover, a:focus-visible { border-color: #087f5b; }
    img { display: block; width: 100%; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 8px; }
    img[hidden] { display: none; }
    time { margin-top: auto; color: #52635c; font-size: 13px; }
    .rank { color: #087f5b; font-size: 22px; font-weight: 800; line-height: 1; }
    h3 {
      display: -webkit-box; margin: 0; overflow: hidden; font-size: 15px; line-height: 1.5;
      -webkit-box-orient: vertical; -webkit-line-clamp: 3;
    }
    small { color: #52635c; }
    small strong { margin-right: 6px; color: #b42318; }
    @keyframes appear { from { opacity: 0; } }
    @media (prefers-reduced-motion: reduce) {
      section { animation: none; }
      ol { scroll-behavior: auto; }
    }
  `,
})
export class TrendingSectionComponent {
  readonly articles = input<NewsArticle[]>([]);
  readonly topic = input('');
  readonly lang = inject(LanguageService);
  readonly stories = computed(() => findTrending(this.articles()));
  readonly hasTrending = computed(() =>
    this.stories().some((story) => story.breaking || story.sources > 1),
  );
}