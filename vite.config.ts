import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const require = createRequire(import.meta.url);
const { createLocalDataAccess, createLocalDataMiddleware } = require('./scripts/localData.cjs');
const { version } = require('./package.json') as { version: string };

/**
 * Browser preview only: serves "Reference Files" and "Settings & Templates"
 * read-only at /__martell/local/* so `npm run dev` works on the real local data.
 */
function localTestData(): Plugin {
  const projectDir = fileURLToPath(new URL('.', import.meta.url));
  const middleware = () => createLocalDataMiddleware(createLocalDataAccess([projectDir]));
  return {
    name: 'martell-local-test-data',
    configureServer(server) {
      server.middlewares.use(middleware());
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware());
    },
  };
}

/**
 * The consolidated legal PDF (built by `npm run docs:pdf` from docs/legal) ships with the UI as legal.pdf,
 * for the About section's download button. Served by the dev server, emitted by builds.
 */
function legalPdf(): Plugin {
  const file = fileURLToPath(new URL('./docs/pdf/Fidelis — Legal, Privacy & Compliance Documentation.pdf', import.meta.url));
  const read = () => {
    if (!existsSync(file)) throw new Error(`${file} is missing: run "npm run docs:pdf" first.`);
    return readFileSync(file);
  };
  return {
    name: 'martell-legal-pdf',
    configureServer(server) {
      server.middlewares.use('/legal.pdf', (_req, res) => {
        res.setHeader('Content-Type', 'application/pdf');
        res.end(read());
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'legal.pdf', source: read() });
    },
  };
}

/**
 * Production builds are loaded from a local virtual host (Trados plugin), so the Content Security Policy is injected as a meta tag at
 * build time only (the dev server needs inline scripts for hot reload).
 */
function contentSecurityPolicy(): Plugin {
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
  ].join('; ');
  return {
    name: 'inject-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`);
    },
  };
}

export default defineConfig(({ mode }) => {
  // `vite build --mode plugin` builds the UI into the Trados plugin project with
  // stable, flat file names: the plugin package manifest lists every file, and the
  // RWS packager keeps only one folder level (ui/<file>).
  const tradosPlugin = mode === 'plugin';
  return {
    // Relative asset URLs so the build works from disk and from the plugin's virtual host.
    base: './',
    // Build identifiers for the diagnostic report (src/config/app.ts).
    define: { __MARTELL_VERSION__: JSON.stringify(version), __MARTELL_BUILT_AT__: JSON.stringify(new Date().toISOString()) },
    plugins: [react(), contentSecurityPolicy(), localTestData(), legalPdf()],
    server: { host: '127.0.0.1', port: 5173, strictPort: true },
    preview: { host: '127.0.0.1', port: 4173, strictPort: true },
    build: {
      outDir: tradosPlugin ? 'plugin/Studio2024/Martell.TradosPlugin/ui' : 'dist',
      emptyOutDir: true,
      chunkSizeWarningLimit: 2000,
      rollupOptions: tradosPlugin
        ? {
            output: {
              entryFileNames: 'app.js',
              chunkFileNames: '[name].js',
              assetFileNames: (asset: { names?: string[] }) =>
                asset.names?.some((name) => name.endsWith('.css')) ? 'app.css' : '[name][extname]',
            },
          }
        : undefined,
    },
  };
});
