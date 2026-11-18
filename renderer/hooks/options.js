import { useEffect, useState } from 'react'
import STATUS_OPTIONS from '../../src/statusOptions.json'
import { useResource } from '../DataStore.jsx'

// Auswahllisten aus dem Main-Prozess (per IPC). Die Standardlisten hier
// greifen nur, falls der Main-Prozess nicht antwortet.

// Lädt eine Liste [{ value, label }] über window.api[method]; bis dahin und
// bei Fehlern gilt fallback.
function useOptionList(method, fallback) {
  const [options, setOptions] = useState(fallback)
  useEffect(() => {
    let alive = true
    Promise.resolve(window.api?.[method]?.())
      .then(o => { if (alive && Array.isArray(o) && o.length) setOptions(o) })
      .catch(() => {})
    return () => { alive = false }
  }, [method])
  return options
}

// Status-Schlüssel mit Anzeigetext. Quelle für Main-Prozess und Renderer ist
// src/statusOptions.json (siehe src/statusWorkflow.js).
export const DEFAULT_STATUS_OPTIONS = STATUS_OPTIONS

export function useStatusOptions() {
  return useOptionList('getStatusOptions', DEFAULT_STATUS_OPTIONS)
}

// Aktivitätstypen (Quelle: src/activityTypes.js).
export const DEFAULT_ACTIVITY_TYPE_OPTIONS = [
  { value: 'phone_interview', label: 'Telefoninterview' },
  { value: 'interview', label: 'Vorstellungsgespräch' },
  { value: 'assessment', label: 'Assessment' },
  { value: 'follow_up', label: 'Nachfassen' },
  { value: 'acknowledgement', label: 'Eingangsbestätigung' },
  { value: 'rejection', label: 'Absage erhalten' },
  { value: 'other', label: 'Sonstiges' },
]

export function useActivityTypeOptions() {
  return useOptionList('getActivityTypeOptions', DEFAULT_ACTIVITY_TYPE_OPTIONS)
}

// Dokumentarten (Review Punkt 14, Quelle: src/db.js).
export const DEFAULT_DOCUMENT_KINDS = [
  { value: 'cover_letter', label: 'Anschreiben' },
  { value: 'cv', label: 'Lebenslauf' },
  { value: 'job_ad', label: 'Stellenanzeige' },
  { value: 'certificate', label: 'Zeugnis / Nachweis' },
  { value: 'other', label: 'Sonstiges' },
]

export function useDocumentKinds() {
  return useOptionList('getDocumentKinds', DEFAULT_DOCUMENT_KINDS)
}

// Zusätzliche Bewerbungsfelder (Nachweis beim Amt). Die Auswahllisten kommen
// aus src/applicationFields.js, damit Schlüssel und Bezeichnungen nur an einer
// Stelle gepflegt werden.
const EMPTY_FIELD_OPTIONS = { channels: [], sources: [], workModes: [], employmentTypes: [], results: [] }

export function useApplicationFieldOptions() {
  const [options, setOptions] = useState(EMPTY_FIELD_OPTIONS)
  useEffect(() => {
    let alive = true
    Promise.resolve(window.api?.getApplicationFieldOptions?.())
      .then(o => { if (alive && o) setOptions({ ...EMPTY_FIELD_OPTIONS, ...o }) })
      .catch(() => {})
    return () => { alive = false }
  }, [])
  return options
}

// Firmen für Auswahllisten aus dem gemeinsamen Store (Review Punkt 13).
export function useCompanies() {
  return useResource('companies').data || []
}
