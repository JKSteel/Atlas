import { resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

// Content Security Policy for the renderer: what the page may load, and from where.
// Everything is local: the app's own files, atlas:// for personal media, and the inline
// data: SVG used for film grain. Inline styles are needed for React's style props and
// the HTML map markers.
const CSP = {
  'default-src': ["'self'"],
  'script-src':  ["'self'"],
  'style-src':   ["'self'", "'unsafe-inline'"],
  'img-src':     ["'self'", 'data:', 'atlas:'],
  'media-src':   ["'self'", 'atlas:'],
  'connect-src': ["'self'"],   // fetch() of globe textures
  'object-src':  ["'none'"],
  'base-uri':    ["'none'"]
}

// Adds the policy as a <meta> tag. The dev server also needs an inline script (React's
// hot-reload preamble) and a websocket back to Vite, so those are allowed in dev only.
function contentSecurityPolicy() {
  let isDev = false
  return {
    name: 'atlas-csp',
    configResolved(config) {
      isDev = config.command === 'serve'
    },
    transformIndexHtml() {
      const policy = Object.fromEntries(Object.entries(CSP).map(([k, v]) => [k, [...v]]))
      if (isDev) {
        policy['script-src'].push("'unsafe-inline'")
        policy['connect-src'].push('ws://localhost:*')
      }
      const content = Object.entries(policy).map(([k, v]) => `${k} ${v.join(' ')}`).join('; ')
      return [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content }, injectTo: 'head-prepend' }]
    }
  }
}

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()]
  },
  preload: {
    plugins: [externalizeDepsPlugin()]
  },
  renderer: {
    plugins: [react(), contentSecurityPolicy()],
    // Serve the project's assets/ folder as Vite's static root.
    // Files in assets/textures/ are then available as textures/filename.jpg
    // from the renderer — no custom protocol needed for large static files.
    publicDir: resolve(__dirname, 'assets'),
    optimizeDeps: {
      include: ['react-globe.gl', 'three']
    }
  }
})
