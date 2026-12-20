import type { IncomingMessage, ServerResponse } from 'node:http';
import { getNewsFromProvider } from '../src/server/news-proxy.mjs';

export default async function handler(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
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
    'Cache-Control': 'public, max-age=60',
    'Content-Type': 'application/json',
  });
  response.end(JSON.stringify(result.body));
}