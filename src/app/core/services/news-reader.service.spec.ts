import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NewsArticle } from '../models/news.models';
import { NewsReaderService } from './news-reader.service';

let currentUtterance: MockUtterance | undefined;
const availableVoices: SpeechSynthesisVoice[] = [];
const speechSynthesis = {
  cancel: vi.fn(),
  getVoices: vi.fn(() => availableVoices),
  speak: vi.fn((utterance: MockUtterance) => {
    currentUtterance = utterance;
  }),
};

class MockUtterance {
  text = '';
  lang = '';
  rate = 1;
  pitch = 1;
  volume = 1;
  voice: SpeechSynthesisVoice | null = null;
  onend: ((event: SpeechSynthesisEvent) => void) | null = null;
  onerror: ((event: SpeechSynthesisErrorEvent) => void) | null = null;
}

describe('NewsReaderService', () => {
  let service: NewsReaderService;

  beforeEach(() => {
    currentUtterance = undefined;
    availableVoices.length = 0;
    localStorage.removeItem('newsgpt-reader-voice:hi');
    localStorage.removeItem('newsgpt-reader-voice:en');
    speechSynthesis.cancel.mockReset();
    speechSynthesis.getVoices.mockReset().mockReturnValue(availableVoices);
    speechSynthesis.speak.mockReset().mockImplementation((utterance) => {
      currentUtterance = utterance;
    });
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: speechSynthesis,
    });
    vi.stubGlobal('SpeechSynthesisUtterance', MockUtterance);
    TestBed.configureTestingModule({});
    service = TestBed.inject(NewsReaderService);
  });

  it('reads the headline and summary in the article language', async () => {
    speechSynthesis.speak.mockImplementation((utterance) => {
      currentUtterance = utterance;
      utterance.onend?.({} as SpeechSynthesisEvent);
    });

    await service.toggle(article);

    expect(speechSynthesis.speak).toHaveBeenCalledOnce();
    expect(currentUtterance?.text).toBe('ताज़ा खबर. पूरी जानकारी');
    expect(currentUtterance?.lang).toBe('hi-IN');
    expect(service.activeArticleId()).toBeNull();
  });

  it('uses the Indian English locale when reading English with the device voice', async () => {
    speechSynthesis.speak.mockImplementation((utterance) => {
      currentUtterance = utterance;
      utterance.onend?.({} as SpeechSynthesisEvent);
    });

    await service.toggle({ ...article, id: 'english-story', language: 'en' });

    expect(currentUtterance?.lang).toBe('en-IN');
    expect(currentUtterance?.voice).toBeNull();
  });

  it('uses and saves a selected voice for its language', async () => {
    const voice: SpeechSynthesisVoice = {
      default: false,
      lang: 'hi-IN',
      localService: true,
      name: 'Hindi voice',
      voiceURI: 'device-hindi-voice',
    };
    availableVoices.push(voice);
    speechSynthesis.speak.mockImplementation((utterance) => {
      currentUtterance = utterance;
      utterance.onend?.({} as SpeechSynthesisEvent);
    });

    await service.loadVoices();
    service.selectVoice('hi', voice.voiceURI);
    await service.toggle(article);

    expect(service.voicesFor('hi')).toEqual([
      { name: voice.name, lang: voice.lang, voiceURI: voice.voiceURI },
    ]);
    expect(service.selectedVoices().hi).toBe(voice.voiceURI);
    expect(localStorage.getItem('newsgpt-reader-voice:hi')).toBe(voice.voiceURI);
    expect(currentUtterance?.voice).toBe(voice);
  });

  it('stops an active story and clears its state', async () => {
    speechSynthesis.speak.mockImplementation(() => {});

    const speaking = service.toggle(article);
    await vi.waitFor(() => expect(speechSynthesis.speak).toHaveBeenCalledOnce());
    expect(service.activeArticleId()).toBe(article.id);
    speechSynthesis.cancel.mockClear();
    speechSynthesis.cancel.mockImplementation(() => {
      currentUtterance?.onend?.({} as SpeechSynthesisEvent);
    });
    await service.stop();

    expect(speechSynthesis.cancel).toHaveBeenCalledOnce();
    expect(service.activeArticleId()).toBeNull();
    void speaking;
  });
});

const article: NewsArticle = {
  id: 'hindi-story',
  headline: 'ताज़ा खबर',
  summary: 'पूरी जानकारी',
  category: 'राष्ट्रीय',
  location: '',
  source: 'Example News',
  sourceUrl: 'https://example.com/story',
  publishedAt: '2026-12-20T12:00:00.000Z',
  language: 'hi',
};
