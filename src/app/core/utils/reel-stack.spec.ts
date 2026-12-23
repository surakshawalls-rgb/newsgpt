import { NewsArticle } from '../models/news.models';
import {
  MAX_STACK,
  SESSION_TTL_MS,
  areaKey,
  buildSnapshot,
  dedupeStories,
  frozenCount,
  isNearby,
  mergeBelow,
  parseSession,
  sanitizeStory,
} from './reel-stack';

const story = (id: string, extra: Partial<NewsArticle> = {}): NewsArticle => ({
  id,
  headline: `Story ${id}`,
  summary: '',
  category: 'News',
  location: '',
  source: 'Daily',
  sourceUrl: `https://example.com/${id}`,
  publishedAt: '2026-01-01T00:00:00Z',
  language: 'en',
  ...extra,
});
const many = (count: number, prefix = 's') => Array.from({ length: count }, (_, i) => story(`${prefix}${i}`));
const ids = (list: NewsArticle[]) => list.map((item) => item.id);
const NOW = Date.parse('2026-12-22T10:00:00Z');

describe('reel stack', () => {
  it('removes repeats by id and by link, keeping the first', () => {
    const list = [story('a'), story('a'), story('b', { sourceUrl: 'https://example.com/A/' }), story('c')];
    expect(ids(dedupeStories(list))).toEqual(['a', 'c']);
  });

  it('freezes everything the reader reached plus the next reel', () => {
    expect(frozenCount(0, 20, true, false)).toBe(2);
    expect(frozenCount(8, 20, true, false)).toBe(10);
    expect(frozenCount(8, 5, true, false)).toBe(5);
    expect(frozenCount(0, 0, true, false)).toBe(0);
  });

  it('lets only the first screen of a brand-new feed change while it loads', () => {
    expect(frozenCount(0, 10, false, false)).toBe(0);
    expect(frozenCount(0, 10, false, true)).toBe(2); // narration on: keep the first reel
    expect(frozenCount(1, 10, false, false)).toBe(3); // reader moved: frozen
  });

  it('keeps shown reels exactly in place and puts new stories below them', () => {
    const current = many(12);
    const fresh = [story('new1'), story('new2')];
    const incoming = [...fresh, ...current.slice(5), ...current.slice(0, 5)];
    const merged = mergeBelow(current, 10, incoming);
    expect(ids(merged.slice(0, 10))).toEqual(ids(current.slice(0, 10)));
    expect(ids(merged.slice(10, 12))).toEqual(['new1', 'new2']);
    expect(new Set(ids(merged)).size).toBe(merged.length);
  });

  it('never inserts anything above the frozen reels, even the newest story', () => {
    const current = many(4);
    const merged = mergeBelow(current, 4, [story('breaking', { publishedAt: '2026-12-22T09:59:00Z' }), ...current]);
    expect(ids(merged)).toEqual(['s0', 's1', 's2', 's3', 'breaking']);
  });

  it('can keep queued reels that the new batch does not mention', () => {
    const current = many(6);
    const merged = mergeBelow(current, 2, [story('n1')], true);
    expect(ids(merged)).toEqual(['s0', 's1', 'n1', 's2', 's3', 's4', 's5']);
    expect(ids(mergeBelow(current, 2, [story('n1')], false))).toEqual(['s0', 's1', 'n1']);
  });

  it('replaces everything when nothing is frozen', () => {
    expect(ids(mergeBelow(many(3), 0, [story('x'), story('x'), story('y')]))).toEqual(['x', 'y']);
  });

  it('caps the stack but never cuts into frozen reels', () => {
    expect(mergeBelow(many(10), 2, many(300, 'n')).length).toBe(MAX_STACK);
    expect(mergeBelow(many(250), 250, many(10, 'n')).length).toBe(250);
  });

  it('draws only nearby reels once the stack is long', () => {
    expect(isNearby(90, 0, 50)).toBe(true);
    expect(isNearby(50, 10, 150)).toBe(false);
    expect(isNearby(16, 10, 150)).toBe(true);
    expect(isNearby(17, 10, 150)).toBe(false);
  });
});

describe('saved reel session', () => {
  const save = (items: NewsArticle[], index: number, furthest = index, language: 'hi' | 'en' = 'en', area = '') =>
    JSON.stringify(buildSnapshot(items, index, furthest, language, area, NOW));

  it('brings back the same reels, place and furthest reel', () => {
    const items = many(30);
    const restored = parseSession(save(items, 7, 12), NOW + 60_000, 'en', '');
    expect(ids(restored!.items)).toEqual(ids(items));
    expect(restored!.index).toBe(7);
    expect(restored!.furthest).toBe(12);
  });

  it('starts fresh after 6 hours, for another language or district, or if damaged', () => {
    const raw = save(many(5), 2, 2, 'en', areaKey({ district: 'Bhadohi', state: 'UP' }));
    const here = areaKey({ district: 'Bhadohi', state: 'UP' });
    expect(parseSession(raw, NOW + SESSION_TTL_MS - 1000, 'en', here)).not.toBeNull();
    expect(parseSession(raw, NOW + SESSION_TTL_MS + 1000, 'en', here)).toBeNull();
    expect(parseSession(raw, NOW, 'hi', here)).toBeNull();
    expect(parseSession(raw, NOW, 'en', areaKey({ district: 'Varanasi', state: 'UP' }))).toBeNull();
    expect(parseSession(raw, NOW, 'en', '')).toBeNull();
    expect(parseSession('{not json', NOW, 'en', '')).toBeNull();
    expect(parseSession(null, NOW, 'en', '')).toBeNull();
    expect(parseSession(JSON.stringify({ v: 2 }), NOW, 'en', '')).toBeNull();
  });

  it('ignores a session saved in the future (wrong clock)', () => {
    expect(parseSession(save(many(3), 1), NOW - 10 * 60_000, 'en', '')).toBeNull();
  });

  it('drops damaged or unsafe stories and keeps the rest', () => {
    const raw = JSON.stringify({
      v: 1, savedAt: NOW, language: 'en', areaKey: '', index: 1, furthest: 1,
      items: [story('a'), { id: 'bad' }, story('b', { sourceUrl: 'javascript:alert(1)' }), story('c')],
    });
    expect(ids(parseSession(raw, NOW, 'en', '')!.items)).toEqual(['a', 'c']);
  });

  it('keeps only web links and known fields of a story', () => {
    const clean = sanitizeStory({ ...story('x'), imageUrl: 'javascript:alert(1)', extra: '<b>x</b>', reporter: true });
    expect(clean).not.toBeNull();
    expect('imageUrl' in clean!).toBe(false);
    expect('extra' in clean!).toBe(false);
    expect(clean!.reporter).toBe(true);
    expect(sanitizeStory({ ...story('y'), imageUrl: 'https://img.example.com/a.jpg' })!.imageUrl).toBe('https://img.example.com/a.jpg');
    expect(sanitizeStory(null)).toBeNull();
  });

  it('saves at most 200 reels, centred on the reader, with the place adjusted', () => {
    const items = many(500);
    const snap = buildSnapshot(items, 300, 320, 'en', '', NOW);
    expect(snap.items.length).toBe(MAX_STACK);
    expect(snap.items[snap.index].id).toBe('s300');
    expect(snap.items[snap.furthest].id).toBe('s320');
    const near = buildSnapshot(items, 10, 10, 'en', '', NOW);
    expect(near.items[0].id).toBe('s0');
    expect(near.index).toBe(10);
  });
});
