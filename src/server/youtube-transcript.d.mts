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

export interface YouTubeTranscriptSuccessBody {
  videoId: string;
  watchUrl: string;
  title: string;
  author: string;
  thumbnailUrl: string;
  durationSecs: number;
  language: string;
  requestedLanguage: string;
  languageFallback: boolean;
  availableLanguages: string[];
  transcript: string;
  hasCaptions: boolean;
  quality: 'ok' | 'needs_review';
  partial: boolean;
  range: { startSec: number; endSec: number };
  segments: TranscriptSegment[];
  topics: TranscriptTopicRange[];
  totalWords: number;
  cached: boolean;
}

export interface YouTubeTranscriptResponse {
  status: number;
  body:
    | YouTubeTranscriptSuccessBody
    | { error: { code: string; message: string } | string };
}

export function extractYouTubeVideoId(rawUrl: string): string | null;

export function verifyStaffAuth(
  authHeader: string | undefined,
): Promise<{ ok: boolean; userId?: string; role?: string; code?: string; message?: string }>;

export function getYouTubeTranscript(
  rawUrl: string,
  preferredLang?: 'hi' | 'en',
  options?: { userId?: string; startSec?: number; endSec?: number; skipCache?: boolean },
): Promise<YouTubeTranscriptResponse>;
