"use strict";

// Rendert das Detailfenster einer Bewerbung als statisches HTML im Main-Prozess.
//
// Sicherheitsmodell:
// - Alle Werte aus der Datenbank (Firma, Notizen, Kontakte, ...) laufen durch
//   escapeHtml(), bevor sie im HTML landen.
// - Links werden nur für http(s)-URLs erzeugt (safeExternalUrl). javascript:,
//   data:, file: usw. werden als reiner Text angezeigt.
// - Das Fenster bekommt kein Preload und damit kein window.api. Die einzige
//   Inline-Script-Zeile (Close-Button) ist per CSP-Hash freigegeben, alles
//   andere an Script ist durch die Content-Security-Policy verboten.

const crypto = require("node:crypto");
const {
  CHANNEL_OPTIONS,
  WORK_MODE_OPTIONS,
  EMPLOYMENT_TYPE_OPTIONS,
  RESULT_OPTIONS,
  optionLabel,
} = require("./applicationFields");
const { statusLabel } = require("./statusWorkflow");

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

function linkOrText(value, label) {
  const url = safeExternalUrl(value);
  if (url) {
    return `<a class="link" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`;
  }
  return escapeHtml(value);
}

function formatDate(value) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return escapeHtml(value);
  return escapeHtml(d.toLocaleString("de-DE"));
}

const CLOSE_SCRIPT = "document.getElementById('closeBtn').addEventListener('click',()=>window.close());";
const CLOSE_SCRIPT_HASH = crypto.createHash("sha256").update(CLOSE_SCRIPT, "utf8").digest("base64");

const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  `script-src 'sha256-${CLOSE_SCRIPT_HASH}'`,
  "style-src 'unsafe-inline'",
  "img-src data:",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

const STYLE = `:root{--bg:#0f1115;--bg2:#131722;--surface:rgba(255,255,255,0.06);--text:#e6e9ef;--muted:#9aa4b2;--border:rgba(255,255,255,0.12);--accent:#6ea8fe;--accent-2:#9b8cff}
*{box-sizing:border-box}html,body{height:100%}body{margin:0;font-family:ui-sans-serif,system-ui,Segoe UI,Roboto,Arial,sans-serif;color:var(--text);background:radial-gradient(1200px 800px at 10% -10%, #1a2031 0%, transparent 60%),radial-gradient(1000px 700px at 100% 0%, #1a1f2b 0%, transparent 55%),linear-gradient(180deg, var(--bg) 0%, var(--bg2) 100%)}.container{max-width:900px;margin:0 auto;padding:24px}header{margin-bottom:16px}h1{font-size:24px;margin:0 0 6px}p{color:var(--muted);margin:0}.panel{border:1px solid var(--border);border-radius:14px;background:rgba(255,255,255,0.03);box-shadow:0 10px 24px rgba(0,0,0,0.25);padding:16px;margin-top:14px}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.grid .full{grid-column:1 / -1}.label{color:var(--muted);font-size:13px}.value{font-weight:600}.badge{display:inline-block;padding:4px 8px;border-radius:999px;font-size:12px;border:1px solid var(--border);background:var(--surface)}.btn{position:fixed;right:20px;bottom:20px;padding:10px 16px;border-radius:12px;border:1px solid var(--border);background:linear-gradient(135deg, var(--accent), var(--accent-2));color:#0b1020;font-weight:700;cursor:pointer}.link{color:var(--accent)}
table{width:100%;border-collapse:collapse;margin-top:8px}th,td{border:1px solid var(--border);padding:8px 10px;text-align:left}th{background:rgba(255,255,255,0.04);color:var(--muted)}.prewrap{white-space:pre-wrap}`;

function formatDay(value) {
  if (!value) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
  return escapeHtml(m ? `${m[3]}.${m[2]}.${m[1]}` : value);
}

function field(label, valueHtml, full = false) {
  return `<div${full ? ' class="full"' : ""}><div class="label">${escapeHtml(label)}</div><div class="value">${valueHtml || "–"}</div></div>`;
}

// Felder für den Nachweis beim Amt (Review Punkt 5). Werte sind bereits
// maskiert, bevor sie in field() landen.
function renderProofFields(a) {
  const address = [a.employer_street, [a.employer_zip, a.employer_city].filter(Boolean).join(" ")]
    .filter(Boolean)
    .map(escapeHtml)
    .join("<br/>");
  const vv = a.placement_proposal
    ? ["Ja", a.vv_number ? `Nr. ${escapeHtml(a.vv_number)}` : "", a.vv_response_due ? `Rückmeldung bis ${formatDay(a.vv_response_due)}` : ""]
      .filter(Boolean)
      .join(", ")
    : "Nein";
  const location = [escapeHtml(a.location), escapeHtml(optionLabel(WORK_MODE_OPTIONS, a.work_mode))].filter(Boolean).join(", ");
  return [
    field("Beworben am", formatDay(a.applied_at)),
    field("Art der Bewerbung", escapeHtml(optionLabel(CHANNEL_OPTIONS, a.channel))),
    field("Fundstelle", escapeHtml(a.source)),
    field("Kennziffer", escapeHtml(a.reference_number)),
    field("Vermittlungsvorschlag", vv),
    field("Anschrift Arbeitgeber", address),
    field("Standort", location),
    field("Anstellungsart", escapeHtml(optionLabel(EMPLOYMENT_TYPE_OPTIONS, a.employment_type))),
    field("Gehaltsrahmen", escapeHtml(a.salary_range)),
    field("Ergebnis", escapeHtml(optionLabel(RESULT_OPTIONS, a.result))),
    field("Abgeschlossen am", formatDay(a.closed_at)),
    field("Bewerbungsschluss", formatDay(a.deadline)),
    field("Nachfassen am", formatDay(a.follow_up_at)),
    field("Zuletzt geändert", formatDate(a.updated_at)),
  ].join("");
}

