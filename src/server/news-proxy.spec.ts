import { afterEach, describe, expect, it, vi } from 'vitest';
import { getNewsFromProvider } from './news-proxy.mjs';

describe('news provider proxy', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('uses Google News RSS as the primary source for recent Hindi results', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        text: async () => `
          <rss><channel><item>
            <title><![CDATA[स्थानीय खबर - समाचार स्रोत]]></title>
            <link>https://news.google.com/articles/example</link>
            <pubDate>Mon, 08 Dec 2026 12:00:00 GMT</pubDate>
            <source url="https://example.com">समाचार स्रोत</source>
          </item></channel></rss>
        `,
      });
    vi.stubGlobal('fetch', fetchMock);

    const result = await getNewsFromProvider(`Hindi RSS test ${Date.now()}`, 'hi');
    const rssRequest = new URL(String(fetchMock.mock.calls[0][0]));
    const articles = (result.body as { articles: Array<{ title: string; domain: string }> })
      .articles;

    expect(rssRequest.searchParams.get('hl')).toBe('hi');
    expect(rssRequest.searchParams.get('ceid')).toBe('IN:hi');
    expect(rssRequest.searchParams.get('q')).toContain('when:7d');
    expect(articles[0].title).toContain('स्थानीय खबर');
    expect(articles[0].domain).toBe('समाचार स्रोत');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('uses the selected English locale for Google News RSS', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      text: async () => `
        <rss><channel><item>
          <title>English business headline</title>
          <link>https://news.google.com/articles/english-example</link>
          <pubDate>Mon, 08 Dec 2026 12:00:00 GMT</pubDate>
          <source url="https://example.com">Example News</source>
        </item></channel></rss>
      `,
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await getNewsFromProvider(`English RSS test ${Date.now()}`, 'en');
    const rssRequest = new URL(String(fetchMock.mock.calls[0][0]));
    const articles = (result.body as { articles: Array<{ language: string }> }).articles;

    expect(rssRequest.searchParams.get('hl')).toBe('en');
    expect(rssRequest.searchParams.get('ceid')).toBe('IN:en');
    expect(rssRequest.searchParams.get('q')).toContain('when:7d');
    expect(articles[0].language).toBe('english');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('returns the provider’s available article count instead of truncating at thirty', async () => {
    const items = Array.from({ length: 34 }, (_, index) => `
      <item>
        <title>Business headline ${index}</title>
        <link>https://example.com/story-${index}</link>
        <pubDate>Mon, 08 Dec 2026 12:00:00 GMT</pubDate>
        <source url="https://example.com">Example News</source>
      </item>
    `).join('');
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      text: async () => `<rss><channel>${items}</channel></rss>`,
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await getNewsFromProvider(`variable count test ${Date.now()}`, 'en');
    const articles = (result.body as { articles: unknown[] }).articles;

    expect(articles).toHaveLength(34);
  });

  it('requests later Google News pages and extracts supplied image URLs', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      text: async () => `
        <rss><channel><item>
          <title>Next page headline</title>
          <link>https://news.google.com/articles/next-page</link>
          <pubDate>Mon, 08 Dec 2026 12:00:00 GMT</pubDate>
          <source>Example News</source>
          <media:thumbnail url="https://example.com/news-image.jpg" />
        </item></channel></rss>
      `,
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await getNewsFromProvider(`page offset test ${Date.now()}`, 'en', 100);
    const rssRequest = new URL(String(fetchMock.mock.calls[0][0]));
    const body = result.body as {
      articles: Array<{ socialimage: string }>;
      hasMore: boolean;
      nextOffset: number;
    };

    expect(rssRequest.searchParams.get('start')).toBe('100');
    expect(body.articles[0].socialimage).toBe('https://example.com/news-image.jpg');
    expect(body.hasMore).toBe(true);
    expect(body.nextOffset).toBe(101);
  });

  it('filters GDELT results to the selected language when RSS is unavailable', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          articles: [
            { title: 'English story', language: 'english' },
            { title: 'हिंदी खबर', language: 'hindi' },
          ],
        }),
      });
    vi.stubGlobal('fetch', fetchMock);

    const result = await getNewsFromProvider(`GDELT language test ${Date.now()}`, 'en', 200);
    const articles = (result.body as { articles: Array<{ title: string }> }).articles;
    const gdeltRequest = new URL(String(fetchMock.mock.calls[1][0]));

    expect(articles.map((article) => article.title)).toEqual(['English story']);
    expect(gdeltRequest.searchParams.get('timespan')).toBe('7d');
    expect(gdeltRequest.searchParams.get('startrecord')).toBe('201');
    expect(gdeltRequest.searchParams.get('maxrecords')).toBe('101');
  });

  it('serves recently cached stories when the providers are rate limiting', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        text: async () => `
          <rss><channel><item>
            <title>Cached business headline</title>
            <link>https://example.com/cached-story</link>
            <pubDate>Mon, 08 Dec 2026 12:00:00 GMT</pubDate>
            <source url="https://example.com">Example News</source>
          </item></channel></rss>
        `,
      })
      .mockResolvedValueOnce({ ok: false, status: 429 })
      .mockResolvedValueOnce({ ok: false, status: 429 });
    vi.stubGlobal('fetch', fetchMock);
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 60_000);

    const query = `cached rate-limit test ${Date.now()}`;
    const first = await getNewsFromProvider(query, 'en');
    vi.setSystemTime(Date.now() + 6 * 60 * 1000);
    const second = await getNewsFromProvider(query, 'en');
    const articles = (second.body as { articles: Array<{ title: string }> }).articles;

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(articles[0].title).toBe('Cached business headline');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
