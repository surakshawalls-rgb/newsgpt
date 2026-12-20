import { Injectable, signal } from '@angular/core';
import type { NewsArticle } from '../models/news.models';
import type { Language } from './language.service';

export interface NewsReaderVoice {
  name: string;
  lang: string;
  voiceURI: string;
}

@Injectable({ providedIn: 'root' })
export class NewsReaderService {
  readonly activeArticleId = signal<string | null>(null);
  readonly voices = signal<NewsReaderVoice[]>([]);
  readonly voicesLoaded = signal(false);
  readonly voicesLoading = signal(false);
  readonly selectedVoices = signal<Record<Language, string>>({
    hi: this.readVoice('hi'),
    en: this.readVoice('en'),
  });

  // A cancelled utterance can complete after the same article has restarted.
  private playbackVersion = 0;

  async toggle(article: NewsArticle): Promise<void> {
    if (this.activeArticleId() === article.id) {
      await this.stop();
      return;
    }

    if (this.activeArticleId()) await this.stop();

    const version = ++this.playbackVersion;
    this.activeArticleId.set(article.id);
    try {
      const { TextToSpeech } = await import('@capacitor-community/text-to-speech');
      if (version !== this.playbackVersion) return;
      const text = [article.headline, article.summary].filter(Boolean).join('. ');
      const selectedVoiceURI = this.selectedVoices()[article.language];
      let voice: number | undefined;
      if (selectedVoiceURI) {
        const { voices } = await TextToSpeech.getSupportedVoices();
        if (version !== this.playbackVersion) return;
        const selectedIndex = voices.findIndex(
          (availableVoice) => availableVoice.voiceURI === selectedVoiceURI,
        );
        if (selectedIndex >= 0) voice = selectedIndex;
      }
      await TextToSpeech.speak({
        text,
        lang: article.language === 'hi' ? 'hi-IN' : 'en-IN',
        rate: 0.95,
        queueStrategy: 0,
        voice,
      });
    } finally {
      if (version === this.playbackVersion) this.activeArticleId.set(null);
    }
  }

  async stop(): Promise<void> {
    if (!this.activeArticleId()) return;
    this.playbackVersion++;
    this.activeArticleId.set(null);
    const { TextToSpeech } = await import('@capacitor-community/text-to-speech');
    await TextToSpeech.stop();
  }

  async loadVoices(force = false): Promise<void> {
    if ((!force && this.voicesLoaded()) || this.voicesLoading()) return;
    this.voicesLoading.set(true);
    try {
      const { TextToSpeech } = await import('@capacitor-community/text-to-speech');
      const { voices } = await TextToSpeech.getSupportedVoices();
      this.voices.set(
        voices.map(({ name, lang, voiceURI }) => ({ name, lang, voiceURI })),
      );
      this.voicesLoaded.set(true);
    } finally {
      this.voicesLoading.set(false);
    }
  }

  voicesFor(language: Language): NewsReaderVoice[] {
    return this.voices().filter((voice) => voice.lang.toLowerCase().startsWith(language));
  }

  hasVoiceForLocale(locale: string): boolean {
    const normalizedLocale = locale.toLowerCase();
    return this.voices().some((voice) => {
      const voiceLocale = voice.lang.toLowerCase();
      return voiceLocale === normalizedLocale || voiceLocale.startsWith(`${normalizedLocale}-`);
    });
  }

  selectVoice(language: Language, voiceURI: string): void {
    if (voiceURI && !this.voices().some((voice) => voice.voiceURI === voiceURI)) {
      throw new Error('The selected speech voice is not available on this device.');
    }

    const selectedVoices = { ...this.selectedVoices(), [language]: voiceURI };
    this.selectedVoices.set(selectedVoices);
    try {
      const key = this.storageKey(language);
      if (voiceURI) localStorage.setItem(key, voiceURI);
      else localStorage.removeItem(key);
    } catch {
      // The selected voice remains active for this session if storage is unavailable.
    }
  }

  private readVoice(language: Language): string {
    try {
      return localStorage.getItem(this.storageKey(language)) ?? '';
    } catch {
      return '';
    }
  }

  private storageKey(language: Language): string {
    return `newsgpt-reader-voice:${language}`;
  }
}
