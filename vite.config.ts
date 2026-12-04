import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // UPI receipt sharing (docs/upi-capture/vision.md), off unless VITE_UPI_SHARE=1
  const shareOn = loadEnv(mode, process.cwd(), 'VITE_').VITE_UPI_SHARE === '1'
  return {
    plugins: [
      react(),
      VitePWA({
        registerType: 'autoUpdate',
        // Keep the service worker out of `npm run dev` so code changes aren't cached
        devOptions: {
          enabled: false
        },
        // Our own service worker (src/sw.ts): the same precaching, offline and
        // font caching as before, plus receiving shared receipts
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        // The same files as before: js, css and html, plus the icons and manifest the plugin adds
        injectManifest: {
          globPatterns: ['**/*.{js,css,html}'],
        },
        manifest: {
          name: 'Splitr',
          short_name: 'Splitr',
          description: 'Local-first group expense and bill-settlement application.',
          theme_color: '#f2f2f7',
          background_color: '#f2f2f7',
          display: 'standalone',
          // Long-press the app icon → Add expense
          shortcuts: [
            { name: 'Add expense', short_name: 'Add', url: '/add', icons: [{ src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' }] },
          ],
          // Share → Splitr from UPI apps. BHIM labels its PNG application/octet-stream;
          // the service worker checks the bytes, whatever the label says.
          ...(shareOn ? {
            share_target: {
              action: '/share',
              method: 'POST',
              enctype: 'multipart/form-data',
              params: {
                title: 'title',
                text: 'text',
                files: [{ name: 'receipt', accept: ['image/png', 'image/jpeg', 'image/webp', 'image/*', 'application/octet-stream', '.png', '.jpg', '.jpeg', '.webp'] }],
              },
            },
          } : {}),
          icons: [
            {
              src: 'pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png'
            },
            {
              src: 'pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png'
            },
            {
              src: 'pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any maskable'
            }
          ]
        }
      })
    ],
    build: {
      rolldownOptions: {
        output: {
          // Firebase is most of the bundle and rarely changes. In its own chunk it
          // stays cached on phones when only the app code is updated.
          codeSplitting: {
            groups: [
              { name: 'firebase', test: /node_modules[\\/]@?firebase/ },
              { name: 'vendor', test: /node_modules[\\/]/ },
            ],
          },
        },
      },
    },
  }
})
