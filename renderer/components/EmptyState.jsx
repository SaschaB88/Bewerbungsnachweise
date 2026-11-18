import React from 'react'

// Leerer Zustand mit Call-to-Action (Review P4).
export default function EmptyState({ title, text, children }) {
  return (
    <div className="empty-state">
      <h2 className="empty-state-title">{title}</h2>
      {text && <p className="empty-state-text">{text}</p>}
      {children && <div className="empty-state-actions">{children}</div>}
    </div>
  )
}
