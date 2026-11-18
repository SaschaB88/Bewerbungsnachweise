// Prüfung der Bewerbungsformulare (Anlegen und Bearbeiten) im Renderer.
//
// Review P4 "Pflichtfelder angleichen": Formular und Backend (src/db.js)
// verlangen dieselben Pflichtfelder. Pflicht ist nur das Unternehmen; die
// Rolle bleibt freiwillig, weil es z. B. bei Initiativbewerbungen keine
// ausgeschriebene Stelle gibt. Der Status hat immer einen gültigen Wert.
//
// ES-Modul ohne DOM-Abhängigkeit, damit es auch die Node-Tests laden können.

import { safeHttpUrl } from './applicationTimeline.mjs'

// Pflichtfelder des Formulars; muss zu createApplication in src/db.js passen.
export const REQUIRED_APPLICATION_FIELDS = Object.freeze(['company', 'status'])

export function isRequiredApplicationField(name) {
  return REQUIRED_APPLICATION_FIELDS.includes(name)
}

// Liefert die erste Fehlermeldung oder null, wenn das Formular gültig ist.
export function validateApplicationForm(form, statusOptions = []) {
  const value = (name) => (typeof form?.[name] === 'string' ? form[name].trim() : '')
  if (!value('company')) return 'Unternehmen ist erforderlich'
  if (!statusOptions.some(o => o.value === form?.status)) return 'Ungültiger Status ausgewählt'
  if (value('url') && !safeHttpUrl(value('url'))) return 'Bitte eine gültige URL angeben (http/https)'
  return null
}
