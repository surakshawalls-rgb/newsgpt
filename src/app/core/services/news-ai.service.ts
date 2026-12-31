import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import type { NewsArticle } from '../models/news.models';
import type { Language } from './language.service';
import { NewsDbService } from './news-db.service';

export type AiEngineKind = 'on-device' | 'local-nlp';
export type StoryTone = 'breaking' | 'positive' | 'alert' | 'policy' | 'neutral';

export interface ArticleAiInsight {
  articleId: string;
  tldr: string;
  takeaways: string[];
  readTimeMinutes: number;
  summaryKind: 'headline_only' | 'source_excerpt' | 'extractive';
  tone: StoryTone;
  toneLabel: string;
  tags: string[];
  engine: AiEngineKind;
  generatedAt: number;
}

export interface DailyBriefingHighlight {
  article: NewsArticle;
  tag: string;
  tone: StoryTone;
}

export interface TopicMixItem {
  topic: string;
  count: number;
  percent: number;
}

export interface DailyBriefing {
  greeting: string;
  subtitle: string;
  overview: string;
  highlights: DailyBriefingHighlight[];
  topicMix: TopicMixItem[];
  audioScript: string;
  breakingCount: number;
  totalAnalyzed: number;
  engine: AiEngineKind;
  generatedAt: number;
}

export interface SearchAiAnswer {
  query: string;
  answer: string;
  themes: string[];
  sources: NewsArticle[];
  followUps: string[];
  engine: AiEngineKind;
}

export interface HeadlineAnalysis {
  score: number;
  suggestedCategory: string;
  tags: string[];
  tips: string[];
  autoSummary: string;
}

export interface FiveWOneH {
  who: string;
  what: string;
  where: string;
  when: string;
  why: string;
  how: string;
}

interface BrowserSummarizerSession {
  summarize(text: string): Promise<string>;
  destroy?: () => void;
}

interface BrowserSummarizerGlobal {
  availability?: () => Promise<string>;
  create?: (options?: Record<string, unknown>) => Promise<BrowserSummarizerSession>;
}

const STOP_WORDS = new Set(
  (
    'the a an of to in on for and or is are was were with at by from as after over says new news ' +
    'today live update updates india uttar pradesh will has have been that this their its ' +
    'का की के को में से पर ने और या है हैं था थे लिए बाद साथ भी नहीं एक यह वह हुआ हुई हुए ' +
    'किया गया गई गए कर करने होगा समाचार खबर आज भारत उत्तर प्रदेश लाइव से को पर अब तक'
  ).split(' '),
);

const ALERT_WORDS = ['दुर्घटना', 'हादसा', 'चेतावनी', 'अलर्ट', 'आग', 'भूकंप', 'बाढ़', 'मृत', 'घायल', 'crash', 'accident', 'alert', 'warning', 'flood', 'fire', 'killed', 'injured', 'storm', 'scam', 'fraud'];
const POSITIVE_WORDS = ['जीत', 'सफल', 'रिकॉर्ड', 'बढ़ोतरी', 'विकास', 'पुरस्कार', 'राहत', 'उपलब्धि', 'win', 'victory', 'record', 'growth', 'success', 'launch', 'award', 'boost', 'relief', 'milestone'];
const POLICY_WORDS = ['योजना', 'सरकार', 'नियम', 'बजट', 'आवेदन', 'भर्ती', 'परीक्षा', 'वेतन', 'सब्सिडी', 'policy', 'scheme', 'govt', 'government', 'budget', 'exam', 'recruitment', 'cabinet', 'law', 'bill', 'tax'];

const AI_SUMMARY_TTL_MS = 6 * 60 * 60 * 1000;
const BRIEFING_TTL_MS = 15 * 60 * 1000;

/**
 * Progressive Mobile AI Service for NewsGPT.
 *
 * Strategy:
 * 1. On-Device AI (Chrome/Android Built-in Summarizer API) when available on the device.
 * 2. Instant Local Bilingual NLP Engine (zero latency, works 100% offline in Hindi & English).
 * 3. IndexedDB caching so summaries and briefings load instantaneously on repeat views.
 */
@Injectable({ providedIn: 'root' })
export class NewsAiService {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly db = inject(NewsDbService);

  readonly engine = signal<AiEngineKind>('local-nlp');
  readonly onDeviceAvailable = signal(false);
  readonly busy = signal(false);

