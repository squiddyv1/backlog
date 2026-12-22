import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import type { Plugin } from 'vite'
import { apiPlugin } from './server/api.ts'

/** Asks for the font together with the styles, not after them. */
function preloadFont(): Plugin {
  return {
    name: 'backlog-preload-font',
    transformIndexHtml(_html, { bundle }) {
      const font = Object.keys(bundle ?? {}).find((name) => /grotesk-latin-wght-normal.*\.woff2$/.test(name))
      if (font === undefined) return []
      return [{ tag: 'link', attrs: { rel: 'preload', as: 'font', type: 'font/woff2', crossorigin: true, href: `./${font}` }, injectTo: 'head' }]
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [react(), apiPlugin(), preloadFont()],
  resolve: {
    // Same components, a sixth of the library to download and start.
    alias: { 'react-dom/client': 'preact/compat/client', 'react-dom': 'preact/compat', 'react/jsx-runtime': 'preact/jsx-runtime', react: 'preact/compat' },
  },
})
