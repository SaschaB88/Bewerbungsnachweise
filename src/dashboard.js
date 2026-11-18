"use strict";

// Ersatzseite, wenn die React-Oberfläche (dist/index.html) fehlt, z. B. weil
// `npm run build:renderer` noch nicht gelaufen ist. Review P4: zeigt echte
// Zählungen aus der Datenbank statt Fantasiewerten und sagt, was zu tun ist.

const PRODUCT_NAME = "Bewerbungs-Cockpit";

const HINTS = {
  // electron/main.js: dist/index.html fehlt
  "no-ui": "Die Oberfläche wurde nicht gefunden. Bitte <code>npm run build:renderer</code> ausführen und die App neu starten.",
  // src/boot.js: Electron ist nicht installiert
  "no-electron": "Electron ist nicht installiert. Bitte <code>npm install</code> ausführen und mit <code>npm start</code> starten.",
};

// stats: Ergebnis von getStats() aus src/db.js, oder null ohne Datenbank.
// reason: "no-ui" (Standard) oder "no-electron", bestimmt den Hinweistext.
function dashboardData(stats = null, { reason = "no-ui", now = new Date() } = {}) {
  const valid = stats && typeof stats === "object";
  const count = (name) => {
    const n = valid ? Number(stats[name]) : NaN;
    return Number.isFinite(n) && n >= 0 ? n : null;
  };
  return {
    title: PRODUCT_NAME,
    stats: {
      applications: count("applications"),
      contacts: count("contacts"),
      activities: count("activities"),
    },
    hasDatabase: Boolean(valid),
    reason: HINTS[reason] ? reason : "no-ui",
    generatedAt: now.toISOString(),
  };
}

function formatGeneratedAt(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.valueOf())) return "";
  return d.toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" });
}

function renderDashboard(model) {
  const { title, stats, hasDatabase, reason, generatedAt } = model;
  const style = `
    :root{--bg:#0f1115;--surface:rgba(255,255,255,0.06);--border:rgba(255,255,255,0.12);--text:#e6e9ef;--muted:#9aa4b2}
    *{box-sizing:border-box}
    body{margin:0;padding:24px;font-family:ui-sans-serif, system-ui, Segoe UI, Roboto, Arial, sans-serif;color:var(--text);background:var(--bg)}
    h1{font-size:26px;margin:0 0 6px}
    p{color:var(--muted);margin:0 0 8px}
    code{background:var(--surface);padding:2px 6px;border-radius:6px}
    .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:14px;margin-top:14px}
    .card{border:1px solid var(--border);border-radius:14px;padding:16px;background:var(--surface)}
    .kpi{font-weight:700;font-size:22px;margin-top:6px}
    .label{color:var(--muted);font-size:13px}
    footer{margin-top:20px;font-size:12px;color:var(--muted)}
  `;
  const cards = hasDatabase
    ? `<section class="grid" aria-label="Gespeicherte Daten">
        ${card("Bewerbungen", stats.applications)}
        ${card("Kontakte", stats.contacts)}
        ${card("Aktivitäten", stats.activities)}
      </section>`
    : reason === "no-electron" ? "" : `<p>Die Datenbank konnte nicht geöffnet werden.</p>`;
  return `<!doctype html>
  <html lang="de">
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>${escapeHtml(title)}</title>
      <style>${style}</style>
    </head>
    <body>
      <header>
        <h1>${escapeHtml(title)}</h1>
        <p>${HINTS[reason] || HINTS["no-ui"]}</p>
      </header>
      ${cards}
      <footer>Stand: ${escapeHtml(formatGeneratedAt(generatedAt))}</footer>
    </body>
  </html>`;
}

function card(label, value) {
  const shown = value === null || value === undefined ? "–" : String(value);
  return `<div class="card"><div class="label">${escapeHtml(label)}</div><div class="kpi">${escapeHtml(shown)}</div></div>`;
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

module.exports = {
  PRODUCT_NAME,
  dashboardData,
  renderDashboard,
};
