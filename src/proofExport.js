"use strict";

// Nachweis-Export (Review Punkt 6): Bewerbungen eines Zeitraums als Liste im
// Stil des Vordrucks "Nachweis über Eigenbemühungen", als PDF (über
// printToPDF im Main-Prozess) und als CSV für Excel.
//
// Alle Funktionen hier sind rein (kein Electron), damit sie testbar bleiben.

const {
  CHANNEL_OPTIONS,
  RESULT_OPTIONS,
  optionLabel,
  parseDay,
  localDayString,
} = require("./applicationFields");
const { escapeHtml } = require("./htmlSafety");
const { statusLabel } = require("./statusWorkflow");

const PROOF_TITLE = "Nachweis über Eigenbemühungen";

// Geplante Bewerbungen sind noch keine Eigenbemühung und tauchen nicht auf.
const EXCLUDED_STATUSES = Object.freeze(["planned"]);

// "2026-11-03" -> "03.11.2026"
function formatDayDe(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day || "");
  return m ? `${m[3]}.${m[2]}.${m[1]}` : "";
}

// Prüft den Zeitraum. Rückgabe { from, to } als "YYYY-MM-DD"; wirft bei
// fehlenden, ungültigen oder vertauschten Daten.
function parsePeriod(input) {
  const from = parseDay(input ? input.from : undefined);
  const to = parseDay(input ? input.to : undefined);
  if (!from || !to) throw new Error("Bitte Beginn und Ende des Zeitraums angeben (JJJJ-MM-TT).");
  if (from > to) throw new Error("Der Beginn des Zeitraums liegt nach dem Ende.");
  return { from, to };
}

// Zeitraum des Monats, in dem `date` liegt (Standard für die Auswahl).
function monthPeriod(date = new Date(), offsetMonths = 0) {
  const first = new Date(date.getFullYear(), date.getMonth() + offsetMonths, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0);
  return { from: localDayString(first), to: localDayString(last) };
}

// Bewerbungen im Zeitraum (nach Bewerbungsdatum, beide Grenzen inklusive),
// chronologisch sortiert. Archivierte Bewerbungen zählen mit: Archivieren
// blendet nur aus, der Nachweis muss vollständig sein.
function selectProofApplications(applications, period) {
  const { from, to } = parsePeriod(period);
  return (Array.isArray(applications) ? applications : [])
    .filter(app => app && app.applied_at && !EXCLUDED_STATUSES.includes(app.status))
    .filter(app => app.applied_at >= from && app.applied_at <= to)
    .sort((a, b) => (a.applied_at === b.applied_at ? a.id - b.id : a.applied_at < b.applied_at ? -1 : 1));
}

function resultText(app) {
  if (app.result) {
    const label = optionLabel(RESULT_OPTIONS, app.result);
    return app.closed_at ? `${label} (${formatDayDe(app.closed_at)})` : label;
  }
  return statusLabel(app.status);
}

function placementText(app) {
  if (!app.placement_proposal) return "";
  return app.vv_number ? `Ja, Nr. ${app.vv_number}` : "Ja";
}

// Anschrift für den Nachweis: die an der Bewerbung eingetragene (abweichende)
// Anschrift, sonst die der Firma (company_address aus listApplications).
function proofAddress(app) {
  const own = { street: app.employer_street, zip: app.employer_zip, city: app.employer_city };
  const hasOwn = Boolean(own.street || own.zip || own.city);
  const source = hasOwn ? own : (app.company_address || {});
  return { street: source.street || "", zip: source.zip || "", city: source.city || "" };
}

// Eine Zeile pro Bewerbung mit lesbaren deutschen Werten.
function buildProofRows(applications) {
  return applications.map((app, index) => ({
    number: index + 1,
    applicationId: app.id,
    date: formatDayDe(app.applied_at),
    company: app.company || "",
    ...proofAddress(app),
    role: app.role || "",
    referenceNumber: app.reference_number || "",
    channel: app.channel ? optionLabel(CHANNEL_OPTIONS, app.channel) : "",
    source: app.source || "",
    placement: placementText(app),
    result: resultText(app),
  }));
}

