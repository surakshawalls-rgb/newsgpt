import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { getNewsFromProvider } from './src/server/news-proxy.mjs';

const api = express();
api.get('/api/news', async (request, response) => {
  const query = request.query['query'];
  if (typeof query !== 'string') {
    response.status(400).json({ error: 'A single query parameter is required.' });
    return;
  }

  const result = await getNewsFromProvider(query);
  response.setHeader('Cache-Control', 'public, max-age=60');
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
