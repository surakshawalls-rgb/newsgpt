import { isPlatformBrowser } from '@angular/common';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { firstValueFrom, timeout } from 'rxjs';
import { appConfig } from '../config/app.config';
import {
  ConsistencyResult,
  DetectedStoryCandidate,
  StoryNewsType,
  buildConsistentSingleDraft,
  isBoilerplateSentence,
  segmentTranscriptIntoStories,
  validateHeadlineDescriptionConsistency,
} from '../utils/story-segmenter';
import { AuthService } from './auth.service';
import type { Language } from './language.service';
import { NewsAiService } from './news-ai.service';

export type StudioSourceMode = 'write' | 'scan' | 'image' | 'screenshot' | 'youtube';
export type StudioDraftStyle = 'standard' | 'trending' | 'breaking';
export type OcrLangMode = 'hin+eng' | 'hin' | 'eng';

export interface TranscriptSegment {
  time: string;
  seconds: number;
  dur: number;
  text: string;
}

export interface TranscriptTopicRange {
  label: string;
  startSec: number;
  endSec: number;
  preview: string;
  segmentCount: number;
}

export interface OcrResult {
  text: string;
  confidence: number;
  words: number;
  language: OcrLangMode;
}

export interface YouTubeTranscriptResult {
  videoId: string;
  watchUrl: string;
  title: string;
  author: string;
  thumbnailUrl: string;
  durationSecs?: number;
  language: string;
  requestedLanguage?: string;
  languageFallback?: boolean;
  availableLanguages?: string[];
  transcript: string;
  hasCaptions: boolean;
  quality?: 'ok' | 'needs_review';
  partial?: boolean;
  range?: { startSec: number; endSec: number };
  segments?: TranscriptSegment[];
  topics?: TranscriptTopicRange[];
  totalWords?: number;
  cached?: boolean;
}

export interface StudioDraftResult {
  headlines: string[];
  shortNews: string;
  keyPoints: string[];
  body: string;
  suggestedCategory: string;
  tags: string[];
  locations: string[];
  consistency: ConsistencyResult;
  needsLocationConfirmation: boolean;
  engine: 'on-device' | 'local-nlp';
}

const YOUTUBE_API_URL = `${Capacitor.isNativePlatform() && appConfig.isNativeApiConfigured ? appConfig.webAppUrl : ''}/api/youtube-transcript`;
const MAX_IMPORT_BYTES = 1024 * 1024; // 1 MB

const EVENT_KEYWORDS_RE =
  /(ताला\s*टूटा|ताले\s*भी?\s*टूटे|चोरी|लूट|डकैती|आग\s*लग|हादस|दुर्घटना|गिरफ्तार|मौत|निधन|घायल|बरामद|घोषणा|उद्घाटन|हड़ताल|प्रदर्शन|अभियान|कार्रवाई|जांच|शिलान्यास|बंद|जारी|चेतावनी|अलर्ट|लाखों|करोड़ों|बिखरा\s*पड़ा|रैली|डायवर्जन|शॉर्ट\s*सर्किट|theft|robbery|burglary|stolen|lock\s+broken|fire|accident|crash|arrested|died|killed|injured|seized|launched|announced|inaugurated|protest|strike|raid|banned|closed|opened|warning|alert|investigation|diversion)/giu;
const WEAK_BACKGROUND_RE =
  /(तैनात\s+है|रहते\s+हैं|रहता\s+है|रहती\s+हैं|बना\s+रखा\s+है|सो\s+रहा\s+था|चले\s+गए\s+थे|गई\s+थी|था\s*$|थे\s*$|lives?\s+in|works?\s+as|was\s+sleeping|had\s+gone)/iu;
const DANGLING_PRONOUN_START_RE = /^(वह|वे|उसने|उन्होंने|उन्हें|उनके|उनका|उनकी|इसमें|इसके|इसी|यहाँ|वहाँ|he|she|they|it)\s+/iu;