  constructor() {
    if (this.isBrowser) {
      void this.detectCapabilities();
    }
  }

  async detectCapabilities(): Promise<void> {
    if (!this.isBrowser) return;
    try {
      const globalObj = globalThis as unknown as {
        Summarizer?: BrowserSummarizerGlobal;
        ai?: { summarizer?: BrowserSummarizerGlobal };
      };
      const summarizer = globalObj.Summarizer ?? globalObj.ai?.summarizer;
      if (summarizer?.availability) {
        const status = await summarizer.availability();
        if (status === 'available' || status === 'readily') {
          this.onDeviceAvailable.set(true);
          this.engine.set('on-device');
          return;
        }
      }
    } catch {
      // Fall back cleanly to local NLP engine.
    }
    this.onDeviceAvailable.set(false);
    this.engine.set('local-nlp');
  }

  engineLabel(lang: Language): string {
    if (this.engine() === 'on-device') {
      return lang === 'hi' ? 'ऑन-डिवाइस स्मार्ट इंजन' : 'On-device Smart Engine';
    }
    return lang === 'hi' ? 'स्मार्ट लोकल इंजन' : 'Smart Local Engine';
  }

  async summarizeArticle(article: NewsArticle): Promise<ArticleAiInsight> {
    const cacheKey = `summary:v1:${article.language}:${article.id}`;
    const cached = await this.db.getAiCache<ArticleAiInsight>(cacheKey);
    if (cached) return cached;

    this.busy.set(true);
    try {
      const cleanHeadline = this.stripPublisherSuffix(article.headline);
      const rawText = [cleanHeadline, article.summary].filter(Boolean).join('. ');
      let tldr = '';
      let usedEngine: AiEngineKind = 'local-nlp';

      if (this.onDeviceAvailable() && rawText.length > 80) {
        const onDevice = await this.tryOnDeviceSummarize(rawText, article.language);
        if (onDevice) {
          tldr = onDevice;
          usedEngine = 'on-device';
        }
      }

      if (!tldr) {
        tldr = this.buildLocalTldr(article, cleanHeadline);
      }

      const tone = this.detectTone(article);
      const tags = this.extractTags(cleanHeadline + ' ' + article.summary, article.category, 4);
      const takeaways = this.buildTakeaways(article, cleanHeadline, tone, tags);
      const cleanSummary = (article.summary ?? '').trim();
      const isHeadlineOnly = !cleanSummary || cleanSummary === article.headline;
      const summaryKind: ArticleAiInsight['summaryKind'] = isHeadlineOnly
        ? 'headline_only'
        : usedEngine === 'on-device'
          ? 'extractive'
          : 'source_excerpt';
      const wordCount = rawText.trim().split(/\s+/).filter(Boolean).length;
      const readTimeMinutes = Math.max(1, Math.ceil(wordCount / 180));

      const insight: ArticleAiInsight = {
        articleId: article.id,
        tldr,
        takeaways,
        readTimeMinutes,
        summaryKind,
        tone,
        toneLabel: this.toneLabel(tone, article.language),
        tags,
        engine: usedEngine,
        generatedAt: Date.now(),
      };
      await this.db.setAiCache(cacheKey, insight, AI_SUMMARY_TTL_MS);
      return insight;
    } finally {
      this.busy.set(false);
    }
  }