function normalizeProfile(settings) {
  const s = settings && typeof settings === "object" ? settings : {};
  const str = v => (typeof v === "string" ? v.trim() : "");
  return {
    applicantName: str(s.applicant_name),
    customerNumber: str(s.customer_number),
    bgNumber: str(s.bg_number),
  };
}

// Alles, was PDF, CSV und Vorschau brauchen, in einem Objekt.
function buildProofReport(applications, period, settings, now = new Date()) {
  const p = parsePeriod(period);
  const selected = selectProofApplications(applications, p);
  const rows = buildProofRows(selected);
  return {
    title: PROOF_TITLE,
    period: p,
    periodLabel: `${formatDayDe(p.from)} bis ${formatDayDe(p.to)}`,
    createdAt: formatDayDe(localDayString(now)),
    profile: normalizeProfile(settings),
    rows,
    // Was die Nachweis-Historie festhält (id, Datum, Firma, Stelle je Bewerbung).
    applications: selected.map(app => ({
      id: app.id,
      applied_at: app.applied_at,
      company: app.company || "",
      role: app.role || "",
    })),
  };
}

function proofFileName(period, extension) {
  return `Eigenbemuehungen_${period.from}_bis_${period.to}.${extension}`;
}

// --- CSV --------------------------------------------------------------------

const CSV_COLUMNS = Object.freeze([
  ["number", "Lfd. Nr."],
  ["date", "Bewerbungsdatum"],
  ["company", "Arbeitgeber"],
  ["street", "Straße"],
  ["zip", "PLZ"],
  ["city", "Ort"],
  ["role", "Stelle"],
  ["referenceNumber", "Kennziffer"],
  ["channel", "Art der Bewerbung"],
  ["source", "Fundstelle"],
  ["placement", "Vermittlungsvorschlag"],
  ["result", "Ergebnis / Stand"],
]);

