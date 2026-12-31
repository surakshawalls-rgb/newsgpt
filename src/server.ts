import {
  AngularNodeAppEngine,
  createNodeRequestHandler,
  isMainModule,
  writeResponseToNodeResponse,
} from '@angular/ssr/node';
import express from 'express';
import { join } from 'node:path';
import { getNewsFromProvider } from './server/news-proxy.mjs';
import { getYouTubeTranscript, verifyStaffAuth } from './server/youtube-transcript.mjs';

const browserDistFolder = join(import.meta.dirname, '../browser');

const app = express();
const configuredHosts = (process.env['ALLOWED_HOSTS'] ?? '')
  .split(',')
  .map((host) => host.trim())
  .filter(Boolean);
const angularApp = new AngularNodeAppEngine({
  allowedHosts: configuredHosts.length > 0 ? configuredHosts : ['localhost', '127.0.0.1'],
});

app.use('/admin', (_req, res, next) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

app.get('/api/news', async (req, res, next) => {
  const query = req.query['query'];
  const language = req.query['language'] ?? 'hi';
  const rawOffset = req.query['offset'] ?? '0';
  const offset = typeof rawOffset === 'string' ? Number(rawOffset) : Number.NaN;
  if (
    typeof query !== 'string' ||
    (language !== 'hi' && language !== 'en') ||
    !Number.isSafeInteger(offset) ||
    offset < 0
  ) {
    res.status(400).json({ error: 'A query, language, and valid offset are required.' });
    return;
  }

  try {
    const result = await getNewsFromProvider(query, language, offset, req.query['fresh'] === '1');
    res.setHeader('Cache-Control', result.status >= 400 ? 'no-store' : 'public, max-age=60');
    res.status(result.status).json(result.body);
  } catch (error) {
    next(error);
  }
});

app.get('/api/youtube-transcript', async (req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  const auth = await verifyStaffAuth(req.headers.authorization);
  if (!auth.ok) {
    res.status(auth.code === 'PROVIDER_UNAVAILABLE' ? 503 : 401).json({
      error: { code: auth.code ?? 'NOT_AUTHORIZED', message: auth.message ?? 'Staff sign-in required.' },
    });
    return;
  }
  const url = typeof req.query['url'] === 'string' ? req.query['url'] : '';
  const language = req.query['language'] === 'en' ? 'en' : 'hi';
  const startSec = typeof req.query['startSec'] === 'string' ? Number(req.query['startSec']) : undefined;
  const endSec = typeof req.query['endSec'] === 'string' ? Number(req.query['endSec']) : undefined;
  try {
    const result = await getYouTubeTranscript(url, language, {
      userId: auth.userId,
      startSec,
      endSec,
    });
    res.status(result.status).json(result.body);
  } catch (error) {
    next(error);
  }
});

/**
 * Serve static files from /browser
 */
app.use(
  express.static(browserDistFolder, {
    maxAge: '1y',
    index: false,
    redirect: false,
  }),
);

/**
 * Handle all other requests by rendering the Angular application.
 */
app.use((req, res, next) => {
  angularApp
    .handle(req)
    .then((response) =>
      response ? writeResponseToNodeResponse(response, res) : next(),
    )
    .catch(next);
});

/**
 * Start the server if this module is the main entry point, or it is ran via PM2.
 * The server listens on the port defined by the `PORT` environment variable, or defaults to 4000.
 */
if (isMainModule(import.meta.url) || process.env['pm_id']) {
  const port = process.env['PORT'] || 4000;
  app.listen(port, (error) => {
    if (error) {
      throw error;
    }

    console.log(`Node Express server listening on http://localhost:${port}`);
  });
}

/**
 * Request handler used by the Angular CLI (for dev-server and during build) or Firebase Cloud Functions.
 */
export const reqHandler = createNodeRequestHandler(app);