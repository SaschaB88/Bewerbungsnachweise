import { defineConfig } from '@playwright/test'

// E2E-Rundgang durch die gebaute Electron-App (npm run test:e2e).
// Jeder Lauf nutzt ein eigenes, leeres Profil (siehe e2e/app.js).
export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.spec.mjs',
  timeout: 60_000,
  workers: 1,
  reporter: 'list',
  use: { trace: 'off' },
})
