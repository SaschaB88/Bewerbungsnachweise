// Prüfung von http(s)-Links an einer Stelle für Renderer und Main-Prozess.
//
// ES-Modul ohne Electron- oder DOM-Abhängigkeit: Vite und die Vitest-Tests
// importieren es direkt, der Main-Prozess (CommonJS, z. B. src/db.js und
// src/htmlSafety.js) lädt es per require().
//
// Nur so geprüfte Werte werden als Link ausgegeben oder im Standardbrowser
// geöffnet; javascript:, data:, file: usw. werden verworfen.

// Gibt die normalisierte URL zurück, wenn sie http(s) ist, sonst null.
export function safeHttpUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return null
  let parsed
  try {
    parsed = new URL(value.trim())
  } catch {
    return null
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
  return parsed.href
}

// true, wenn value eine gültige http(s)-URL ist.
export function isValidHttpUrl(value) {
  return safeHttpUrl(value) !== null
}
