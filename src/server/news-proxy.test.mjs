import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getNewsFromProvider } from './news-proxy.mjs';

test('returns an available empty Google News feed when GDELT rate-limits', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.startsWith('https://news.google.com/')) {
      return new Response('<rss><channel></channel></rss>', { status: 200 });
    }
    if (url.startsWith('https://api.gdeltproject.org/')) {
      return new Response('', { status: 429 });
    }
    throw new Error(`Unexpected provider URL: ${url}`);
  };

  try {
    const result = await getNewsFromProvider('unique empty test query', 'hi', 0);
    assert.equal(result.status, 200);
    assert.deepEqual(result.body.articles, []);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
