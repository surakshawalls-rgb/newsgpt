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
}

export const NEWS_CATEGORIES = [
  'सभी',
  'स्थानीय समाचार',
  'उत्तर प्रदेश',
  'राष्ट्रीय',
  'राजनीति',
  'शिक्षा',
  'रोजगार',
  'व्यापार',
  'कृषि',
  'स्वास्थ्य',
  'खेल',
] as const;

export type NewsCategory = (typeof NEWS_CATEGORIES)[number];