function scoreSentenceSalience(sentence: string, index: number): number {
  let score = 0;
  const eventMatches = sentence.match(EVENT_KEYWORDS_RE);
  if (eventMatches) score += Math.min(eventMatches.length, 3) * 8;
  if (/\d/.test(sentence)) score += 3;
  if (/(बजे|दिसंबर|जनवरी|फरवरी|मार्च|अप्रैल|मई|जून|जुलाई|अगस्त|सितंबर|अक्टूबर|नवंबर|लाख|करोड़|₹|rs\.?)/iu.test(sentence)) {
    score += 2;
  }
  if (WEAK_BACKGROUND_RE.test(sentence) && !eventMatches) score -= 5;
  if (DANGLING_PRONOUN_START_RE.test(sentence)) score -= 3;
  if (sentence.length >= 28 && sentence.length <= 140) score += 2;
  // Tiny tie-breaker slightly favoring earlier sentences among equal scores
  score -= index * 0.15;
  return score;
}

function normalizePunctuation(text: string, lang: Language): string {
  const cleaned = text.replace(/\s+/g, ' ').replace(/[।.]{2,}/g, lang === 'hi' ? '।' : '.').trim();
  if (!cleaned) return '';
  if (/[।.?!…]$/.test(cleaned)) return cleaned;
  return `${cleaned}${lang === 'hi' ? '।' : '.'}`;
}

export function cleanSourceTitleForHeadline(raw: string): string {
  return raw
    .replace(/#[^\s|#]+/g, ' ')
    .split(/[|｜]/)[0]
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseSubtitleContent(rawText: string, ext: string): string {
  const normalized = rawText.replace(/^\uFEFF/, '').replace(/\r/g, '').normalize('NFC');
  if (ext === 'txt') {
    return normalized.replace(/\n{3,}/g, '\n\n').trim();
  }
  const lines = normalized
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => {
      if (!line) return false;
      if (line === 'WEBVTT' || line.startsWith('NOTE ')) return false;
      if (/^\d+$/.test(line)) return false;
      if (/^\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3}\s*-->\s*\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3}/.test(line)) {
        return false;
      }
      return true;
    })
    .map((line) => line.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const deduped: string[] = [];
  for (const line of lines) {
    if (deduped[deduped.length - 1] !== line) deduped.push(line);
  }
  return deduped.join(' ').trim();
}

/**
 * Multi-format AI Newsroom Engine:
 * 1. Newspaper Scan & OCR (Tesseract.js lazy-loaded on demand for Hindi + English).
 * 2. Image-to-News extraction (OCR + visual cues + smart drafting).
 * 3. Screenshot-to-News with extra user context weaving.
 * 4. YouTube URL metadata & transcript extraction via secure server proxy.
 */
@Injectable({ providedIn: 'root' })
export class NewsStudioService {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly ai = inject(NewsAiService);

  async runOcr(
    source: File | Blob | string,
    language: OcrLangMode = 'hin+eng',
    onProgress?: (percent: number, stage: string) => void,
  ): Promise<OcrResult> {
    if (!this.isBrowser) {
      throw new Error('OCR is only available in the browser.');
    }

    onProgress?.(5, language === 'hin' ? 'OCR इंजन लोड हो रहा है…' : 'Loading OCR engine…');
    const { createWorker } = await import('tesseract.js');
    const worker = await createWorker(language, 1, {
      logger: (message: { status?: string; progress?: number }) => {
        if (typeof message.progress === 'number') {
          onProgress?.(
            Math.max(8, Math.min(98, Math.round(message.progress * 100))),
            message.status ?? 'Processing…',
          );
        }
      },
    });

    try {
      const result = await worker.recognize(source);
      const rawText = (result.data.text ?? '').replace(/\r/g, '').trim();
      const cleaned = rawText
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
        .join('\n');
      const words = cleaned ? cleaned.split(/\s+/).filter(Boolean).length : 0;
      onProgress?.(100, 'Done');
      return {
        text: cleaned,
        confidence: Math.round(result.data.confidence ?? 0),
        words,
        language,
      };
    } finally {
      await worker.terminate();
    }
  }

