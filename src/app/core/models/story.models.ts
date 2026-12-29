import { NEWS_CATEGORIES, NEWS_CATEGORY_LABELS_EN, NEWS_TOPIC_KEYS } from './news.models';

export type StoryStatus = 'draft' | 'pending_review' | 'published' | 'archived' | 'rejected';

/** Topics a reporter may choose. "all" is a feed filter, not a topic. */
export const STORY_TOPIC_KEYS = NEWS_TOPIC_KEYS.filter((key) => key !== 'all');

export const STORY_LIMITS = {
  headlineMin: 5,
  headlineMax: 200,
  contentMin: 50,
  contentMax: 20000,
  areaMax: 80,
} as const;

export interface ReporterProfile {
  display_name: string;
  coverage_area: string | null;
  preferred_language: 'hi' | 'en';
}

export interface Story {
  id: string;
  headline: string;
  content: string | null;
  language: 'hi' | 'en';
  feed_topic: string;
  area: string | null;
  author: string | null;
  image_path: string | null;
  image_url: string | null;
  publication_status: StoryStatus;
  rejection_reason: string | null;
  created_at: string;
  updated_at: string;
  submitted_at: string | null;
  reviewed_at: string | null;
}

export const STORY_COLUMNS =
  'id,headline,content,language,feed_topic,area,author,image_path,image_url,publication_status,rejection_reason,created_at,updated_at,submitted_at,reviewed_at';

export interface StoryInput {
  id: string | null;
  headline: string;
  content: string;
  category: string;
  area: string;
  language: 'hi' | 'en';
  imagePath: string | null;
}

export type SaveFailure = 'invalid' | 'locked' | 'limit' | 'trial' | 'denied' | 'failed';
export type SaveResult =
  | { ok: true; id: string; status: StoryStatus }
  | { ok: false; reason: SaveFailure };

/** Topic name for display. Falls back to the key for an unknown topic. */
export function topicLabel(key: string, language: 'hi' | 'en'): string {
  const index = NEWS_TOPIC_KEYS.findIndex((topic) => topic === key);
  if (index < 0) return key;
  return language === 'hi' ? NEWS_CATEGORIES[index] : NEWS_CATEGORY_LABELS_EN[index];
}

export function statusLabel(status: StoryStatus, language: 'hi' | 'en'): string {
  const labels: Record<StoryStatus, [string, string]> = {
    draft: ['ड्राफ्ट', 'Draft'],
    pending_review: ['समीक्षा में', 'In review'],
    published: ['प्रकाशित', 'Published'],
    archived: ['संग्रहीत', 'Archived'],
    rejected: ['अस्वीकृत', 'Rejected'],
  };
  return labels[status][language === 'hi' ? 0 : 1];
}

/** Drafts and rejected stories can be edited; everything else is locked. */
export function isEditable(status: StoryStatus): boolean {
  return status === 'draft' || status === 'rejected';
}
