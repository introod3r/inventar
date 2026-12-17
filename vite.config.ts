import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import mkcert from 'vite-plugin-mkcert'
import path from 'path'

// https://vite.dev/config/
export default defineConfig({
  server: {
    host: true, // Slusa na 0.0.0.0
    // mkcert plugin automatski postavlja https
  },
  optimizeDeps: {
    entries: ['index.html', 'src/pages/**/*.tsx'],
  },
  plugins: [
    tailwindcss(),
    react(),
    mkcert(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'inline',
      filename: 'sw-app.js',
      includeAssets: ['favicon.svg'],
      manifest: {
        name: 'Inventar App',
        short_name: 'Inventar',
        description: 'Asset and Event Management System',
        theme_color: '#09090b',
        background_color: '#ffffff',
        display: 'standalone',
        icons: [
          {
            src: 'favicon.svg',
            sizes: '192x192',
            type: 'image/svg+xml'
          },
          {
            src: 'favicon.svg',
            sizes: '512x512',
            type: 'image/svg+xml'
          }
        ]
      },
      workbox: {
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
      }
    })
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const norm = id.replace(/\\/g, '/');
          if (!norm.includes('node_modules')) return;
          if (norm.includes('/react/') || norm.includes('/react-dom/') || norm.includes('/react-router')) return 'vendor-react';
          if (norm.includes('/@tanstack/react-query')) return 'vendor-query';
          if (norm.includes('/@radix-ui/')) return 'vendor-radix';
          if (norm.includes('/pdf-lib/')) return 'vendor-pdf';
          if (norm.includes('/qrcode/')) return 'vendor-qrcode';
          if (norm.includes('/recharts/')) return 'vendor-charts';
          if (norm.includes('/leaflet/') || norm.includes('/react-leaflet/')) return 'vendor-maps';
          if (norm.includes('/@zxing/')) return 'vendor-scanner';
          if (norm.includes('/@supabase/')) return 'vendor-supabase';
        },
      },
    },
  },
})


