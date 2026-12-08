const GDELT_URL = 'https://api.gdeltproject.org/api/v2/doc/doc';
const GOOGLE_NEWS_URL = 'https://news.google.com/rss/search';
const CACHE_DURATION_MS = 5 * 60 * 1000;
const REQUEST_INTERVAL_MS = 1500;

const cache = new Map();
const inFlight = new Map();
let nextRequestAt = 0;

export function getNewsFromProvider(query) {
  const normalizedQuery = query.trim();
  if (!normalizedQuery || normalizedQuery.length > 300) {
    return Promise.resolve({ status: 400, body: { error: 'Invalid news query.' } });
  }

  const cached = cache.get(normalizedQuery);
  if (cached && cached.expiresAt > Date.now()) {
    return Promise.resolve({ status: 200, body: cached.body });
  }

  const pending = inFlight.get(normalizedQuery);
  if (pending) return pending;

  const scheduledAt = Math.max(Date.now(), nextRequestAt);
  nextRequestAt = scheduledAt + REQUEST_INTERVAL_MS;
  const request = (async () => {
    const delay = scheduledAt - Date.now();
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));

    try {
      const params = new URLSearchParams({
        query: normalizedQuery,
        mode: 'artlist',
        format: 'json',
        maxrecords: '30',
        sort: 'datedesc',
      });
      const response = await fetch(`${GDELT_URL}?${params.toString()}`);
      if (!response.ok) {
        if (response.status === 429 || response.status >= 500) {
          const fallback = await tryGoogleNews(normalizedQuery);
          if (fallback) {
            cacheResponse(normalizedQuery, fallback);
            return { status: 200, body: fallback };
          }
        }

        return {
          status: response.status,
          body: {
            error:
              response.status === 429
                ? 'News provider is temporarily rate limiting requests.'
                : 'News provider request failed.',
          },
        };
      }

      const body = await response.json();
      cacheResponse(normalizedQuery, body);
      return { status: 200, body };
    } catch {
      const fallback = await tryGoogleNews(normalizedQuery);
      if (fallback) {
        cacheResponse(normalizedQuery, fallback);
        return { status: 200, body: fallback };
      }
      return { status: 502, body: { error: 'News provider is unavailable.' } };
    } finally {
      inFlight.delete(normalizedQuery);
    }
  })();

  inFlight.set(normalizedQuery, request);
  return request;
}

async function tryGoogleNews(query) {
  try {
    return await fetchGoogleNews(query);
  } catch {
    return null;
  }
}

function cacheResponse(query, body) {
  cache.set(query, { body, expiresAt: Date.now() + CACHE_DURATION_MS });
  if (cache.size > 100) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey) cache.delete(oldestKey);
  }
}

async function fetchGoogleNews(query) {
  const params = new URLSearchParams({
    q: query,
    hl: 'hi',
    gl: 'IN',
    ceid: 'IN:hi',
  });
  const response = await fetch(`${GOOGLE_NEWS_URL}?${params.toString()}`);
  if (!response.ok) return null;

  const xml = await response.text();
  const articles = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)]
    .slice(0, 30)
    .flatMap(([, item]) => {
      const url = readXmlTag(item, 'link');
      const title = readXmlTag(item, 'title');
      const publishedAt = Date.parse(readXmlTag(item, 'pubDate'));
      const source = item.match(/<source\b[^>]*>([\s\S]*?)<\/source>/i)?.[1];
      if (!url || !title || Number.isNaN(publishedAt)) return [];

      return [{
        url,
        title,
        seendate: new Date(publishedAt).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''),
        domain: source ? decodeXml(source) : 'Google News',
        language: 'hindi',
      }];
    });

  return { articles };
}

function readXmlTag(xml, tag) {
  const value = xml.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'i'))?.[1] ?? '';
  return decodeXml(value.replace(/<!\[CDATA\[|\]\]>/g, '').trim());
}

function decodeXml(value) {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number.parseInt(code, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}
