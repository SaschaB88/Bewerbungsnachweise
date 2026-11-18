import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { cspMetaTag } from './src/rendererCsp.mjs'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

// Schreibt die Content-Security-Policy als erstes Element in den <head> des
// Produktions-Builds (siehe src/rendererCsp.mjs).
function rendererCsp() {
  return {
    name: 'renderer-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(/<head>/i, `<head>\n    ${cspMetaTag()}`)
    },
  }
}

export default defineConfig({
  root: resolve(__dirname, 'renderer'),
  base: '',
  plugins: [react(), rendererCsp()],
  build: {
    outDir: resolve(__dirname, 'dist'),
    emptyOutDir: true,
  },
})
