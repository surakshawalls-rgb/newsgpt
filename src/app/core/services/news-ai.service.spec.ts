import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import type { NewsArticle } from '../models/news.models';
import { NewsAiService } from './news-ai.service';

function makeArticle(overrides: Partial<NewsArticle> & { id: string }): NewsArticle {
  return {
    headline: `Sample headline ${overrides.id}`,
    summary: 'Detailed update from trusted regional reporters.',
    category: 'राष्ट्रीय',
    location: 'भदोही',
    source: 'NewsDesk',
    sourceUrl: `https://example.com/${overrides.id}`,
    publishedAt: '2026-12-30T10:00:00.000Z',
    language: 'en',
    ...overrides,
  };
}

describe('NewsAiService', () => {
  it('generates structured article insights with tone, tags, and takeaways', async () => {
    TestBed.configureTestingModule({ providers: [NewsAiService] });
    const ai = TestBed.inject(NewsAiService);

    const insight = await ai.summarizeArticle(
      makeArticle({
        id: 'policy-1',
        headline: 'Government launches new education scholarship scheme - PTI',
        summary: 'Students across Uttar Pradesh can apply online before March 31. Eligible families receive annual tuition relief.',
        category: 'Education',
      }),
    );

    expect(insight.tone).toBe('policy');
    expect(insight.takeaways.length).toBeGreaterThanOrEqual(2);
    expect(insight.tags.length).toBeGreaterThan(0);
    expect(insight.readTimeMinutes).toBeGreaterThanOrEqual(1);
    expect(insight.tldr.length).toBeGreaterThan(10);
  });

  it('builds daily briefings with highlights, topic mix, and audio script', async () => {
    TestBed.configureTestingModule({ providers: [NewsAiService] });
    const ai = TestBed.inject(NewsAiService);

    const articles: NewsArticle[] = [
      makeArticle({ id: 'b1', breaking: true, category: 'National', headline: 'Breaking policy announcement in Delhi' }),
      makeArticle({ id: 'b2', category: 'Sports', headline: 'India seals thrilling cricket victory' }),
      makeArticle({ id: 'b3', category: 'Technology', headline: 'New mobile AI chips unveiled globally' }),
    ];

    const briefing = await ai.generateDailyBriefing(articles, 'en', 'Bhadohi');
    expect(briefing).not.toBeNull();
    expect(briefing?.breakingCount).toBe(1);
    expect(briefing?.highlights.length).toBe(3);
    expect(briefing?.topicMix.length).toBeGreaterThan(0);
    expect(briefing?.audioScript).toContain('Breaking policy announcement');
  });

  it('finds related stories and answers search queries with attribution', async () => {
    TestBed.configureTestingModule({ providers: [NewsAiService] });
    const ai = TestBed.inject(NewsAiService);

    const target = makeArticle({ id: 'r1', headline: 'Bhadohi carpet export growth rises sharply', category: 'Business' });
    const related = makeArticle({ id: 'r2', headline: 'Bhadohi carpet makers celebrate export orders', category: 'Business' });
    const unrelated = makeArticle({ id: 'r3', headline: 'Cricket tournament finals scheduled Sunday', category: 'Sports' });

    const matches = ai.findRelatedStories(target, [target, related, unrelated]);
    expect(matches.map((a) => a.id)).toEqual(['r2']);

    const answer = await ai.answerQuestion('carpet export', [target, related], 'en');
    expect(answer.answer).toContain('Found 2 matching stories');
    expect(answer.sources.length).toBe(2);
  });

  it('analyzes reporter drafts with quality score and suggested category', () => {
    TestBed.configureTestingModule({ providers: [NewsAiService] });
    const ai = TestBed.inject(NewsAiService);

    const result = ai.analyzeDraft(
      'PM Kisan scheme opens registration for 25000 local farmers',
      'Eligible farmers can register online through the official portal.\nCarry Aadhaar and bank passbook.',
      'en',
    );
    expect(result.score).toBeGreaterThanOrEqual(80);
    expect(result.suggestedCategory).toBe('government-schemes');
    expect(result.autoSummary.length).toBeGreaterThan(10);
  });

  it('extracts 5W1H honestly without fabricating missing fields', () => {
    TestBed.configureTestingModule({ providers: [NewsAiService] });
    const ai = TestBed.inject(NewsAiService);

    const facts = ai.extract5W1H(
      makeArticle({
        id: 'w1',
        headline: 'Bhadohi school timing changed after cold wave',
        summary: '',
        geoLabel: 'Bhadohi area',
      }),
      'en',
    );
    expect(facts.where).toBe('Bhadohi area');
    expect(facts.how).toBe('Not stated');
    expect(facts.what).toContain('Bhadohi school timing changed');
  });
});
