export default async function handler(request, response) {
  try {
    await run(request, response);
  } catch (error) {
    console.error('youtube transcript api failed', error);
    response.writeHead(502, {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json',
    });
    response.end(JSON.stringify({ error: 'YouTube transcript service is unavailable.' }));
  }
}

async function run(request, response) {
  const { getYouTubeTranscript } = await import('../src/server/youtube-transcript.mjs');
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
  const videoUrl = url.searchParams.get('url') ?? '';
  const lang = url.searchParams.get('language') === 'en' ? 'en' : 'hi';
  const result = await getYouTubeTranscript(videoUrl, lang);

  response.writeHead(result.status, {
    'Cache-Control': result.status === 200 ? 'public, max-age=300' : 'no-store',
    'Content-Type': 'application/json',
  });
  response.end(JSON.stringify(result.body));
}
