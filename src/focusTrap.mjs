// Fokusfalle für Dialoge (Review P4, Barrierefreiheit): Tab und Umschalt+Tab
// bleiben im offenen Dialog. Die Auswahl der Elemente braucht das DOM, die
// Rechenregel ist davon getrennt, damit die Node-Tests sie prüfen können.

export const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')

// Index des nächsten Elements oder -1, wenn der Browser normal weiter-
// springen darf. current: Index des fokussierten Elements (-1 = außerhalb).
export function nextFocusIndex(count, current, backwards) {
  if (count <= 0) return -1
  if (current < 0) return backwards ? count - 1 : 0
  if (backwards && current === 0) return count - 1
  if (!backwards && current === count - 1) return 0
  return -1
}

export function focusableElements(container) {
  if (!container) return []
  return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR))
    .filter(el => !el.closest('[hidden]') && el.getAttribute('aria-hidden') !== 'true')
}

// Für onKeyDown des Dialogs: hält Tab im Container.
export function trapTabKey(event, container) {
  if (event.key !== 'Tab' || !container) return
  const items = focusableElements(container)
  const active = container.ownerDocument ? container.ownerDocument.activeElement : null
  const next = nextFocusIndex(items.length, items.indexOf(active), event.shiftKey)
  if (items.length === 0) {
    event.preventDefault()
    return
  }
  if (next >= 0) {
    event.preventDefault()
    items[next].focus()
  }
}

// Setzt den Fokus auf das erste Feld (oder den Container selbst).
export function focusFirst(container) {
  if (!container) return
  const [first] = focusableElements(container)
  if (first) first.focus()
  else if (typeof container.focus === 'function') container.focus()
}
