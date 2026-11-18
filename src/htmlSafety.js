"use strict";

// HTML-Escaping und Link-Prüfung für den Main-Prozess.
//
// - escapeHtml(): für HTML, das im Main-Prozess als String gebaut wird
//   (Nachweis-PDF in src/proofExport.js).
// - safeExternalUrl(): nur http(s)-URLs werden im Standardbrowser geöffnet
//   (setWindowOpenHandler / will-navigate in electron/main.js). javascript:,
//   data:, file: usw. werden verworfen.
//
// Die Detailansicht einer Bewerbung lebt seit Review Punkt 12 im React-Renderer
// (src/applicationTimeline.mjs, renderer/App.jsx), nicht mehr als eigenes Fenster.

const HTML_ESCAPES = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
  "`": "&#96;",
};

function escapeHtml(value) {
  if (value === null || value === undefined) return "";
  return String(value).replace(/[&<>"'`]/g, ch => HTML_ESCAPES[ch]);
}

// Gibt die normalisierte URL zurück, wenn sie http(s) ist, sonst null.
function safeExternalUrl(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  let parsed;
  try {
    parsed = new URL(value.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  return parsed.href;
}

module.exports = {
  escapeHtml,
  safeExternalUrl,
};
