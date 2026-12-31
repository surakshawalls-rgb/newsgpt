export function extractYouTubeVideoId(rawUrl: string): string | null;

export interface YouTubeTranscriptResponse {
  status: number;
  body:
    | {
        videoId: string;
        watchUrl: string;
        title: string;
        author: string;
        thumbnailUrl: string;
        language: string;
        transcript: string;
        hasCaptions: boolean;
      }
    | { error: string };
}

export function getYouTubeTranscript(
  rawUrl: string,
  preferredLang?: 'hi' | 'en',
): Promise<YouTubeTranscriptResponse>;
