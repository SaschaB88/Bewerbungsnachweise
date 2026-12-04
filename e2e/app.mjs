import { _electron as electron } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// Startet die App mit einem frischen Profil im Temp-Ordner. Die echten Daten
// (%APPDATA%\bewerbungs-cockpit) und das Dev-Profil bleiben unberührt.
export async function launchApp() {
  if (!fs.existsSync(path.join(root, 'dist', 'index.html'))) {
    throw new Error('dist/index.html fehlt: zuerst "npm run build:renderer" ausführen (npm run test:e2e macht das automatisch).')
  }
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'bewerbungs-cockpit-e2e-'))
  // Auf Linux-Runnern hat chrome-sandbox kein SUID-Bit; dort ohne OS-Sandbox starten.
  const args = process.env.CI && process.platform === 'linux' ? ['--no-sandbox', root] : [root]
  const app = await electron.launch({
    args,
    cwd: root,
    env: { ...process.env, BEWERBUNGS_COCKPIT_USER_DATA: userData, ELECTRON_ENABLE_LOGGING: '0' },
  })
  const page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  return {
    app,
    page,
    userData,
    async close() {
      await app.close()
      fs.rmSync(userData, { recursive: true, force: true })
    },
  }
}
