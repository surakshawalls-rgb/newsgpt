const GDELT_URL = 'https://api.gdeltproject.org/api/v2/doc/doc';
const GOOGLE_NEWS_URL = 'https://news.google.com/rss/search';
const CACHE_DURATION_MS = 5 * 60 * 1000;
const STALE_CACHE_DURATION_MS = 24 * 60 * 60 * 1000;
const REQUEST_INTERVAL_MS = 1500;
// A requested refresh may skip the cache, but not more often than this.
const MIN_REFRESH_AGE_MS = 60 * 1000;
const PAGE_SIZE = 100;
const PROVIDER_TIMEOUT_MS = 8_000;

const cache = new Map();
const inFlight = new Map();
let nextRequestAt = 0;

export function getNewsFromProvider(query, language = 'hi', offset = 0, fresh = false, providers = ['google-news-rss', 'gdelt']) {
  const normalizedQuery = query.trim();
  if (
    !normalizedQuery ||
    normalizedQuery.length > 300 ||
    !['hi', 'en'].includes(language) ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset > 10_000
  ) {
    return Promise.resolve({ status: 400, body: { error: 'Invalid news query.' } });
  }

  const cacheKey = `${providers.join()}:${language}:${normalizedQuery}:${offset}`;
  const cached = cache.get(cacheKey);
  const tooOldForRefresh =
    fresh && cached && Date.now() - (cached.expiresAt - CACHE_DURATION_MS) >= MIN_REFRESH_AGE_MS;
  if (cached && cached.expiresAt > Date.now() && !tooOldForRefresh) {
    return Promise.resolve({ status: 200, body: cached.body });
  }

  const pending = inFlight.get(cacheKey);
  if (pending) return pending;

  const scheduledAt = Math.max(Date.now(), nextRequestAt);
  nextRequestAt = scheduledAt + REQUEST_INTERVAL_MS;
  const request = (async () => {
    const delay = scheduledAt - Date.now();
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));

    let localizedNews = null;
    try {
      let useGdelt = providers.includes('gdelt');
      if (providers[0] === 'gdelt') {
        const first = await tryGdelt(normalizedQuery, language, offset);
        if (first?.articles.length) {
          cacheResponse(cacheKey, first);
          return { status: 200, body: first };
        }
        useGdelt = false;
      }
      if (providers.includes('google-news-rss')) {
        localizedNews = await tryGoogleNews(normalizedQuery, language, offset);
      }
      if (localizedNews?.articles.length) {
        cacheResponse(cacheKey, localizedNews);
        return { status: 200, body: localizedNews };
      }

      if (!useGdelt) {
        if (localizedNews) return cachedNewsFallback(cacheKey, localizedNews);
        return staleOrResponse(cacheKey, { status: 502, body: { error: 'News provider is unavailable.' } });
      }

      const params = new URLSearchParams({
        query: normalizedQuery,
        mode: 'artlist',
        format: 'json',
        maxrecords: String(PAGE_SIZE + 1),
        startrecord: String(offset + 1),
        sort: 'datedesc',
        timespan: '7d',
      });
      const response = await fetch(`${GDELT_URL}?${params.toString()}`, {
        signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
      });
      if (!response.ok) {
        if (localizedNews) {
          return cachedNewsFallback(cacheKey, localizedNews);
        }
        return staleOrResponse(cacheKey, {
          status: response.status,
          body: {
            error:
              response.status === 429
                ? 'News provider is temporarily rate limiting requests.'
                : 'News provider request failed.',
          },
        });
      }

      const responseBody = await response.json();
      const articles = Array.isArray(responseBody?.articles) ? responseBody.articles : [];
      const body = localizeGdeltArticles(
        {
          ...responseBody,
          articles: articles.slice(0, PAGE_SIZE),
          hasMore: articles.length > PAGE_SIZE,
          nextOffset: offset + Math.min(articles.length, PAGE_SIZE),
        },
        language,
      );
      cacheResponse(cacheKey, body);
      return { status: 200, body };
    } catch {
      if (localizedNews) {
        return cachedNewsFallback(cacheKey, localizedNews);
      }
      return staleOrResponse(cacheKey, {
        status: 502,
        body: { error: 'News provider is unavailable.' },
      });
    } finally {
      inFlight.delete(cacheKey);
    }
  })();

  inFlight.set(cacheKey, request);
  return request;
}

