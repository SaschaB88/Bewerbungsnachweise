import React, { useEffect, useState } from 'react'
import { focusFirst, trapTabKey } from '../../src/focusTrap.mjs'

// Fokus zurückgeben, wenn ein Dialog oder das Detailpanel schließt. Gibt es
// das auslösende Element nicht mehr (z. B. der Löschen-Button einer gerade
// gelöschten Zeile), landet der Fokus im Inhaltsbereich statt im Nichts.
export function restoreFocus(el) {
  try {
    if (el && el !== document.body && document.contains(el)) el.focus()
    else document.querySelector('main.content')?.focus()
  } catch {}
}

// Dialog mit Fokusfalle (Review P4): Esc oder Klick neben den Dialog
// schließt ihn, der Fokus kehrt danach zum auslösenden Element zurück.
// Den Startfokus setzen Formulare per autoFocus selbst (React fokussiert beim
// Einfügen, also vor diesem Effect); sonst bekommt ihn das erste Bedienelement.
export default function Modal({ label, onClose, children, wide = false, role = 'dialog' }) {
  const ref = React.useRef(null)
  const onCloseRef = React.useRef(onClose)
  onCloseRef.current = onClose
  // Auslöser beim ersten Rendern merken, bevor autoFocus den Fokus verschiebt.
  const [returnTo] = useState(() => document.activeElement)
  useEffect(() => {
    if (ref.current && !ref.current.contains(document.activeElement)) focusFirst(ref.current)
    return () => restoreFocus(returnTo)
  }, [returnTo])
  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onCloseRef.current()
      return
    }
    trapTabKey(e, ref.current)
  }
  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div
        ref={ref}
        className={`modal${wide ? ' modal-wide' : ''}`}
        role={role}
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        {children}
      </div>
    </div>
  )
}
