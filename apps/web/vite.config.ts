import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/arca-originel-v1.svg'],
      manifest: {
        id: '/',
        name: 'ArcaTV',
        short_name: 'ArcaTV',
        description:
          'Suivi de séries et films : bibliothèque, progression par épisode, watchlist, calendrier, notes et statistiques.',
        lang: 'fr',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        theme_color: '#0284C7',
        background_color: '#020617',
        icons: [
          { src: '/icons/arca-originel-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/arca-originel-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          {
            src: '/icons/arca-originel-maskable-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: '/icons/arca-originel-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // M0 scope: precache the built app shell only. Runtime caching strategies for
        // TMDB metadata (stale-while-revalidate) and personal data (network-first) will
        // be added alongside the features that fetch them (M2+).
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: '/index.html',
        // OAuth authorization opens an API URL as a top-level navigation.
        navigateFallbackDenylist: [/^\/(?:api|\.well-known)(?:\/|\?|$)/],
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
  server: {
    port: 5181,
  },
  preview: {
    port: 5181,
  },
});
