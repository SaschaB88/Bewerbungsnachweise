import React from 'react'

// App-weite Kontexte, bereitgestellt von AppShell (renderer/App.jsx).

// Rückmeldungen als Toasts (Review P4): showToast(text, 'success' | 'info' | 'error')
export const ToastContext = React.createContext(() => {})
export function useToast() {
  return React.useContext(ToastContext)
}

// Neue Bewerbung von überall: Buttons und Strg+N (Review P4).
export const NewApplicationContext = React.createContext(() => {})
export function useNewApplication() {
  return React.useContext(NewApplicationContext)
}

// Detailseite einer Bewerbung (Review Punkt 12): öffnet sie zu einer ID.
export const DetailContext = React.createContext({ openDetail: () => {} })
export function useOpenDetail() {
  return React.useContext(DetailContext).openDetail
}
