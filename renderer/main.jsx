import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import { loadThemePreference, resolveTheme } from '../src/theme.mjs'
import './style.css'

// Design vor dem ersten Rendern setzen, damit nichts aufblitzt.
try {
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true
  document.documentElement.dataset.theme = resolveTheme(loadThemePreference(window.localStorage), prefersDark)
} catch {}

const root = createRoot(document.getElementById('root'))
root.render(<App />)
