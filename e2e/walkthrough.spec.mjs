import { test, expect } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { launchApp } from './app.mjs'

let ctx

test.beforeAll(async () => { ctx = await launchApp() })
test.afterAll(async () => { await ctx?.close() })

test('Rundgang: Bewerbung anlegen, Aktivität erfassen, Nachweis prüfen', async () => {
  const { page, app, userData } = ctx
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' })

  // Die App nutzt das Testprofil, nicht die echten Daten.
  const dataDir = await app.evaluate(({ app }) => app.getPath('userData'))
  expect(path.resolve(dataDir)).toBe(path.resolve(userData))

  // 1. Dashboard
  await expect(page.getByRole('heading', { name: 'Dein Dashboard', level: 1 })).toBeVisible()

  // 2. Neue Bewerbung über Strg+N
  await page.keyboard.press('Control+n')
  const dialog = page.getByRole('dialog', { name: 'Neue Bewerbung' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByLabel('Unternehmen*:')).toBeFocused()
  await dialog.getByLabel('Unternehmen*:').fill('E2E Testfirma')
  await dialog.getByLabel('Rolle:').fill('QA Engineer')
  await dialog.getByLabel('Status*:').selectOption({ label: 'Beworben' })
  await dialog.getByLabel('Art der Bewerbung:').selectOption({ index: 1 })
  await dialog.getByRole('button', { name: 'Bewerbung speichern' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText('Bewerbung erstellt')).toBeVisible()

  // 3. Liste und Detailansicht
  await nav.getByRole('button', { name: 'Deine Bewerbungen' }).click()
  await expect(page.getByRole('heading', { name: 'Deine Bewerbungen', level: 1 })).toBeVisible()
  await page.getByRole('button', { name: /Details zu E2E Testfirma/ }).click()
  const detail = page.getByRole('heading', { name: 'E2E Testfirma', level: 2 })
  await expect(detail).toBeVisible()

  // 4. Aktivität in der Detailansicht erfassen
  await page.getByRole('button', { name: 'Aktivität hinzufügen' }).click()
  await page.getByLabel('Art*:').selectOption({ label: 'Vorstellungsgespräch' })
  await page.getByLabel('Teilnehmer:').fill('Frau Muster (HR)')
  await page.getByRole('button', { name: 'Aktivität speichern' }).click()
  await expect(page.getByText('Aktivität gespeichert')).toBeVisible()
  await page.getByRole('button', { name: 'Detailansicht schließen' }).click()

  // 5. Firma wurde über den Namen automatisch angelegt
  await nav.getByRole('button', { name: 'Firmen' }).click()
  await expect(page.getByRole('heading', { name: 'Firmen', level: 1 })).toBeVisible()
  await expect(page.getByRole('main').getByText('E2E Testfirma').first()).toBeVisible()

  // 6. Aktivität erscheint in der Übersicht
  await nav.getByRole('button', { name: 'Aktivitäten' }).click()
  await expect(page.getByRole('main').getByText('Frau Muster (HR)')).toBeVisible()

  // 7. Nachweis-Vorschau enthält die Bewerbung
  await nav.getByRole('button', { name: 'Nachweis' }).click()
  await page.getByRole('button', { name: 'Dieser Monat' }).click()
  const preview = page.getByRole('table')
  await expect(preview.getByText('E2E Testfirma')).toBeVisible()
  await expect(preview.getByText('QA Engineer')).toBeVisible()

  // 8. Gespeichert wurde ins Testprofil
  const dbFile = path.join(userData, 'apptracker.json')
  await expect.poll(() => fs.existsSync(dbFile) && fs.readFileSync(dbFile, 'utf8').includes('E2E Testfirma')).toBe(true)
})
