import react from '@vitejs/plugin-react';
import { loadEnv, type Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { handleRoute } from './server/odsayProxy.js';

/**
 * Serve /api/route from the dev server with the same handler Netlify runs, so `npm run dev`
 * works with real routes when ODSAY_API_KEY is in web/.env.local (never committed).
 */
function devApi(env: Record<string, string>): Plugin {
  return {
    name: 'teum-dev-api',
    configureServer(server) {
      server.middlewares.use('/api/route', async (req, res) => {
        const request = new Request(new URL(req.originalUrl ?? req.url ?? '/', 'http://localhost:5173'), {
          headers: Object.entries(req.headers).flatMap(([k, v]) => (typeof v === 'string' ? [[k, v] as [string, string]] : [])),
        });
        const response = await handleRoute(request, { ...env, ODSAY_REFERER: env.ODSAY_REFERER || 'http://localhost:5173/' });
        res.statusCode = response.status;
        response.headers.forEach((v, k) => res.setHeader(k, v));
        res.end(await response.text());
      });
    },
  };
}

// base './' keeps asset paths relative so the same build works at a domain root (Netlify)
// and under the GitHub Pages sub-path.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react(), devApi(loadEnv(mode, process.cwd(), ''))],
  test: { environment: 'node', include: ['src/**/*.test.ts', 'server/**/*.test.ts'] },
}));