  async generateDailyBriefing(
    articles: NewsArticle[],
    language: Language,
    areaName?: string | null,
  ): Promise<DailyBriefing | null> {
    if (articles.length === 0) return null;

    const hourIst = this.currentIstHour();
    const dayBucket = new Date().toISOString().slice(0, 10);
    const sig = articles.slice(0, 6).map((a) => a.id.slice(-8)).join('|');
    const cacheKey = `briefing:v1:${language}:${dayBucket}:${Math.floor(hourIst / 3)}:${areaName ?? 'all'}:${sig}`;
    const cached = await this.db.getAiCache<DailyBriefing>(cacheKey);
    if (cached) return cached;

    const sorted = [...articles].sort((a, b) => {
      const scoreA = (a.breaking ? 10 : 0) + (a.imageUrl ? 2 : 0);
      const scoreB = (b.breaking ? 10 : 0) + (b.imageUrl ? 2 : 0);
      return scoreB - scoreA || (Date.parse(b.publishedAt) || 0) - (Date.parse(a.publishedAt) || 0);
    });

    const breakingCount = articles.filter((a) => a.breaking || this.detectTone(a) === 'breaking').length;

    // Pick diverse top highlights (prefer unique categories)
    const highlights: DailyBriefingHighlight[] = [];
    const usedCategories = new Set<string>();
    for (const candidate of sorted) {
      if (highlights.length >= 3) break;
      if (usedCategories.has(candidate.category) && sorted.length > 6) continue;
      usedCategories.add(candidate.category);
      const tone = this.detectTone(candidate);
      highlights.push({
        article: candidate,
        tag: this.toneLabel(tone, language),
        tone,
      });
    }
    if (highlights.length < Math.min(3, sorted.length)) {
      for (const candidate of sorted) {
        if (highlights.length >= 3) break;
        if (highlights.some((h) => h.article.id === candidate.id)) continue;
        const tone = this.detectTone(candidate);
        highlights.push({
          article: candidate,
          tag: this.toneLabel(tone, language),
          tone,
        });
      }
    }

    // Topic distribution
    const counts = new Map<string, number>();
    for (const article of articles) {
      const topic = article.category || (language === 'hi' ? 'सामान्य' : 'General');
      counts.set(topic, (counts.get(topic) ?? 0) + 1);
    }
    const topicMix: TopicMixItem[] = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([topic, count]) => ({
        topic,
        count,
        percent: Math.round((count / articles.length) * 100),
      }));

    const greeting = this.briefingGreeting(hourIst, language);
    const areaText = areaName
      ? language === 'hi'
        ? `${areaName} और `
        : `${areaName} and `
      : '';
    const subtitle =
      language === 'hi'
        ? `${articles.length} खबरों का AI संक्षेप · ${topicMix[0]?.topic ?? 'प्रमुख'} पर सबसे ज़्यादा अपडेट`
        : `AI digest across ${articles.length} stories · led by ${topicMix[0]?.topic ?? 'top news'}`;

    const overview =
      language === 'hi'
        ? breakingCount > 0
          ? `आज ${areaText}देशभर से ${articles.length} ताज़ा अपडेट्स में ${breakingCount} ब्रेकिंग सुर्खियां शामिल हैं। मुख्य फोकस ${topicMix.slice(0, 2).map((t) => t.topic).join(' और ')} पर है।`
          : `अभी ${areaText}देशभर से ${articles.length} खबरों का ताज़ा ब्रीफ़ तैयार है। सबसे ज़्यादा कवरेज ${topicMix.slice(0, 2).map((t) => t.topic).join(' और ')} से जुड़ी है।`
        : breakingCount > 0
          ? `${breakingCount} breaking update${breakingCount === 1 ? '' : 's'} stand out across ${articles.length} fresh stories covering ${areaText}national desks. Top focus: ${topicMix.slice(0, 2).map((t) => t.topic).join(' and ')}.`
          : `Your instant briefing synthesizes ${articles.length} stories covering ${areaText}national desks, led by ${topicMix.slice(0, 2).map((t) => t.topic).join(' and ')}.`;

    const audioScript = [
      greeting,
      overview,
      ...highlights.map((h, i) =>
        language === 'hi'
          ? `खबर ${i + 1}: ${this.stripPublisherSuffix(h.article.headline)}`
          : `Story ${i + 1}: ${this.stripPublisherSuffix(h.article.headline)}`,
      ),
    ].join('. ');

