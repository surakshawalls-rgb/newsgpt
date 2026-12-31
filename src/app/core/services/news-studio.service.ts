import { isPlatformBrowser } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { firstValueFrom, timeout } from 'rxjs';
import { appConfig } from '../config/app.config';
import type { Language } from './language.service';
import { NewsAiService } from './news-ai.service';

export type StudioSourceMode = 'write' | 'scan' | 'image' | 'screenshot' | 'youtube';
export type OcrLangMode = 'hin+eng' | 'hin' | 'eng';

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
  language: string;
  transcript: string;
  hasCaptions: boolean;
}

export interface StudioDraftResult {
  headlines: string[];
  body: string;
  suggestedCategory: string;
  tags: string[];
  engine: 'on-device' | 'local-nlp';
}

const YOUTUBE_API_URL = `${Capacitor.isNativePlatform() ? appConfig.webAppUrl : ''}/api/youtube-transcript`;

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
  ): Promise<YouTubeTranscriptResult> {
    const params = new HttpParams().set('url', videoUrl.trim()).set('language', language);
    return firstValueFrom(
      this.http.get<YouTubeTranscriptResult>(YOUTUBE_API_URL, { params }).pipe(timeout(15_000)),
    );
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
   * Turns raw OCR text, image captions, screenshot text, or YouTube transcript into
   * 3 dynamic headline options + a structured bilingual news article draft,
   * optionally weaving in the reporter/admin's extra words!
   */
  async draftFromSource(params: {
    sourceMode: StudioSourceMode;
    rawText: string;
    language: Language;
    area?: string;
    extraNotes?: string;
    sourceLabel?: string;
    sourceTitle?: string;
    shuffleSeed?: number;
  }): Promise<StudioDraftResult> {
    const lang = params.language;
    const area = (params.area ?? '').trim() || (lang === 'hi' ? 'भदोही' : 'Bhadohi');
    const raw = params.rawText.trim();
    const extra = (params.extraNotes ?? '').trim();
    const sourceTitle = (params.sourceTitle ?? '').trim();

    const sentences = this.extractSentences(raw);
    const keySentence = sentences[0] ?? sourceTitle ?? (extra || raw).slice(0, 140);
    const conciseCore = this.shorten(keySentence.replace(/\s+/g, ' '), 82);
    const secondSentence = sentences[1] ? this.shorten(sentences[1], 160) : '';

    // Attempt Chrome built-in Summarizer when available on supported devices
    let onDeviceSummary = '';
    let usedEngine: 'on-device' | 'local-nlp' = 'local-nlp';
    if (this.ai.onDeviceAvailable() && raw.length > 100) {
      const globalObj = globalThis as unknown as {
        Summarizer?: { create?: (o?: Record<string, unknown>) => Promise<{ summarize: (t: string) => Promise<string>; destroy?: () => void }> };
        ai?: { summarizer?: { create?: (o?: Record<string, unknown>) => Promise<{ summarize: (t: string) => Promise<string>; destroy?: () => void }> } };
      };
      const api = globalObj.Summarizer ?? globalObj.ai?.summarizer;
      if (api?.create) {
        try {
          const session = await api.create({
            type: 'tl;dr',
            format: 'plain-text',
            length: 'medium',
            expectedInputLanguages: [lang],
          });
          try {
            const out = await session.summarize(raw.slice(0, 4000));
            if (out?.trim()) {
              onDeviceSummary = out.trim();
              usedEngine = 'on-device';
            }
          } finally {
            session.destroy?.();
          }
        } catch {
          // Cleanly fall back to deterministic local drafting.
        }
      }
    }

    const headlines = this.buildDynamicHeadlines({
      core: conciseCore,
      sourceTitle,
      area,
      lang,
      mode: params.sourceMode,
      seed: params.shuffleSeed ?? 0,
    });

    const leadLine =
      onDeviceSummary ||
      (lang === 'hi'
        ? `${area}: ${conciseCore}${conciseCore.endsWith('।') ? '' : '।'}`
        : `${area}: ${conciseCore}${conciseCore.endsWith('.') ? '' : '.'}`);

    const detailsBlock = this.buildDetailsParagraph(sentences, raw, lang);
    const bodyParts: string[] = [leadLine];

    if (secondSentence && !leadLine.includes(secondSentence)) {
      bodyParts.push(secondSentence);
    }

    if (extra) {
      bodyParts.push(
        lang === 'hi'
          ? `अतिरिक्त विवरण:\n${extra}`
          : `Additional context:\n${extra}`,
      );
    }

    if (detailsBlock && detailsBlock !== leadLine) {
      bodyParts.push(
        lang === 'hi'
          ? `मुख्य विवरण:\n${detailsBlock}`
          : `Key details:\n${detailsBlock}`,
      );
    }

    if (params.sourceLabel) {
      bodyParts.push(
        lang === 'hi'
          ? `स्रोत / संदर्भ: ${params.sourceLabel}`
          : `Source / reference: ${params.sourceLabel}`,
      );
    }

    const body = bodyParts.join('\n\n').trim();
    const analysis = this.ai.analyzeDraft(headlines[0] ?? conciseCore, body, lang);

    return {
      headlines,
      body,
      suggestedCategory: analysis.suggestedCategory,
      tags: analysis.tags,
      engine: usedEngine,
    };
  }

  private buildDynamicHeadlines(opts: {
    core: string;
    sourceTitle: string;
    area: string;
    lang: Language;
    mode: StudioSourceMode;
    seed: number;
  }): string[] {
    const cleanCore = opts.core.replace(/[।.]+$/, '').trim() || (opts.lang === 'hi' ? 'ताज़ा मुख्य अपडेट' : 'Major local update');
    const titleBase = opts.sourceTitle ? this.shorten(opts.sourceTitle.replace(/[।.]+$/, ''), 82) : cleanCore;

    const hiPool = [
      `${cleanCore}`,
      `${opts.area} से बड़ी खबर: ${cleanCore}`,
      `ताज़ा अपडेट — ${titleBase}`,
      `${opts.area}: ${cleanCore}, जानें मुख्य बातें`,
      `${cleanCore}: पढ़ें पूरा विवरण और ताज़ा स्थिति`,
      opts.mode === 'youtube' ? `वीडियो रिपोर्ट: ${titleBase}` : `ग्राउंड रिपोर्ट: ${opts.area} में ${cleanCore}`,
    ];

    const enPool = [
      `${cleanCore}`,
      `${opts.area} Update: ${cleanCore}`,
      `Developing: ${titleBase}`,
      `${cleanCore} — Key details you should know`,
      `${opts.area} Report: ${cleanCore}`,
      opts.mode === 'youtube' ? `Video Brief: ${titleBase}` : `Latest from ${opts.area}: ${cleanCore}`,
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
