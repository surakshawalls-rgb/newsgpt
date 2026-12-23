import { NewsArticle } from '../models/news.models';

/**
 * Rules for the Reels history stack (plain functions, no Angular, easy to test).
 *
 * The feed is a stack that only grows downwards. Reels the reader has already been shown
 * are "frozen": they never move, never disappear and nothing is ever inserted above them.
 * Only the reels further down (not shown yet) may change when new stories arrive.
 */

/** Most reels kept in a session (and saved on the phone). */
export const MAX_STACK = 200;
/** A saved session is used again for this long. After that a fresh feed starts. */
export const SESSION_TTL_MS = 6 * 60 * 60 * 1000;
export const SESSION_KEY = 'newsgpt-reels-session-v1';
/** Above this many reels, only the ones near the screen are drawn in full. */
export const WINDOW_THRESHOLD = 100;
export const WINDOW_RADIUS = 6;

export interface ReelSession {
  v: 1;
  savedAt: number;
  language: 'hi' | 'en';
  areaKey: string;
  index: number;
  furthest: number;
  items: NewsArticle[];
}

/** Two stories are the same story when the id or the link matches. */
function linkKey(article: NewsArticle): string {
  return article.sourceUrl.trim().toLowerCase().replace(/#.*$/, '').replace(/\/+$/, '');
}

/** Removes repeats (same id or same link), keeping the first of each. */
export function dedupeStories(stories: readonly NewsArticle[]): NewsArticle[] {
  const ids = new Set<string>();
  const links = new Set<string>();
  const unique: NewsArticle[] = [];
  for (const story of stories) {
    const link = linkKey(story);
    if (ids.has(story.id) || links.has(link)) continue;
    ids.add(story.id);
    links.add(link);
    unique.push(story);
  }
  return unique;
}

/**
 * How many reels from the top are frozen.
 * - furthest: the lowest reel the reader has reached (0 = the first)
 * - settled: false only while a brand-new feed is still loading and the reader has not moved,
 *   so the very first screen can still be upgraded to the freshest story
 * - keepFirst: audio narration is on, so the first reel must not change under the reader
 * Everything the reader has reached is frozen, plus the next reel (it may be half on screen).
 */
export function frozenCount(furthest: number, length: number, settled: boolean, keepFirst: boolean): number {
  if (!settled && furthest === 0 && !keepFirst) return 0;
  return Math.min(length, Math.max(0, furthest) + 2);
}

/**
 * New feed order after a background load: the frozen top stays exactly as it is, and the
 * incoming stories follow it (repeats of frozen stories are dropped). With keepTail, reels
 * that were already queued below but are missing from the incoming list stay at the end.
 */
export function mergeBelow(
  current: readonly NewsArticle[],
  frozen: number,
  incoming: readonly NewsArticle[],
  keepTail = false,
): NewsArticle[] {
  const head = current.slice(0, frozen);
  const used = new Set<string>(head.flatMap((story) => [story.id, linkKey(story)]));
  const take = (list: readonly NewsArticle[]): NewsArticle[] => {
    const added: NewsArticle[] = [];
    for (const story of list) {
      const link = linkKey(story);
      if (used.has(story.id) || used.has(link)) continue;
      used.add(story.id);
      used.add(link);
      added.push(story);
    }
    return added;
  };
  const tail = take(incoming);
  const leftover = keepTail ? take(current.slice(frozen)) : [];
  return [...head, ...tail, ...leftover].slice(0, Math.max(MAX_STACK, head.length));
}

/** Whether reel number i is drawn in full. Short stacks are always drawn in full. */
export function isNearby(i: number, index: number, length: number): boolean {
  return length <= WINDOW_THRESHOLD || Math.abs(i - index) <= WINDOW_RADIUS;
}

export function areaKey(area: { district: string; state: string } | null | undefined): string {
  return area ? `${area.district}|${area.state}` : '';
}

const isWebUrl = (value: unknown): value is string => {
  if (typeof value !== 'string') return false;
  try {
    const protocol = new URL(value).protocol;
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
};

/** Rebuilds a story from saved data, keeping only known fields and safe links. */
export function sanitizeStory(value: unknown): NewsArticle | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Record<string, unknown>;
  if (
    typeof raw['id'] !== 'string' ||
    typeof raw['headline'] !== 'string' ||
    !isWebUrl(raw['sourceUrl']) ||
    (raw['language'] !== 'hi' && raw['language'] !== 'en')
  ) {
    return null;
  }
  const text = (field: string) => (typeof raw[field] === 'string' ? (raw[field] as string) : '');
  return {
    id: raw['id'],
    headline: raw['headline'],
    summary: text('summary'),
    category: text('category'),
    location: text('location'),
    source: text('source'),
    sourceUrl: raw['sourceUrl'],
    publishedAt: text('publishedAt'),
    language: raw['language'],
    ...(isWebUrl(raw['imageUrl']) && { imageUrl: raw['imageUrl'] }),
    ...(raw['reporter'] === true && { reporter: true }),
    ...(raw['breaking'] === true && { breaking: true }),
  };
}

/** What to save: at most MAX_STACK reels, centred on the reader's position. */
export function buildSnapshot(
  items: readonly NewsArticle[],
  index: number,
  furthest: number,
  language: 'hi' | 'en',
  area: string,
  now: number,
): ReelSession {
  const start =
    items.length > MAX_STACK ? Math.min(Math.max(0, index - 150), items.length - MAX_STACK) : 0;
  const kept = items.slice(start, start + MAX_STACK);
  return {
    v: 1,
    savedAt: now,
    language,
    areaKey: area,
    index: Math.max(0, index - start),
    furthest: Math.max(0, furthest - start),
    items: [...kept],
  };
}

/**
 * Reads a saved session back. Returns null (start a fresh feed) when there is none, it is
 * damaged, older than 6 hours, from the future, or for another language or district.
 */
export function parseSession(
  raw: string | null,
  now: number,
  language: 'hi' | 'en',
  area: string,
): { items: NewsArticle[]; index: number; furthest: number } | null {
  if (!raw) return null;
  let saved: Partial<ReelSession>;
  try {
    saved = JSON.parse(raw) as Partial<ReelSession>;
  } catch {
    return null;
  }
  if (
    saved?.v !== 1 ||
    typeof saved.savedAt !== 'number' ||
    saved.savedAt > now + 60_000 ||
    now - saved.savedAt > SESSION_TTL_MS ||
    saved.language !== language ||
    saved.areaKey !== area ||
    !Array.isArray(saved.items)
  ) {
    return null;
  }
  const items = dedupeStories(
    saved.items.map(sanitizeStory).filter((story): story is NewsArticle => story !== null),
  ).slice(0, MAX_STACK);
  if (!items.length) return null;
  const clamp = (value: unknown) =>
    Math.min(items.length - 1, Math.max(0, Number.isInteger(value) ? (value as number) : 0));
  const index = clamp(saved.index);
  return { items, index, furthest: Math.max(index, clamp(saved.furthest)) };
}
