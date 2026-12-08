import { afterEach, describe, expect, it, vi } from 'vitest';
import { getNewsFromProvider } from './news-proxy.mjs';

describe('news provider proxy', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('falls back to Google News RSS when GDELT rate-limits the request', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 429 })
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

    const result = await getNewsFromProvider(`fallback test ${Date.now()}`);
    const articles = (result.body as { articles: Array<{ title: string; domain: string }> })
      .articles;

    expect(result.status).toBe(200);
    expect(articles[0].title).toContain('स्थानीय खबर');
    expect(articles[0].domain).toBe('समाचार स्रोत');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