function renderBody(data) {
  if (!data || !data.application) return "<p>Not found.</p>";
  const a = data.application;
  const contacts = Array.isArray(data.contacts) ? data.contacts : [];
  const acts = Array.isArray(data.activities) ? data.activities : [];
  const tags = (Array.isArray(data.tags) ? data.tags : []).map(t => t && t.name).filter(Boolean).join(", ");

  const contactsHtml = contacts.length
    ? "<table><thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Title</th><th>LinkedIn</th></tr></thead><tbody>" +
      contacts.map(c => `<tr><td>${escapeHtml(c.name)}</td><td>${escapeHtml(c.email)}</td><td>${escapeHtml(c.phone)}</td><td>${escapeHtml(c.title)}</td><td>${c.linkedin ? linkOrText(c.linkedin, "link") : ""}</td></tr>`).join("") +
      "</tbody></table>"
    : "<p>No contacts.</p>";

  const actsHtml = acts.length
    ? "<table><thead><tr><th>Type</th><th>Date</th><th>Notes</th></tr></thead><tbody>" +
      acts.map(ac => `<tr><td>${escapeHtml(ac.type)}</td><td>${formatDate(ac.date)}</td><td class="prewrap">${escapeHtml(ac.notes)}</td></tr>`).join("") +
      "</tbody></table>"
    : "<p>No activities.</p>";

  // Statusverlauf (Review Punkt 8), neueste Änderung zuerst.
  const history = (Array.isArray(a.status_history) ? a.status_history : []).slice().reverse();
  const historyHtml = history.length
    ? "<table><thead><tr><th>Datum</th><th>Von</th><th>Nach</th></tr></thead><tbody>" +
      history.map(h => `<tr><td>${formatDate(h.at)}</td><td>${escapeHtml(h.from ? statusLabel(h.from) : "–")}</td><td>${escapeHtml(statusLabel(h.to))}</td></tr>`).join("") +
      "</tbody></table>"
    : "<p>Noch keine Statusänderungen erfasst.</p>";

  return `<div class="grid">` +
    `<div><div class="label">Company</div><div class="value">${escapeHtml(a.company)}</div></div>` +
    `<div><div class="label">Role</div><div class="value">${escapeHtml(a.role)}</div></div>` +
    `<div><div class="label">Status</div><div class="value"><span class="badge">${escapeHtml(statusLabel(a.status))}</span>${a.archived ? ' <span class="badge">Archiviert</span>' : ""}</div></div>` +
    `<div><div class="label">URL</div><div class="value">${a.url ? linkOrText(a.url, "link") : ""}</div></div>` +
    `<div class="full"><div class="label">Notes</div><div class="value prewrap">${escapeHtml(a.notes)}</div></div>` +
    `<div class="full"><div class="label">Tags</div><div class="value">${escapeHtml(tags)}</div></div>` +
    `</div>` +
    `<div class="panel"><div class="label">Nachweis und Details</div><div class="grid" style="margin-top:8px">${renderProofFields(a)}</div></div>` +
    `<div class="panel"><div class="label">Statusverlauf</div>${historyHtml}</div>` +
    `<div class="panel"><div class="label">Contacts</div>${contactsHtml}</div>` +
    `<div class="panel"><div class="label">Activities</div>${actsHtml}</div>`;
}

function renderApplicationDetail(appId, data, { error } = {}) {
  const idText = escapeHtml(appId);
  const body = error ? "<p>Error loading.</p>" : renderBody(data);
  return `<!doctype html><html><head><meta charset="utf-8"/>` +
    `<meta http-equiv="Content-Security-Policy" content="${escapeHtml(CONTENT_SECURITY_POLICY)}"/>` +
    `<meta name="viewport" content="width=device-width, initial-scale=1"/>` +
    `<title>Application ${idText}</title><style>${STYLE}</style></head>` +
    `<body><div class="container"><header><h1>Application Details</h1><p>Full details for #${idText}.</p></header>` +
    `<div id="content" class="panel">${body}</div>` +
    `<button class="btn" id="closeBtn">Close</button></div>` +
    `<script>${CLOSE_SCRIPT}</script></body></html>`;
}

module.exports = {
  escapeHtml,
  safeExternalUrl,
  renderApplicationDetail,
  CONTENT_SECURITY_POLICY,
  CLOSE_SCRIPT,
};
