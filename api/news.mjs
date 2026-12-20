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

  const result = await getNewsFromProvider(
    query,
    language,
    offset,
    url.searchParams.get('fresh') === '1',
  );
  response.writeHead(result.status, {
    // Errors are not cached, so a retry can succeed right away.
    'Cache-Control': result.status === 200 ? 'public, max-age=60' : 'no-store',
    'Content-Type': 'application/json',
  });
  response.end(JSON.stringify(result.body));
}