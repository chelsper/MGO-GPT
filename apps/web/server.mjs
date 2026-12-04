// Standalone Node entry for container/VM hosting (not used on Vercel).
// Serves the built client assets and hands everything else to the built app.
// Run `react-router build` first, then: node server.mjs
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';

const { default: appFetch } = await import('./build/server/index.js');

const port = Number(process.env.PORT) || 3000;
const hostname = process.env.HOST || '0.0.0.0';

const server = new Hono();

// Liveness only: does not touch the database or any external service.
server.get('/healthz', (c) => c.text('ok'));

// Hashed build assets never change, so browsers may cache them indefinitely.
server.use(
  '/assets/*',
  serveStatic({
    root: './build/client',
    onFound: (_path, c) => {
      c.header('Cache-Control', 'public, max-age=31536000, immutable');
    },
  })
);
server.use('*', serveStatic({ root: './build/client' }));

server.all('*', (c) => appFetch(c.req.raw, c.env));

const listener = serve({ fetch: server.fetch, port, hostname }, (info) => {
  console.log(`MGO web listening on http://${info.address}:${info.port}`);
});

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    console.log(`${signal} received, shutting down`);
    listener.close(() => process.exit(0));
    // Do not wait forever on long-running report requests.
    setTimeout(() => process.exit(0), 10_000).unref();
  });
}
