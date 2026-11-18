import React from 'react'
import { safeHttpUrl, safeMailto, safeTel } from '../../src/applicationTimeline.mjs'

// Links nur aus geprüften Werten: http(s) über safeHttpUrl, Kontaktlinks über
// safeMailto und safeTel. http(s)-Links öffnet der Main-Prozess über
// setWindowOpenHandler im Standardbrowser, nie in einem App-Fenster.

export function ExternalLink({ value, label }) {
  const href = safeHttpUrl(value)
  if (!href) return value ? <span title="Kein gültiger http(s)-Link">{value}</span> : null
  return <a className="link" href={href} target="_blank" rel="noopener noreferrer">{label || value}</a>
}

// Kontaktlinks nur aus geprüften Werten (safeMailto, safeTel).
export function ContactPhone({ value }) {
  if (!value) return null
  const tel = safeTel(value)
  return tel ? <a className="link" href={tel}>{value}</a> : <span>{value}</span>
}

export function ContactMail({ value }) {
  if (!value) return null
  const mail = safeMailto(value)
  return mail ? <a className="link" href={mail}>{value}</a> : <span>{value}</span>
}
