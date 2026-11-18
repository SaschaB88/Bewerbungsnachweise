// Tastenkürzel der App (Review P4): Strg+N neue Bewerbung, Strg+F Suche.
// Esc schließt Dialoge und das Detailpanel; das regeln die Dialoge selbst.
//
// Liefert den Namen der Aktion oder null. Auf macOS gilt Cmd wie Strg.

export const SHORTCUTS = Object.freeze({
  n: 'new-application',
  f: 'search',
})

export function shortcutFor(event) {
  if (!event || typeof event.key !== 'string') return null
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return null
  return SHORTCUTS[event.key.toLowerCase()] || null
}
