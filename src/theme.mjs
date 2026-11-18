// Helles und dunkles Design (Review P4, optional). Die Wahl gilt pro Gerät
// und liegt im localStorage des Renderers, nicht in der Datenbank.
// "system" folgt der Einstellung des Betriebssystems.
//
// ES-Modul ohne DOM-Abhängigkeit, damit es auch die Node-Tests laden können.

export const THEME_STORAGE_KEY = 'bewerbungs-cockpit.theme'
export const THEME_OPTIONS = Object.freeze([
  { value: 'system', label: 'Wie System' },
  { value: 'dark', label: 'Dunkel' },
  { value: 'light', label: 'Hell' },
])

export function normalizeThemePreference(value) {
  return THEME_OPTIONS.some(o => o.value === value) ? value : 'system'
}

// Tatsächlich angezeigtes Design: 'dark' oder 'light'.
export function resolveTheme(preference, systemPrefersDark = true) {
  const pref = normalizeThemePreference(preference)
  if (pref === 'system') return systemPrefersDark ? 'dark' : 'light'
  return pref
}

// storage: Objekt mit getItem/setItem (localStorage); Fehler werden ignoriert,
// z. B. wenn der Speicher gesperrt ist.
export function loadThemePreference(storage) {
  try {
    return normalizeThemePreference(storage && storage.getItem(THEME_STORAGE_KEY))
  } catch {
    return 'system'
  }
}

export function saveThemePreference(storage, value) {
  const pref = normalizeThemePreference(value)
  try {
    if (storage) storage.setItem(THEME_STORAGE_KEY, pref)
  } catch {}
  return pref
}