  async fetchYoutubeTranscript(
    videoUrl: string,
    language: Language,
    range?: { startSec?: number; endSec?: number },
  ): Promise<YouTubeTranscriptResult> {
    let params = new HttpParams().set('url', videoUrl.trim()).set('language', language);
    if (typeof range?.startSec === 'number' && range.startSec >= 0) {
      params = params.set('startSec', String(Math.floor(range.startSec)));
    }
    if (typeof range?.endSec === 'number' && range.endSec > 0) {
      params = params.set('endSec', String(Math.floor(range.endSec)));
    }

    const { data: sessionData } = await this.auth.db.auth.getSession();
    const token = sessionData.session?.access_token;
    const headers = token ? new HttpHeaders({ Authorization: `Bearer ${token}` }) : undefined;

    return firstValueFrom(
      this.http
        .get<YouTubeTranscriptResult>(YOUTUBE_API_URL, { params, headers })
        .pipe(timeout(18_000)),
    );
  }

  /** Reads and validates an authorized UTF-8 .txt, .srt, or .vtt transcript file locally. */
  async parseTranscriptFile(file: File): Promise<{ ok: boolean; text?: string; error?: string }> {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    if (!['txt', 'srt', 'vtt'].includes(ext)) {
      return { ok: false, error: 'Only UTF-8 .txt, .srt, or .vtt files are supported.' };
    }
    if (file.size === 0 || file.size > MAX_IMPORT_BYTES) {
      return { ok: false, error: 'File must be between 1 byte and 1 MB.' };
    }
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      const text = parseSubtitleContent(decoded, ext);
      if (!text) return { ok: false, error: 'No readable text found inside the file.' };
      return { ok: true, text };
    } catch {
      return { ok: false, error: 'File is not valid UTF-8 encoded text.' };
    }
  }

  async captureScreenBlob(): Promise<Blob | null> {
    if (!this.isBrowser || !navigator.mediaDevices?.getDisplayMedia) return null;
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { cursor: 'never' } as MediaTrackConstraints,
      audio: false,
    });
    try {
      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      await video.play();
      await new Promise((r) => setTimeout(r, 150));

      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 1280;
      canvas.height = video.videoHeight || 720;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      return await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.9),
      );
    } finally {
      for (const track of stream.getTracks()) track.stop();
    }
  }

  /**
   * Splits a raw or timed transcript into independent, boilerplate-free story
   * candidates with meaningful headlines, locations, categories, timestamps,
   * and headline-description consistency scores.
   */
  detectStories(params: {
    rawText: string;
    language: Language;
    area?: string;
    sourceLabel?: string;
    timedSegments?: TranscriptSegment[];
    style?: StudioDraftStyle;
  }): DetectedStoryCandidate[] {
    const mappedStyle: StoryNewsType =
      params.style === 'breaking'
        ? 'breaking'
        : params.style === 'trending'
          ? 'trending'
          : 'regular';
    return segmentTranscriptIntoStories(params.rawText, {
      language: params.language,
      area: params.area,
      sourceLabel: params.sourceLabel,
      timedSegments: params.timedSegments,
      style: mappedStyle,
    });
  }

  validateConsistency(headline: string, description: string): ConsistencyResult {
    return validateHeadlineDescriptionConsistency(headline, description);
  }

  /**
   * Turns raw OCR text, image captions, screenshot text, or YouTube transcript into
   * a consistent, boilerplate-free news draft:
   * 1) Strips anchor greetings/intros/promos/duplicates.
   * 2) Builds description FIRST from ONE coherent story.
   * 3) Derives headline strictly from that description's verified facts.
   * 4) Validates headline ↔ description consistency before returning.
   */
  async draftFromSource(params: {
    sourceMode: StudioSourceMode;
    draftStyle?: StudioDraftStyle;
    rawText: string;
    language: Language;
    area?: string;
    extraNotes?: string;
    sourceLabel?: string;
    sourceTitle?: string;
    shuffleSeed?: number;
  }): Promise<StudioDraftResult> {
    const lang = params.language;
    const area = (params.area ?? '').trim();
    const style: StudioDraftStyle = params.draftStyle ?? 'standard';
    const newsType: StoryNewsType =
      style === 'breaking' ? 'breaking' : style === 'trending' ? 'trending' : 'regular';
    const raw = params.rawText.trim();
    const extra = (params.extraNotes ?? '').trim();
    const sourceTitle = (params.sourceTitle ?? '').trim();
    const cleanTitle = sourceTitle ? cleanSourceTitleForHeadline(sourceTitle) : '';

    // Isolate ONE coherent story (description FIRST, then headline!).
    const isolated = buildConsistentSingleDraft(raw, {
      language: lang,
      area,
      sourceLabel: params.sourceLabel,
      style: newsType,
    });

    const fallbackSentences = this.extractSentences(raw).filter((s) => !isBoilerplateSentence(s));
    const core =
      isolated?.headline ||
      cleanTitle ||
      this.shorten(fallbackSentences[0] ?? (extra || raw).slice(0, 120), 90);

    const headlines = this.buildDynamicHeadlines({
      core,
      sourceTitle: cleanTitle,
      area: isolated?.locations[0] ?? area,
      lang,
      mode: params.sourceMode,
      style,
      seed: params.shuffleSeed ?? 0,
    });

    const bodyParts: string[] = [];
    if (isolated) {
      // Remove source line temporarily so extra notes appear right before attribution.
      const attributionMarker = lang === 'hi' ? '\n\nस्रोत / संदर्भ:' : '\n\nSource / reference:';
      const attrIdx = isolated.body.indexOf(attributionMarker);
      const mainBody = attrIdx >= 0 ? isolated.body.slice(0, attrIdx) : isolated.body;
      const attrLine = attrIdx >= 0 ? isolated.body.slice(attrIdx + 2) : '';
      bodyParts.push(mainBody);
      if (extra) {
        bodyParts.push(
          lang === 'hi' ? `अतिरिक्त विवरण:\n${extra}` : `Additional context:\n${extra}`,
        );
      }
      if (attrLine) bodyParts.push(attrLine);
    } else {
      bodyParts.push(
        area && !core.toLowerCase().includes(area.toLowerCase())
          ? `${area}: ${core}`
          : core,
      );
      if (extra) {
        bodyParts.push(
          lang === 'hi' ? `अतिरिक्त विवरण:\n${extra}` : `Additional context:\n${extra}`,
        );
      }
      if (params.sourceLabel) {
        bodyParts.push(
          lang === 'hi'
            ? `स्रोत / संदर्भ: ${params.sourceLabel}`
            : `Source / reference: ${params.sourceLabel}`,
        );
      }
    }

    const body = bodyParts.join('\n\n').trim();
    const usedEngine: 'on-device' | 'local-nlp' = 'local-nlp';
    const finalHeadline = headlines[0] ?? core;
    const consistency = validateHeadlineDescriptionConsistency(
      finalHeadline,
      isolated?.sourceText || body,
    );
    const analysis = this.ai.analyzeDraft(finalHeadline, body, lang);
    const locations = isolated?.locations ?? [];
    const keyPoints = isolated
      ? [isolated.shortDescription, ...isolated.detailedDescription.split(/(?<=[।.?!])\s+/).slice(0, 3)].filter(Boolean)
      : fallbackSentences.slice(0, 3);

    return {
      headlines,
      shortNews: isolated?.shortDescription || core,
      keyPoints,
      body,
      suggestedCategory: isolated?.category || analysis.suggestedCategory,
      tags: isolated?.keywords?.length ? isolated.keywords : analysis.tags,
      locations,
      consistency,
      needsLocationConfirmation: locations.length === 0 && !area,
      engine: usedEngine,
    };
  }

  private buildDynamicHeadlines(opts: {
    core: string;
    sourceTitle: string;
    area: string;
    lang: Language;
    mode: StudioSourceMode;
    style: StudioDraftStyle;
    seed: number;
  }): string[] {
    const cleanCore = opts.core.replace(/[।.]+$/, '').trim() || (opts.lang === 'hi' ? 'ताज़ा मुख्य अपडेट' : 'Major local update');
    const titleBase = opts.sourceTitle ? this.shorten(opts.sourceTitle.replace(/[।.]+$/, ''), 82) : cleanCore;
    const loc = opts.area;

    const hiPool =
      opts.style === 'breaking'
        ? [
            loc ? `ताज़ा अपडेट (${loc}): ${cleanCore}` : `ताज़ा अपडेट: ${cleanCore}`,
            `${cleanCore} — ताज़ा जानकारी`,
            loc ? `${loc}: ${cleanCore}, विस्तृत रिपोर्ट` : `${cleanCore}: पढ़ें ताज़ा स्थिति`,
          ]
        : opts.style === 'trending'
          ? [
              `${cleanCore}: जानें 3 बड़ी बातें`,
              loc ? `चर्चा में (${loc}): ${cleanCore}` : `चर्चा में: ${cleanCore}`,
              `${titleBase} — पढ़ें मुख्य बिंदु`,
            ]
          : [
              `${cleanCore}`,
              loc ? `${loc}: ${cleanCore}` : `रिपोर्ट: ${cleanCore}`,
              `ताज़ा अपडेट — ${titleBase}`,
              `${cleanCore}: पढ़ें पूरा विवरण और ताज़ा स्थिति`,
              opts.mode === 'youtube' ? `वीडियो रिपोर्ट: ${titleBase}` : (loc ? `ग्राउंड रिपोर्ट: ${loc} में ${cleanCore}` : `ग्राउंड रिपोर्ट: ${cleanCore}`),
            ];

    const enPool =
      opts.style === 'breaking'
        ? [
            loc ? `Developing (${loc}): ${cleanCore}` : `Developing: ${cleanCore}`,
            `${cleanCore} — Latest update`,
            loc ? `${loc}: ${cleanCore}, key facts` : `${cleanCore}: latest details`,
          ]
        : opts.style === 'trending'
          ? [
              `${cleanCore} — 3 key takeaways`,
              loc ? `Trending in ${loc}: ${cleanCore}` : `Trending: ${cleanCore}`,
              `${titleBase} — What to know`,
            ]
          : [
              `${cleanCore}`,
              loc ? `${loc}: ${cleanCore}` : `Report: ${cleanCore}`,
              `Update: ${titleBase}`,
              `${cleanCore} — Key details you should know`,
              opts.mode === 'youtube' ? `Video Brief: ${titleBase}` : (loc ? `Report from ${loc}: ${cleanCore}` : `Field Report: ${cleanCore}`),
            ];

    const pool = opts.lang === 'hi' ? hiPool : enPool;
    const unique = [...new Set(pool.map((h) => this.shorten(h.trim(), 120)).filter((h) => h.length >= 6))];
    const offset = Math.abs(opts.seed) % Math.max(1, unique.length);
    const rotated = [...unique.slice(offset), ...unique.slice(0, offset)];
    return rotated.slice(0, 3);
  }

  private extractSentences(text: string): string[] {
    return text
      .split(/\n+|(?<=[।.?!])\s+/)
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter((s) => s.length >= 16);
  }

  private buildDetailsParagraph(sentences: string[], raw: string, lang: Language): string {
    if (sentences.length >= 2) {
      return sentences
        .slice(0, 6)
        .map((s) => (s.endsWith('।') || s.endsWith('.') ? s : `${s}${lang === 'hi' ? '।' : '.'}`))
        .join(' ');
    }
    return raw.slice(0, 1400).trim();
  }

  private shorten(text: string, maxLen: number): string {
    if (text.length <= maxLen) return text;
    const cut = text.slice(0, maxLen);
    const lastSpace = cut.lastIndexOf(' ');
    return (lastSpace > maxLen * 0.6 ? cut.slice(0, lastSpace) : cut).trim() + '…';
  }
}
