import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// Vite's SPA fallback runs before a public directory's index.html is selected.
// Map each preserved legacy page directory to its static entry page in
// development, matching S3 website hosting in production.
const LEGACY_STATIC_PAGE_DIRECTORIES = new Set([
  '/about',
  '/aboutmytrips',
  '/googlestaticmap',
  '/mortgagecalculator',
  '/rentorbuy',
  '/twitterscour',
]);

function serveLegacyStaticPagesInDevelopment() {
  return {
    name: 'serve-legacy-static-pages-in-development',
    configureServer(server) {
      server.middlewares.use((request, _response, next) => {
        if (request.url) {
          const [pathname, query] = request.url.split('?', 2);
          const normalizedPath = pathname.replace(/\/+$/, '');
          if (LEGACY_STATIC_PAGE_DIRECTORIES.has(normalizedPath)) {
            request.url = `${normalizedPath}/index.html${query ? `?${query}` : ''}`;
          }
        }
        next();
      });
    },
  };
}

// JSX lives only in `.jsx` files, which @vitejs/plugin-react handles without
// extra loader configuration.
//
// src/config.js reads `process.env.X`, which works under Jest but not in the
// browser. `define` replaces each `process.env.X` expression with its value
// from the `.env` files at build time. The empty prefix passed to `loadEnv`
// loads every variable, not only `VITE_`-prefixed ones (see `.env.example`).
//
// amazon-cognito-identity-js and its dependencies reference Node's `global`,
// which throws "global is not defined" in the browser, so `global` is mapped
// to `globalThis`.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  return {
    plugins: [serveLegacyStaticPagesInDevelopment(), react()],
    // The production site serves the application from the domain root. Root-relative
    // bundle URLs also work when a visitor loads a nested client-side route directly.
    base: '/',
    build: {
      rolldownOptions: {
        output: {
          // County metadata is requested only by the Counties map or the
          // county summary on My Page. Keep it out of MapView's shared code.
          codeSplitting: {
            groups: [
              {
                name: 'us-county-places',
                test: /us-county-places/,
              },
              {
                name: 'us-county-summary',
                test: /us-county-state-index|us-state-county-totals/,
              },
            ],
          },
        },
      },
    },
    define: {
      global: 'globalThis',
      'process.env.VISIT_RECORD_API_BASE_URL': JSON.stringify(
        env.VISIT_RECORD_API_BASE_URL || ''
      ),
      'process.env.PLACE_BOUNDARIES_API_URL': JSON.stringify(
        env.PLACE_BOUNDARIES_API_URL || ''
      ),
      'process.env.GOOGLE_MAPS_API_KEY': JSON.stringify(env.GOOGLE_MAPS_API_KEY || ''),
      'process.env.COGNITO_USER_POOL_ID': JSON.stringify(env.COGNITO_USER_POOL_ID || ''),
      'process.env.COGNITO_CLIENT_ID': JSON.stringify(env.COGNITO_CLIENT_ID || ''),
      'process.env.COGNITO_REGION': JSON.stringify(env.COGNITO_REGION || ''),
    },
  };
});