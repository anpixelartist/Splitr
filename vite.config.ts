import { defineConfig, loadEnv, type Plugin } from 'vite'
import { createReadStream, readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// Tesseract.js reads shared receipts on the phone. Its files are served by
// Splitr (no CDN, versions pinned in package.json); a device downloads one core.
// The version is in the path, so an upgrade never mixes old and new cached files.
const TESSERACT_DIR = `tesseract/${JSON.parse(readFileSync('node_modules/tesseract.js/package.json', 'utf8')).version}`
const TESSERACT_FILES: [from: string, to: string][] = [
  ['node_modules/tesseract.js/dist/worker.min.js', `${TESSERACT_DIR}/worker.min.js`],
  ...['', '-simd', '-relaxedsimd'].map((v): [string, string] =>
    [`node_modules/tesseract.js-core/tesseract-core${v}-lstm.wasm.js`, `${TESSERACT_DIR}/tesseract-core${v}-lstm.wasm.js`]),
  ['node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', `${TESSERACT_DIR}/lang/eng.traineddata.gz`],
]

function selfHostTesseract(): Plugin {
  return {
    name: 'splitr-self-host-tesseract',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const file = TESSERACT_FILES.find(([, to]) => req.url?.split('?')[0] === `/${to}`)
        if (!file) return next()
        res.setHeader('Content-Type', file[1].endsWith('.js') ? 'text/javascript' : 'application/octet-stream')
        createReadStream(file[0]).pipe(res)
      })
    },
    generateBundle() {
      for (const [from, to] of TESSERACT_FILES) this.emitFile({ type: 'asset', fileName: to, source: readFileSync(from) })
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // UPI receipt sharing (docs/upi-capture/vision.md), off unless VITE_UPI_SHARE=1
  const shareOn = loadEnv(mode, process.cwd(), 'VITE_').VITE_UPI_SHARE === '1'
  return {
    define: { __TESSERACT_DIR__: JSON.stringify(`/${TESSERACT_DIR}`) },
    plugins: [
      react(),
      ...(shareOn ? [selfHostTesseract()] : []),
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
          // Several MB, needed only when a receipt is shared: cached on first use instead
          globIgnores: ['tesseract/**'],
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
              // Full-bleed, so Android can crop it to any shape
              src: 'maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable'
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
              // Only loaded when a receipt is shared
              { name: 'tesseract', test: /node_modules[\\/](tesseract|wasm-feature-detect|is-url|bmp-js|zlibjs|regenerator-runtime)/ },
              { name: 'vendor', test: /node_modules[\\/]/ },
            ],
          },
        },
      },
    },
  }
})
