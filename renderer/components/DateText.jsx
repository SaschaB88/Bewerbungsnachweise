import React from 'react'
import { formatDateTime, formatRelative, machineDate } from '../../src/dateFormat.mjs'

// Datum in de-DE mit relativer Angabe (Review P4). primary="relative"
// zeigt "vor 3 Tagen" und das genaue Datum als Tooltip.
export default function DateText({ value, primary = 'absolute' }) {
  const absolute = formatDateTime(value)
  if (!absolute) return null
  const relative = formatRelative(value)
  if (primary === 'relative') {
    return <time dateTime={machineDate(value)} title={absolute}>{relative}</time>
  }
  return (
    <time dateTime={machineDate(value)} title={relative}>
      {absolute}{relative && <span className="date-relative"> · {relative}</span>}
    </time>
  )
}
