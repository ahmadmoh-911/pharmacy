import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// The Android app and local runs are served from "/". GitHub Pages serves the
// app from "/pharmacy/": build it with `npm run build:pages`.
// `npm run build:android` uses --mode android. Without viewport-fit=cover,
// Capacitor keeps the page clear of the status and navigation bars.
const androidHtml = {
  name: 'android-html',
  transformIndexHtml: (html) => html.replace(', viewport-fit=cover', ''),
}

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    mode === 'android' && androidHtml,
    VitePWA({
      registerType: 'autoUpdate',
      // Dev mode: the plugin stays active so `virtual:pwa-register` resolves,
      // but no service worker is generated/served (default behavior). This
      // avoids stale-bundle caching in dev while keeping the virtual module.
      devOptions: { enabled: false },
      includeAssets: ['icons/*.png', 'icons/*.svg'],
      // scope, start_url and icon paths are left relative to Vite's base path.
      manifest: {
        name: 'صيدليتك — إدارة الصيدلية',
        short_name: 'صيدليتك',
        description:
          'Offline-first pharmacy management system with POS, inventory, accounts, and analytics.',
        theme_color: '#012d1d',
        background_color: '#F3FCEB',
        display: 'standalone',
        orientation: 'portrait-primary',
        categories: ['medical', 'business'],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // The icon font is about 4 MB; Workbox skips files over 2 MB by default.
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        // The APK download must reach the network, not the cached index.html.
        navigateFallbackDenylist: [/\.apk$/],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/.*\.supabase\.co\/.*/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'supabase-api',
              networkTimeoutSeconds: 5,
              expiration: { maxEntries: 100, maxAgeSeconds: 60 * 60 * 24 },
            },
          },
        ],
      },
    }),
  ],
  server: { port: 5173 },
}))
