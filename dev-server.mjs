import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { getNewsFromProvider } from './src/server/news-proxy.mjs';
import { getYouTubeTranscript, verifyStaffAuth } from './src/server/youtube-transcript.mjs';

const api = express();
api.get('/api/news', async (request, response) => {
  const query = request.query['query'];
  const language = request.query['language'] ?? 'hi';
  const rawOffset = request.query['offset'] ?? '0';
  const offset = typeof rawOffset === 'string' ? Number(rawOffset) : Number.NaN;
  if (
    typeof query !== 'string' ||
    (language !== 'hi' && language !== 'en') ||
    !Number.isSafeInteger(offset) ||
    offset < 0
  ) {
    response.status(400).json({ error: 'A query, language, and valid offset are required.' });
    return;
  }

  const result = await getNewsFromProvider(
    query,
    language,
    offset,
    request.query['fresh'] === '1',
  );
  response.setHeader('Cache-Control', result.status >= 400 ? 'no-store' : 'public, max-age=60');
  response.status(result.status).json(result.body);
});

api.get('/api/youtube-transcript', async (request, response) => {
  response.setHeader('Cache-Control', 'private, no-store');
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  const auth = await verifyStaffAuth(request.headers.authorization);
  if (!auth.ok) {
    response.status(auth.code === 'PROVIDER_UNAVAILABLE' ? 503 : 401).json({
      error: { code: auth.code ?? 'NOT_AUTHORIZED', message: auth.message ?? 'Staff sign-in required.' },
    });
    return;
  }
  const url = typeof request.query['url'] === 'string' ? request.query['url'] : '';
  const lang = request.query['language'] === 'en' ? 'en' : 'hi';
  const startSec = typeof request.query['startSec'] === 'string' ? Number(request.query['startSec']) : undefined;
  const endSec = typeof request.query['endSec'] === 'string' ? Number(request.query['endSec']) : undefined;
  const result = await getYouTubeTranscript(url, lang, { userId: auth.userId, startSec, endSec });
  response.status(result.status).json(result.body);
});

const apiServer = api.listen(4301, '127.0.0.1', () => {
  const angularCli = fileURLToPath(
    new URL('./node_modules/@angular/cli/bin/ng.js', import.meta.url),
  );
  const angularServer = spawn(process.execPath, [angularCli, 'serve', '--host', '127.0.0.1'], {
    stdio: 'inherit',
  });

  const stop = () => {
    angularServer.kill();
    apiServer.close();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  angularServer.on('exit', (code) => {
    apiServer.close();
    process.exitCode = code ?? 0;
  });
});