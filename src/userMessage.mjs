// Fehlermeldungen für die Oberfläche (Review P4 "Sprache vereinheitlichen").
//
// Das Backend (src/db.js) wirft technische, englische Meldungen wie
// "'company' is required"; Tests und Logs verlassen sich darauf. Der Renderer
// zeigt sie über userMessage() auf Deutsch an. Unbekannte Meldungen bleiben
// unverändert, nur der IPC-Präfix von Electron wird entfernt.
//
// ES-Modul ohne DOM-Abhängigkeit, damit es auch die Node-Tests laden können.

const IPC_PREFIX = /^Error invoking remote method '[^']+': (?:[A-Za-z]*Error: )?/

// Feldnamen aus dem Backend und ihre Bezeichnung in den Formularen.
export const FIELD_LABELS = Object.freeze({
  company: 'Unternehmen',
  role: 'Rolle',
  status: 'Status',
  url: 'URL',
  notes: 'Notizen',
  name: 'Name',
  type: 'Art',
  type_detail: 'Bezeichnung',
  applicationId: 'Bewerbung',
  application_id: 'Bewerbung',
  application_ids: 'Bewerbungen',
  applied_at: 'Beworben am',
  channel: 'Art der Bewerbung',
  source: 'Fundstelle',
  vv_number: 'VV-Nummer',
  vv_response_due: 'Rückmeldung bis',
  placement_proposal: 'Vermittlungsvorschlag',
  employer_street: 'Straße und Hausnummer',
  employer_zip: 'PLZ',
  employer_city: 'Ort',
  street: 'Straße und Hausnummer',
  zip: 'PLZ',
  city: 'Ort',
  website: 'Website',
  location: 'Ort/Link',
  participants: 'Teilnehmer',
  outcome: 'Ergebnis',
  work_mode: 'Vor Ort / Remote',
  employment_type: 'Anstellungsart',
  salary_range: 'Gehaltsrahmen',
  reference_number: 'Kennziffer',
  result: 'Ergebnis',
  closed_at: 'Abgeschlossen am',
  archived: 'Archiviert',
  deadline: 'Bewerbungsschluss',
  follow_up_at: 'Nachfassen am',
  job_ad_text: 'Anzeigentext',
  title: 'Position',
  email: 'E-Mail',
  phone: 'Telefon',
  linkedin: 'LinkedIn',
  originalName: 'Dateiname',
  monthly_goal: 'Monatsziel',
  status_changed_at: 'Datum des Statuswechsels',
})

function field(name) {
  return `„${FIELD_LABELS[name] || name}“`
}

// [Muster, Ersetzung] in der Reihenfolge der Prüfung.
const RULES = [
  [/^'([^']+)' is required$/, (_, n) => `${field(n)} ist erforderlich.`],
  [/^'([^']+)' cannot be empty$/, (_, n) => `${field(n)} darf nicht leer sein.`],
  [/^'([^']+)' is too long(?: \(max\. (\d+) characters\))?$/, (_, n, max) => `${field(n)} ist zu lang${max ? ` (höchstens ${max} Zeichen)` : ''}.`],
  [/^Future date for '([^']+)'$/, (_, n) => `${field(n)}: Das Datum darf nicht in der Zukunft liegen.`],
  [/^Invalid date for '([^']+)'.*$/, (_, n) => `${field(n)}: Bitte ein gültiges Datum angeben.`],
  [/^Invalid date$/, () => 'Bitte ein gültiges Datum angeben.'],
  [/^Invalid value for '([^']+)'.*$/, (_, n) => `${field(n)}: ungültiger Wert.`],
  [/^Invalid '([^']+)'$/, (_, n) => `${field(n)}: ungültiger Wert.`],
  [/^Invalid status\b.*$/, () => 'Ungültiger Status ausgewählt.'],
  [/^Invalid activity type\b.*$/, () => 'Bitte eine gültige Art auswählen.'],
  [/^Invalid document kind\b.*$/, () => 'Bitte eine gültige Dokumentart auswählen.'],
  [/^Invalid URL\b.*$/, () => 'Bitte eine gültige URL angeben (http/https).'],
  [/^(Website|LinkedIn) must be a valid http\(s\) URL$/, (_, n) => `${n} muss eine gültige http(s)-URL sein.`],
  [/^Invalid tags$/, () => 'Die Tags sind ungültig.'],
  [/^Invalid (?:id|applicationId|application_ids)$|^Missing id$/, () => 'Ungültige Auswahl. Bitte die Seite neu laden.'],
  [/^Status history entry not found$/, () => 'Der Eintrag der Statushistorie wurde nicht gefunden.'],
  [/^Application not found$/, () => 'Die Bewerbung wurde nicht gefunden.'],
  [/^Company not found$/, () => 'Die Firma wurde nicht gefunden.'],
  [/^Contact not found$/, () => 'Der Kontakt wurde nicht gefunden.'],
  [/^Activity not found$/, () => 'Die Aktivität wurde nicht gefunden.'],
  [/^Document not found$/, () => 'Das Dokument wurde nicht gefunden.'],
  [/^Invalid settings$/, () => 'Die Einstellungen sind ungültig.'],
  [/^JSON database driver not initialised$/, () => 'Die Datenbank ist nicht bereit.'],
]

// Text einer Fehlermeldung (Error, String oder IPC-Fehler) auf Deutsch.
export function userMessage(err) {
  const raw = typeof err === 'string' ? err : (err && err.message) || String(err ?? '')
  const msg = raw.replace(IPC_PREFIX, '').trim()
  for (const [pattern, replace] of RULES) {
    if (pattern.test(msg)) return msg.replace(pattern, replace)
  }
  return msg
}
