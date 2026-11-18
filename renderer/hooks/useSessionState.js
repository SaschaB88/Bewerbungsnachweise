import { useEffect, useState } from 'react'

// useState, das den Wert in sessionStorage ablegt (überlebt Seitenwechsel,
// nicht aber einen Neustart der App).
export function useSessionState(key, initial) {
  const [value, setValue] = useState(() => {
    try {
      const raw = window.sessionStorage?.getItem(key)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (parsed && typeof parsed === 'object') return { ...initial, ...parsed }
      }
    } catch {}
    return initial
  })
  useEffect(() => {
    try { window.sessionStorage?.setItem(key, JSON.stringify(value)) } catch {}
  }, [key, value])
  return [value, setValue]
}
