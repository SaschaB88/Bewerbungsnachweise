import React, { useEffect, useState } from 'react'
import { THEME_OPTIONS, loadThemePreference, saveThemePreference, resolveTheme } from '../../src/theme.mjs'

// Helles oder dunkles Design (Review P4, optional). Bei "Wie System" folgt
// die App einem Wechsel im Betriebssystem auch während sie läuft.
export default function ThemeSwitcher() {
  const [pref, setPref] = useState(() => loadThemePreference(window.localStorage))
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)')
    const apply = () => {
      document.documentElement.dataset.theme = resolveTheme(pref, media ? media.matches : true)
    }
    apply()
    if (pref !== 'system' || !media) return
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [pref])
  return (
    <div className="theme-switcher">
      <label htmlFor="theme-select">Darstellung</label>
      <select id="theme-select" value={pref} onChange={e => setPref(saveThemePreference(window.localStorage, e.target.value))}>
        {THEME_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  )
}