    const briefing: DailyBriefing = {
      greeting,
      subtitle,
      overview,
      highlights,
      topicMix,
      audioScript,
      breakingCount,
      totalAnalyzed: articles.length,
      engine: this.engine(),
      generatedAt: Date.now(),
    };
    await this.db.setAiCache(cacheKey, briefing, BRIEFING_TTL_MS);
    return briefing;
  }

  async answerQuestion(
    query: string,
    articles: NewsArticle[],
    language: Language,
  ): Promise<SearchAiAnswer> {
    const cleanQuery = query.trim();
    const sources = articles.slice(0, 4);
    const combinedText = sources.map((a) => `${this.stripPublisherSuffix(a.headline)} ${a.summary}`).join(' ');
    const themes = this.extractTags(combinedText, '', 4);

    if (articles.length === 0) {
      return {
        query: cleanQuery,
        answer:
          language === 'hi'
            ? `“${cleanQuery}” से जुड़ी कोई ताज़ा खबर अभी नहीं मिली। छोटे कीवर्ड या दूसरा विषय आज़माएँ।`
            : `No recent stories matched “${cleanQuery}”. Try broader keywords or another topic.`,
        themes: [],
        sources: [],
        followUps: this.suggestedQueries(language, []),
        engine: this.engine(),
      };
    }

    const uniqueSources = [...new Set(articles.map((a) => a.source))].slice(0, 3);
    const topHeadline = this.stripPublisherSuffix(articles[0].headline);
    const answer =
      language === 'hi'
        ? `“${cleanQuery}” पर ${articles.length} खबरें मिलीं (${uniqueSources.join(', ')})। प्रमुख अपडेट: ${topHeadline}।${
            themes.length > 0 ? ` मुख्य विषय: ${themes.join(', ')}।` : ''
          }`
        : `Found ${articles.length} matching stories for “${cleanQuery}” from ${uniqueSources.join(', ')}. Lead update: ${topHeadline}.${
            themes.length > 0 ? ` Key themes: ${themes.join(', ')}.` : ''
          }`;

    const followUps = themes.slice(0, 3).map((tag) =>
      language === 'hi' ? `${tag} ताज़ा अपडेट` : `${tag} latest`,
    );

    return {
      query: cleanQuery,
      answer,
      themes,
      sources,
      followUps,
      engine: this.engine(),
    };
  }

  findRelatedStories(target: NewsArticle, pool: NewsArticle[], limit = 3): NewsArticle[] {
    const targetTokens = this.tokenize(this.stripPublisherSuffix(target.headline));
    if (targetTokens.size === 0) return [];

    return pool
      .filter((candidate) => candidate.id !== target.id)
      .map((candidate) => {
        const candidateTokens = this.tokenize(this.stripPublisherSuffix(candidate.headline));
        let shared = 0;
        for (const token of targetTokens) {
          if (candidateTokens.has(token)) shared++;
        }
        const union = targetTokens.size + candidateTokens.size - shared;
        const similarity = union > 0 ? shared / union : 0;
        const sameCategoryBoost = candidate.category === target.category ? 0.08 : 0;
        return { article: candidate, score: similarity + sameCategoryBoost, shared };
      })
      .filter((item) => item.shared >= 2 || item.score >= 0.22)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((item) => item.article);
  }

  suggestedQueries(language: Language, articles: NewsArticle[]): string[] {
    const defaults =
      language === 'hi'
        ? ['भदोही', 'उत्तर प्रदेश', 'सरकारी योजना', 'रोजगार भर्ती', 'क्रिकेट', 'शिक्षा']
        : ['Bhadohi', 'Uttar Pradesh', 'Government schemes', 'Jobs', 'Cricket', 'Technology'];

    if (articles.length === 0) return defaults;

    const extracted = this.extractTags(
      articles.slice(0, 20).map((a) => this.stripPublisherSuffix(a.headline)).join(' '),
      '',
      4,
    );
    return [...new Set([...extracted, ...defaults])].slice(0, 6);
  }

  analyzeDraft(headline: string, content: string, language: Language): HeadlineAnalysis {
    const trimmedHeadline = headline.trim();
    const trimmedContent = content.trim();
    const tips: string[] = [];
    let score = 40;

    if (trimmedHeadline.length >= 25 && trimmedHeadline.length <= 95) score += 25;
    else if (trimmedHeadline.length > 0 && trimmedHeadline.length < 25) {
      tips.push(
        language === 'hi'
          ? 'शीर्षक थोड़ा और स्पष्ट करें (25–95 अक्षर सबसे अच्छा माना जाता है)।'
          : 'Make the headline more descriptive (25–95 characters works best).',
      );
    } else if (trimmedHeadline.length > 95) {
      tips.push(
        language === 'hi'
          ? 'मोबाइल स्क्रीन के लिए शीर्षक को थोड़ा संक्षिप्त करें।'
          : 'Shorten the headline slightly for cleaner mobile cards.',
      );
    }

    if (trimmedContent.length >= 160) score += 20;
    else if (trimmedContent.length > 0) {
      tips.push(
        language === 'hi'
          ? 'पूरी खबर में समय, स्थान और आधिकारिक स्रोत जोड़ें।'
          : 'Add time, location, and an attributed source in the body.',
      );
    }

    if (/\d/.test(trimmedHeadline)) score += 10;
    else {
      tips.push(
        language === 'hi'
          ? 'जहाँ लागू हो, संख्या या तारीख जोड़ने से विश्वसनीयता बढ़ती है।'
          : 'Adding a key number or date can boost headline clarity.',
      );
    }

    if (trimmedContent.includes('\n')) score += 5;

    const tags = this.extractTags(`${trimmedHeadline} ${trimmedContent}`, '', 5);
    const suggestedCategory = this.guessCategory(`${trimmedHeadline} ${trimmedContent}`);
    const firstSentence = trimmedContent.split(/[।.?!\n]/).find((s) => s.trim().length > 20)?.trim() ?? trimmedHeadline;
    const autoSummary = firstSentence.slice(0, 170) + (firstSentence.length > 170 ? '…' : '');

    return {
      score: Math.min(100, score),
      suggestedCategory,
      tags,
      tips,
      autoSummary,
    };
  }

  /**
   * Deterministic 5W1H extraction from real available text/metadata only.
   * Explicitly returns "Not stated" / "उल्लेख नहीं" when absent — never fabricates facts!
   */
  extract5W1H(article: NewsArticle, language: Language = article.language): FiveWOneH {
    const missing = language === 'hi' ? 'उल्लेख नहीं' : 'Not stated';
    const combined = [this.stripPublisherSuffix(article.headline), article.summary]
      .filter(Boolean)
      .join('. ')
      .trim();

    const dateMatch = combined.match(
      /\b(\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|today|yesterday|tomorrow|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|आज|कल|सोमवार|मंगलवार|बुधवार|गुरुवार|शुक्रवार|शनिवार|रविवार)\b/i,
    );
    const whyMatch = combined.match(/(?:because|due to|after|following|के कारण|वजह से)\s+([^।.?!]{6,90})/i);
    const howMatch = combined.match(/(?:by|via|through|के जरिए|के माध्यम से|द्वारा)\s+([^।.?!]{6,80})/i);

    return {
      who: article.authorName || article.source || missing,
      what: this.stripPublisherSuffix(article.headline) || missing,
      where: article.geoLabel || article.location || missing,
      when: dateMatch?.[1] ?? (article.publishedAt ? article.publishedAt.slice(0, 10) : missing),
      why: whyMatch?.[1]?.trim() || missing,
      how: howMatch?.[1]?.trim() || missing,
    };
  }

  detectTone(article: NewsArticle): StoryTone {
    const text = `${article.headline} ${article.summary}`.toLowerCase();
    if (article.breaking) return 'breaking';
    if (ALERT_WORDS.some((w) => text.includes(w))) return 'alert';
    if (POLICY_WORDS.some((w) => text.includes(w))) return 'policy';
    if (POSITIVE_WORDS.some((w) => text.includes(w))) return 'positive';
    return 'neutral';
  }

  toneLabel(tone: StoryTone, language: Language): string {
    const map: Record<StoryTone, [string, string]> = {
      breaking: ['ब्रेकिंग', 'Breaking'],
      alert: ['महत्वपूर्ण अलर्ट', 'Key Alert'],
      policy: ['नीति / योजना', 'Policy'],
      positive: ['सकारात्मक', 'Positive'],
      neutral: ['प्रमुख अपडेट', 'Update'],
    };
    return language === 'hi' ? map[tone][0] : map[tone][1];
  }

  stripPublisherSuffix(headline: string): string {
    return headline.replace(/\s[-|–—]\s[^-|–—]+$/u, '').trim();
  }

  private async tryOnDeviceSummarize(text: string, language: Language): Promise<string | null> {
    try {
      const globalObj = globalThis as unknown as {
        Summarizer?: BrowserSummarizerGlobal;
        ai?: { summarizer?: BrowserSummarizerGlobal };
      };
      const summarizerApi = globalObj.Summarizer ?? globalObj.ai?.summarizer;
      if (!summarizerApi?.create) return null;
      const session = await summarizerApi.create({
        type: 'tl;dr',
        format: 'plain-text',
        length: 'short',
        expectedInputLanguages: [language],
      });
      try {
        const result = await session.summarize(text);
        return result?.trim() || null;
      } finally {
        session.destroy?.();
      }
    } catch {
      return null;
    }
  }

  private buildLocalTldr(article: NewsArticle, cleanHeadline: string): string {
    const summary = article.summary?.trim();
    if (summary && summary !== article.headline && summary.length > 25) {
      const sentence = summary.split(/(?<=[।.?!])\s+/).slice(0, 2).join(' ').trim();
      if (sentence.length > 20) return sentence;
    }

    if (article.language === 'hi') {
      return `केवल शीर्षक उपलब्ध — पूरा विवरण मूल स्रोत (${article.source}) पर पढ़ें।`;
    }
    return `Headline only — read the full article on ${article.source}.`;
  }

  private buildTakeaways(
    article: NewsArticle,
    cleanHeadline: string,
    tone: StoryTone,
    tags: string[],
  ): string[] {
    const bullets: string[] = [];
    const summarySentences = (article.summary ?? '')
      .split(/(?<=[।.?!])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 18 && s !== cleanHeadline);

    bullets.push(cleanHeadline);
    if (summarySentences[0]) {
      bullets.push(summarySentences[0]);
    } else if (tags.length > 0) {
      bullets.push(
        article.language === 'hi'
          ? `मुख्य विषय: ${tags.slice(0, 3).join(', ')}`
          : `Key topics: ${tags.slice(0, 3).join(', ')}`,
      );
    }

    bullets.push(
      article.language === 'hi'
        ? `स्रोत: ${article.source} · स्थिति: ${this.toneLabel(tone, 'hi')}`
        : `Source: ${article.source} · Signal: ${this.toneLabel(tone, 'en')}`,
    );

    return bullets.slice(0, 3);
  }

  private extractTags(text: string, fallbackCategory: string, limit: number): string[] {
    const counts = new Map<string, number>();
    const rawTokens = text
      .normalize('NFC')
      .split(/[^\p{L}\p{M}\p{N}]+/u)
      .map((t) => t.trim())
      .filter((t) => t.length >= 3 && !STOP_WORDS.has(t.toLowerCase()));

    for (const token of rawTokens) {
      const key = token.toLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }

    const sorted = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
      .slice(0, limit)
      .map(([word]) => word);

    if (sorted.length === 0 && fallbackCategory && fallbackCategory !== 'सभी') {
      return [fallbackCategory];
    }
    return sorted;
  }

  private tokenize(text: string): Set<string> {
    return new Set(
      text
        .normalize('NFD')
        .replace(/\u093C/g, '')
        .replace(/\u0901/g, '\u0902')
        .replace(/[ङञणनम]\u094D(?=[क-ह])/g, '\u0902')
        .normalize('NFC')
        .toLowerCase()
        .split(/[^\p{L}\p{M}\p{N}]+/u)
        .filter((word) => word.length > 1 && !STOP_WORDS.has(word)),
    );
  }

  private guessCategory(text: string): string {
    const lower = text.toLowerCase();
    if (/क्रिकेट|मैच|खेल|cricket|match|football|hockey|sport/.test(lower)) return 'sports';
    if (/योजना|सब्सिडी|सरकार|scheme|pm kisan|subsidy|ayushman/.test(lower)) return 'government-schemes';
    if (/भर्ती|नौकरी|रोजगार|job|vacancy|recruit/.test(lower)) return 'jobs';
    if (/स्कूल|कॉलेज|परीक्षा|शिक्षा|exam|school|college|student|education/.test(lower)) return 'education';
    if (/स्वास्थ्य|अस्पताल|बीमारी|health|hospital|doctor/.test(lower)) return 'health';
    if (/किसान|फसल|खेती|कृषि|farmer|crop|agri/.test(lower)) return 'agriculture';
    if (/बाजार|व्यापार|शेयर|रुपये|market|business|economy|bank/.test(lower)) return 'business';
    if (/टेक|मोबाइल|एआई|tech|software|app|phone/.test(lower)) return 'technology';
    return 'local-news';
  }

  private currentIstHour(): number {
    const now = new Date();
    const istOffsetMs = 5.5 * 60 * 60 * 1000;
    return new Date(now.getTime() + istOffsetMs).getUTCHours();
  }

  private briefingGreeting(hourIst: number, language: Language): string {
    if (hourIst < 12) return language === 'hi' ? 'सुप्रभात ब्रीफ़िंग' : 'Morning Briefing';
    if (hourIst < 17) return language === 'hi' ? 'दोपहर का अपडेट' : 'Afternoon Digest';
    return language === 'hi' ? 'शाम का समाचार सार' : 'Evening Briefing';
  }
}
