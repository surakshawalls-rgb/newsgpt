export default async function handler(request, response) {
  try {
    await run(request, response);
  } catch (error) {
    console.error('news api failed', error);
    response.writeHead(502, {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json',
    });
    response.end(JSON.stringify({ error: 'News provider is unavailable.' }));
  }
}

async function run(request, response) {
  const { getNewsFromProvider } = await import('../src/server/news-proxy.mjs');
  // Lets the Android app (served from https://localhost) read this API.
  response.setHeader('Vary', 'Origin');
  if (request.headers.origin === 'https://localhost') {
    response.setHeader('Access-Control-Allow-Origin', 'https://localhost');
  }

  if (request.method !== 'GET') {
    response.writeHead(405, { Allow: 'GET', 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ error: 'Method not allowed.' }));
    return;
  }

  const url = new URL(request.url ?? '/', 'http://localhost');
  const query = url.searchParams.get('query');
  const language = url.searchParams.get('language') ?? 'hi';
  const offset = Number(url.searchParams.get('offset') ?? 0);
  if (
    !query ||
    (language !== 'hi' && language !== 'en') ||
    !Number.isSafeInteger(offset) ||
    offset < 0
  ) {
    response.writeHead(400, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ error: 'A query, language, and valid offset are required.' }));
    return;
  }

  const providers = await readProviders();
  const result = await getNewsFromProvider(
    query,
    language,
    offset,
    url.searchParams.get('fresh') === '1',
    providers,
  );
  response.writeHead(result.status, {
    // Errors are not cached, so a retry can succeed right away.
    'Cache-Control': result.status === 200 ? 'public, max-age=60' : 'no-store',
    'Content-Type': 'application/json',
  });
  response.end(JSON.stringify(result.body));
}

// Public values, the same ones the app ships with. Never put a service key here.
const SUPABASE_URL = 'https://yfairppdoxbgkpvspbep.supabase.co';
const SUPABASE_KEY = 'sb_publishable_pGIsBhrV4PkmgnykWlv_1A_CxTJJxz8';
let saved = { until: 0, providers: undefined };

/** Admin's provider order. Undefined (use the defaults) when it cannot be read. */
async function readProviders() {
  if (saved.until > Date.now()) return saved.providers;
  let providers;
  try {
    const result = await fetch(`${SUPABASE_URL}/rest/v1/rpc/news_settings`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(2000),
    });
    const list = result.ok ? await result.json() : null;
    if (Array.isArray(list) && list.length) providers = list;
  } catch {
    // Fall back to the defaults.
  }
  saved = { until: Date.now() + 60_000, providers };
  return providers;
}
