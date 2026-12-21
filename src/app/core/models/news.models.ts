export interface NewsArticle {
  reporter?: boolean;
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