// Zellen, die Excel als Formel deuten würde, bekommen ein führendes
// Hochkomma (Schutz vor CSV-Injection aus kopierten Anzeigentexten).
function csvCell(value) {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[";\r\n]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}

// Semikolon als Trenner, CRLF und UTF-8-BOM: So öffnet ein deutsches Excel
// die Datei per Doppelklick mit korrekten Spalten und Umlauten.
function renderProofCsv(report) {
  const lines = [CSV_COLUMNS.map(([, label]) => csvCell(label)).join(";")];
  for (const row of report.rows) {
    lines.push(CSV_COLUMNS.map(([key]) => csvCell(row[key])).join(";"));
  }
  return "﻿" + lines.join("\r\n") + "\r\n";
}

// --- PDF (HTML für printToPDF) ---------------------------------------------

// Druckseite ohne Skripte: Inhalte sind maskiert, die CSP verbietet zusätzlich
// jedes Script und jeden Netzwerkzugriff.
const PRINT_CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "style-src 'unsafe-inline'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

// Helles Drucklayout, unabhängig vom Dark Theme der App.
const PRINT_STYLE = `@page{size:A4 landscape;margin:14mm 12mm 16mm}
*{box-sizing:border-box}
html,body{background:#fff;color:#111;margin:0}
body{font-family:"Segoe UI",Arial,Helvetica,sans-serif;font-size:10pt;line-height:1.35}
h1{font-size:15pt;margin:0 0 8px}
.head{display:grid;grid-template-columns:auto 1fr auto 1fr;gap:3px 10px;margin-bottom:12px;max-width:190mm}
.head .k{color:#555}
.head .v{font-weight:600;border-bottom:1px solid #999;min-height:1.3em}
table{width:100%;border-collapse:collapse;table-layout:fixed}
thead{display:table-header-group}
tr{page-break-inside:avoid;break-inside:avoid}
th,td{border:1px solid #444;padding:4px 6px;vertical-align:top;text-align:left;overflow-wrap:anywhere}
th{background:#e9e9e9;font-weight:600}
.c-nr{width:9mm;text-align:right}
.c-date{width:22mm}
.c-emp{width:70mm}
.c-role{width:62mm}
.c-chan{width:32mm}
.sub{color:#444;font-size:9pt}
.empty{text-align:center;color:#555;padding:14px}
.sign{margin-top:22px;display:grid;grid-template-columns:1fr 1fr;gap:30px;max-width:190mm;page-break-inside:avoid}
.sign div{border-top:1px solid #444;padding-top:3px;color:#555;font-size:9pt}
.note{margin-top:10px;color:#555;font-size:9pt}`;

function lines(...parts) {
  return parts.filter(Boolean).map(escapeHtml).join("<br/>");
}

function renderRow(row) {
  const address = [row.street, [row.zip, row.city].filter(Boolean).join(" ")].filter(Boolean);
  const employer = `<strong>${escapeHtml(row.company)}</strong>` +
    (address.length ? `<br/><span class="sub">${lines(...address)}</span>` : "");
  const roleSub = [
    row.referenceNumber ? `Kennziffer: ${row.referenceNumber}` : "",
    row.placement ? `Vermittlungsvorschlag: ${row.placement}` : "",
    row.source ? `Fundstelle: ${row.source}` : "",
  ].filter(Boolean);
  const role = escapeHtml(row.role) + (roleSub.length ? `<br/><span class="sub">${lines(...roleSub)}</span>` : "");
  return `<tr><td class="c-nr">${escapeHtml(row.number)}</td><td class="c-date">${escapeHtml(row.date)}</td>` +
    `<td class="c-emp">${employer}</td><td class="c-role">${role}</td>` +
    `<td class="c-chan">${escapeHtml(row.channel)}</td><td>${escapeHtml(row.result)}</td></tr>`;
}

function renderProofHtml(report) {
  const { profile } = report;
  const head =
    `<div class="head">` +
    `<div class="k">Name:</div><div class="v">${escapeHtml(profile.applicantName)}</div>` +
    `<div class="k">Zeitraum:</div><div class="v">${escapeHtml(report.periodLabel)}</div>` +
    `<div class="k">Kundennummer:</div><div class="v">${escapeHtml(profile.customerNumber)}</div>` +
    `<div class="k">BG-Nummer:</div><div class="v">${escapeHtml(profile.bgNumber)}</div>` +
    `</div>`;
  const body = report.rows.length
    ? report.rows.map(renderRow).join("")
    : `<tr><td colspan="6" class="empty">Keine Bewerbungen im gewählten Zeitraum.</td></tr>`;
  const table =
    `<table><thead><tr><th class="c-nr">Nr.</th><th class="c-date">Datum</th>` +
    `<th class="c-emp">Arbeitgeber mit Anschrift</th><th class="c-role">Stelle</th>` +
    `<th class="c-chan">Art der Bewerbung</th><th>Ergebnis / Stand</th></tr></thead>` +
    `<tbody>${body}</tbody></table>`;
  const sign =
    `<p class="note">Anzahl Bewerbungen im Zeitraum: ${escapeHtml(report.rows.length)} · erstellt am ${escapeHtml(report.createdAt)}</p>` +
    `<div class="sign"><div>Ort, Datum</div><div>Unterschrift</div></div>`;
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"/>` +
    `<meta http-equiv="Content-Security-Policy" content="${escapeHtml(PRINT_CONTENT_SECURITY_POLICY)}"/>` +
    `<title>${escapeHtml(`${report.title} ${report.periodLabel}`)}</title><style>${PRINT_STYLE}</style></head>` +
    `<body><h1>${escapeHtml(report.title)}</h1>${head}${table}${sign}</body></html>`;
}

// Fußzeile für printToPDF (eigene Vorlage von Chromium, nur Seitenzahlen).
const PDF_FOOTER_TEMPLATE =
  `<div style="width:100%;font-size:8px;color:#555;text-align:right;padding:0 12mm;font-family:Arial,sans-serif">` +
  `Seite <span class="pageNumber"></span> von <span class="totalPages"></span></div>`;

module.exports = {
  PROOF_TITLE,
  CSV_COLUMNS,
  PRINT_CONTENT_SECURITY_POLICY,
  PDF_FOOTER_TEMPLATE,
  formatDayDe,
  parsePeriod,
  monthPeriod,
  selectProofApplications,
  buildProofRows,
  buildProofReport,
  proofFileName,
  csvCell,
  renderProofCsv,
  renderProofHtml,
};
