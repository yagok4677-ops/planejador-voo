/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // Caminhos relativos: o app será servido num sub-caminho do GitHub Pages.
  base: './',
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/apple-touch-icon.png'],
      manifest: {
        name: 'Planejador de Voo',
        short_name: 'Planejador',
        lang: 'pt-BR',
        display: 'standalone',
        theme_color: '#111111',
        background_color: '#111111',
        start_url: './',
        scope: './',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Casca do app (inclusive o chunk do mapbox-gl, ~1,9 MB) fica no pré-cache para abrir offline.
        globPatterns: ['**/*.{js,css,html,png,svg,webmanifest}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallback: 'index.html',
        // Mapbox: NUNCA guardar tiles, estilos, fontes nem respostas de API/eventos no cache.
        // Os Termos de Serviço da Mapbox proíbem armazenar/cachear seus tiles e dados fora do
        // cache normal do navegador (download de mapa offline é recurso separado, fora da v1).
        // Por isso estas rotas são explicitamente NetworkOnly; sem internet o mapa fica indisponível.
        runtimeCaching: [
          {
            urlPattern: ({ url }: { url: URL }) => url.hostname === 'mapbox.com' || url.hostname.endsWith('.mapbox.com'),
            handler: 'NetworkOnly',
          },
        ],
      },
    }),
  ],
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
