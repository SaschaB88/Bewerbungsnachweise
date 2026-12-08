"use strict";

// Nachweis-Historie (Review 2, F3): Bei jedem Export wird festgehalten,
// welcher Zeitraum, in welchem Format und mit welchen Bewerbungen erstellt
// wurde. Daraus entstehen das Kennzeichen "im Nachweis enthalten" an der
// Bewerbung, die Warnung beim Löschen oder Ändern des Datums und der
// Dashboard-Hinweis auf fehlende Monate.
//
// Alles hier ist rein (kein Electron, keine Datenbank), damit es testbar bleibt.

const { parseDay, localDayString } = require("./applicationFields");
const { selectProofApplications, monthPeriod, formatDayDe } = require("./proofExport");

const PROOF_FORMATS = Object.freeze(["pdf", "csv"]);
const FORMAT_LABELS = Object.freeze({ pdf: "PDF", csv: "CSV" });

const MONTH_NAMES = Object.freeze([
  "Januar", "Februar", "März", "April", "Mai", "Juni",
  "Juli", "August", "September", "Oktober", "November", "Dezember",
]);

// Wie viele abgeschlossene Monate das Dashboard rückwirkend prüft. Ältere
// Monate (vor der Einführung der Historie) würden sonst dauerhaft mahnen.
const MONTHS_CHECKED = 3;

function text(value, max = 200) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function normalizeEntry(raw) {
  const id = Number(raw && raw.id);
  if (!Number.isInteger(id) || id <= 0) return null;
  return {
    id,
    applied_at: parseDay(raw.applied_at) || null,
    company: text(raw.company),
    role: text(raw.role),
  };
}

// Prüft eine gespeicherte Zeile; null bei unbrauchbaren Daten.
function normalizeSubmissionRow(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = Number(raw.id);
  const from = parseDay(raw.period_from);
  const to = parseDay(raw.period_to);
  const exportedAt = typeof raw.exported_at === "string" && !Number.isNaN(new Date(raw.exported_at).valueOf())
    ? raw.exported_at
    : null;
  if (!Number.isInteger(id) || id <= 0 || !from || !to || !exportedAt) return null;
  const entries = (Array.isArray(raw.entries) ? raw.entries : []).map(normalizeEntry).filter(Boolean);
  const ids = entries.map(e => e.id);
  return {
    id,
    exported_at: exportedAt,
    period_from: from,
    period_to: to,
    format: PROOF_FORMATS.includes(raw.format) ? raw.format : "pdf",
    count: ids.length,
    application_ids: ids,
    entries,
  };
}

// Neue Zeile (ohne id) aus einem Export. rows: Zeilen des Berichts mit
// applicationId; sie enthalten schon Datum, Firma und Stelle.
function buildSubmission({ period, format, applications, now = new Date() }) {
  if (!PROOF_FORMATS.includes(format)) throw new Error("Unbekanntes Exportformat");
  const entries = (applications || []).map(normalizeEntry).filter(Boolean);
  return {
    exported_at: now.toISOString(),
    period_from: period.from,
    period_to: period.to,
    format,
    count: entries.length,
    application_ids: entries.map(e => e.id),
    entries,
  };
}

function submissionDay(sub) {
  return localDayString(new Date(sub.exported_at));
}

// Kurzfassung für die Oberfläche.
function summarizeSubmission(sub) {
  return {
    id: sub.id,
    day: submissionDay(sub),
    exported_at: sub.exported_at,
    format: sub.format,
    format_label: FORMAT_LABELS[sub.format] || sub.format,
    period_from: sub.period_from,
    period_to: sub.period_to,
    period_label: `${formatDayDe(sub.period_from)} bis ${formatDayDe(sub.period_to)}`,
    count: sub.count,
  };
}

function newestFirst(a, b) {
  return a.exported_at === b.exported_at ? b.id - a.id : a.exported_at < b.exported_at ? 1 : -1;
}

// Nachweise je Bewerbungs-ID, neueste zuerst.
function submissionsByApplication(submissions) {
  const map = new Map();
  for (const sub of (submissions || []).slice().sort(newestFirst)) {
    for (const appId of sub.application_ids) {
      if (!map.has(appId)) map.set(appId, []);
      map.get(appId).push(summarizeSubmission(sub));
    }
  }
  return map;
}

// "im Nachweis vom 05.12.2026 enthalten" (bei mehreren: Anzahl dazu).
function proofBadgeText(proofSubmissions) {
  const list = Array.isArray(proofSubmissions) ? proofSubmissions : [];
  if (!list.length) return "";
  const first = `im Nachweis vom ${formatDayDe(list[0].day)} enthalten`;
  return list.length > 1 ? `${first} (+${list.length - 1} weitere)` : first;
}

// Letzter Nachweis mit genau diesem Zeitraum und was sich seither geändert
// hat. aktuelleIds: IDs, die der Export heute enthielte.
function compareWithLastSubmission(submissions, period, currentIds) {
  const last = (submissions || [])
    .filter(s => s.period_from === period.from && s.period_to === period.to)
    .sort(newestFirst)[0];
  if (!last) return null;
  const now = new Set(currentIds);
  const before = new Set(last.application_ids);
  return {
    ...summarizeSubmission(last),
    added: currentIds.filter(id => !before.has(id)).length,
    removed: last.application_ids.filter(id => !now.has(id)).length,
  };
}

function monthLabel(from, now) {
  const [year, month] = from.split("-").map(Number);
  const name = MONTH_NAMES[month - 1];
  return year === now.getFullYear() ? name : `${name} ${year}`;
}

// Abgeschlossene Monate, für die kein (vollständiger) Nachweis vorliegt.
//   missing:  Es gibt Bewerbungen, aber keinen Export, der den ganzen Monat abdeckt.
//   outdated: Es gibt einen Export, aber seither sind Bewerbungen dazugekommen.
function proofMonthStatus(applications, submissions, now = new Date(), monthsBack = MONTHS_CHECKED) {
  const out = [];
  for (let offset = -1; offset >= -monthsBack; offset -= 1) {
    const period = monthPeriod(now, offset);
    const apps = selectProofApplications(applications, period);
    if (!apps.length) continue;
    const covering = (submissions || [])
      .filter(s => s.period_from <= period.from && s.period_to >= period.to)
      .sort(newestFirst)[0];
    const base = { ...period, label: monthLabel(period.from, now), count: apps.length };
    if (!covering) {
      out.push({ ...base, state: "missing", text: `Nachweis für ${base.label} noch nicht erstellt` });
      continue;
    }
    const known = new Set(covering.application_ids);
    const extra = apps.filter(a => !known.has(a.id)).length;
    if (extra > 0) {
      out.push({
        ...base,
        state: "outdated",
        added: extra,
        text: `Nachweis für ${base.label} vom ${formatDayDe(submissionDay(covering))} ist nicht mehr aktuell: ` +
          `${extra} ${extra === 1 ? "Bewerbung" : "Bewerbungen"} seither hinzugekommen`,
      });
    }
  }
  return out;
}

module.exports = {
  monthLabel,
  PROOF_FORMATS,
  MONTHS_CHECKED,
  normalizeSubmissionRow,
  buildSubmission,
  summarizeSubmission,
  submissionsByApplication,
  proofBadgeText,
  compareWithLastSubmission,
  proofMonthStatus,
};
