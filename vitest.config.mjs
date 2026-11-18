import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// Komponententests für die React-Oberfläche (jsdom). Die übrigen Tests in
// test/ laufen weiter mit node --test; E2E-Tests liegen in e2e/ (Playwright).
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    include: ['renderer/__tests__/**/*.test.jsx'],
    setupFiles: ['renderer/__tests__/setup.js'],
    restoreMocks: true,
  },
})