/** GDELT when the admin puts it first. Null means: go on to the next provider. */
async function tryGdelt(query, language, offset) {
  try {
    const params = new URLSearchParams({
      query, mode: 'artlist', format: 'json', maxrecords: String(PAGE_SIZE + 1),
      startrecord: String(offset + 1), sort: 'datedesc', timespan: '7d',
    });
    // Shorter wait, so a blocked GDELT still leaves time for Google News.
    const response = await fetch(`${GDELT_URL}?${params}`, { signal: AbortSignal.timeout(4_000) });
    if (!response.ok) return null;
    const data = await response.json();
    const articles = Array.isArray(data?.articles) ? data.articles : [];
    return localizeGdeltArticles(
      {
        ...data,
        articles: articles.slice(0, PAGE_SIZE),
        hasMore: articles.length > PAGE_SIZE,
        nextOffset: offset + Math.min(articles.length, PAGE_SIZE),
      },
      language,
    );
  } catch {
    return null;
  }
}

function localizeGdeltArticles(body, language) {
  if (!body || typeof body !== 'object' || !Array.isArray(body.articles)) return body;

  const expectedLanguages = language === 'en' ? ['english', 'en'] : ['hindi', 'hi'];
  return {
    ...body,
    articles: body.articles.filter((article) => {
      const actualLanguage =
        typeof article?.language === 'string' ? article.language.toLowerCase() : undefined;
      return !actualLanguage || expectedLanguages.includes(actualLanguage);
    }),
  };
}

async function tryGoogleNews(query, language, offset) {
  try {
    return await fetchGoogleNews(query, language, offset);
  } catch {
    return null;
  }
}

function cacheResponse(query, body) {
  const now = Date.now();
  cache.set(query, {
    body,
    expiresAt: now + CACHE_DURATION_MS,
    staleUntil: now + CACHE_DURATION_MS + STALE_CACHE_DURATION_MS,
  });
  if (cache.size > 100) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey) cache.delete(oldestKey);
  }
}

function staleOrResponse(cacheKey, response) {
  const stale = cache.get(cacheKey);
  return stale && stale.staleUntil > Date.now()
    ? { status: 200, body: stale.body }
    : response;
}

function cachedNewsFallback(cacheKey, body) {
  const response = staleOrResponse(cacheKey, { status: 200, body });
  cacheResponse(cacheKey, response.body);
  return response;
}

async function fetchGoogleNews(query, language, offset) {
  const params = new URLSearchParams({
    q: `${query} when:7d`,
    hl: language,
    gl: 'IN',
    ceid: `IN:${language}`,
    start: String(offset),
  });
  const response = await fetch(`${GOOGLE_NEWS_URL}?${params.toString()}`, {
    signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
  });
  if (!response.ok) return null;

  const xml = await response.text();
  const seenUrls = new Set();
  const articles = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)].flatMap(([, item]) => {
    const url = readXmlTag(item, 'link');
    const title = readXmlTag(item, 'title');
    const publishedAt = Date.parse(readXmlTag(item, 'pubDate'));
    const source = item.match(/<source\b[^>]*>([\s\S]*?)<\/source>/i)?.[1];
    const image = item.match(
      /<media:(?:content|thumbnail)\b[^>]*\burl=["']([^"']+)["']/i,
    )?.[1];
    if (!url || !title || Number.isNaN(publishedAt) || seenUrls.has(url)) return [];
    seenUrls.add(url);

    return [{
      url,
      title,
      socialimage: image ? decodeXml(image) : undefined,
      seendate: new Date(publishedAt).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''),
      domain: source ? decodeXml(source) : 'Google News',
      language: language === 'hi' ? 'hindi' : 'english',
    }];
  });

  return {
    articles,
    hasMore: articles.length > 0,
    nextOffset: offset + articles.length,
  };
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