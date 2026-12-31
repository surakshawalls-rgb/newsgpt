export type SummaryKind = 'source_excerpt' | 'extractive' | 'editorial' | 'headline_only';

export interface NewsArticle {
  id: string;
  headline: string;
  summary: string;
  category: string;
  location: string;
  source: string;
  sourceUrl: string;
  imageUrl?: string;
  publishedAt: string;
  language: 'hi' | 'en';
  breaking?: boolean;
  /** Canonical geo metadata derived from verified editorial field or real text evidence. */
  areaId?: string | null;
  geoScope?: 'local' | 'nearby' | 'state' | 'india' | 'world';
  geoEvidence?: 'editorial' | 'metadata' | 'alias_match' | 'nearby_match' | 'state_match' | 'unverified';
  geoLabel?: string;
  /** Honest provenance of summary text. */
  summaryKind?: SummaryKind;
  /** Original author credit (for reporter/admin-published stories). */
  authorName?: string;
  authorDesignation?: string;
  authorAvatarUrl?: string;
}

export const NEWS_CATEGORIES = [
  'सभी',
  'स्थानीय समाचार',
  'उत्तर प्रदेश',
  'राष्ट्रीय',
  'अंतरराष्ट्रीय',
  'राजनीति',
  'शिक्षा',
  'रोजगार',
  'व्यापार',
  'कृषि',
  'स्वास्थ्य',
  'खेल',
  'प्रौद्योगिकी',
  'मनोरंजन',
  'सरकारी योजनाएं',
] as const;

export const NEWS_TOPIC_KEYS = [
  'all',
  'local-news',
  'uttar-pradesh',
  'national',
  'international',
  'politics',
  'education',
  'jobs',
  'business',
  'agriculture',
  'health',
  'sports',
  'technology',
  'entertainment',
  'government-schemes',
] as const;

export const NEWS_CATEGORY_LABELS_EN = [
  'All',
  'Local news',
  'Uttar Pradesh',
  'National',
  'International',
  'Politics',
  'Education',
  'Jobs',
  'Business',
  'Agriculture',
  'Health',
  'Sports',
  'Technology',
  'Entertainment',
  'Government schemes',
] as const;

export type NewsCategory = (typeof NEWS_CATEGORIES)[number];
