export default async function handler(request, response) {
  try {
    await run(request, response);
  } catch (error) {
    console.error('youtube transcript api failed', error);
    response.writeHead(502, {
      'Cache-Control': 'private, no-store',
      'Content-Type': 'application/json; charset=utf-8',
    });
    response.end(
      JSON.stringify({
        error: { code: 'PROVIDER_UNAVAILABLE', message: 'YouTube transcript service is unavailable.' },
      }),
    );
  }
}

async function run(request, response) {
  const { getYouTubeTranscript, verifyStaffAuth } = await import('../src/server/youtube-transcript.mjs');
  response.setHeader('Vary', 'Origin');
  if (request.headers.origin === 'https://localhost') {
    response.setHeader('Access-Control-Allow-Origin', 'https://localhost');
    response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  }

  if (request.method === 'OPTIONS') {
    response.writeHead(204);
    response.end();
    return;
  }

  if (request.method !== 'GET') {
    response.writeHead(405, {
      Allow: 'GET',
      'Cache-Control': 'private, no-store',
      'Content-Type': 'application/json; charset=utf-8',
    });
    response.end(JSON.stringify({ error: { code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed.' } }));
    return;
  }

  const auth = await verifyStaffAuth(request.headers.authorization);
  if (!auth.ok) {
    response.writeHead(auth.code === 'PROVIDER_UNAVAILABLE' ? 503 : 401, {
      'Cache-Control': 'private, no-store',
      'Content-Type': 'application/json; charset=utf-8',
    });
    response.end(
      JSON.stringify({
        error: { code: auth.code ?? 'NOT_AUTHORIZED', message: auth.message ?? 'Staff sign-in required.' },
      }),
    );
    return;
  }

  const url = new URL(request.url ?? '/', 'http://localhost');
  const videoUrl = url.searchParams.get('url') ?? '';
  const lang = url.searchParams.get('language') === 'en' ? 'en' : 'hi';
  const startRaw = url.searchParams.get('startSec');
  const endRaw = url.searchParams.get('endSec');
  const startSec = startRaw !== null ? Number(startRaw) : undefined;
  const endSec = endRaw !== null ? Number(endRaw) : undefined;

  const result = await getYouTubeTranscript(videoUrl, lang, {
    userId: auth.userId,
    startSec,
    endSec,
  });

  response.writeHead(result.status, {
    'Cache-Control': 'private, no-store',
    'Content-Type': 'application/json; charset=utf-8',
  });
  response.end(JSON.stringify(result.body));
}
