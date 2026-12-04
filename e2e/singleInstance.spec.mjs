import { test, expect, _electron as electron } from '@playwright/test'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { launchApp } from './app.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// Review B1-1: Eine zweite Instanz mit demselben Profil darf nicht starten
// (sonst überschreiben sich zwei Instanzen die Datendatei), sondern beendet
// sich und holt das vorhandene Fenster nach vorn.
test('Zweiter Start mit demselben Profil beendet sich', async () => {
  const first = await launchApp()
  try {
    const secondInstanceSeen = first.app.evaluate(({ app }) =>
      new Promise((resolve) => app.once('second-instance', () => resolve(true))))

    const second = await electron.launch({
      args: [root],
      cwd: root,
      env: { ...process.env, BEWERBUNGS_COCKPIT_USER_DATA: first.userData, ELECTRON_ENABLE_LOGGING: '0' },
    }).catch(() => null)
    // Die zweite Instanz beendet sich sofort; Playwright kann sich dann ggf. nicht verbinden.
    await second?.close().catch(() => {})

    expect(await secondInstanceSeen).toBe(true)
    expect(await first.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
  } finally {
    await first.close()
  }
})
