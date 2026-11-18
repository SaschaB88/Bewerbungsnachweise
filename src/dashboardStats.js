"use strict";

// Dashboard mit echten Kennzahlen (Review Punkt 10).
//
// - Offene Bewerbungen nach Status
// - Bewerbungen diese und letzte Woche (Montag bis Sonntag)
// - Antwortquote, Einladungsquote
// - Ø Tage bis zur ersten Antwort
// - Funnel: Beworben → Antwort → Gespräch → Angebot → Eingestellt
//
// Gezählt wird wie im Nachweis und beim Monatsziel: "Beworben" heißt
// Status nicht "Geplant"; archivierte Bewerbungen zählen bei Wochen, Quoten
// und Funnel mit (Archivieren blendet nur aus). Bei den offenen Bewerbungen
// fehlen sie, weil dort nichts mehr zu tun ist.
//
// Ob eine Bewerbung eine Stufe erreicht hat, ergibt sich aus dem aktuellen
// Status, der Statushistorie und dem Feld "Ergebnis". Eine Absage nach dem
// Gespräch zählt also weiter als Einladung. Ausnahme "Eingestellt": Das ist
// ein Endzustand und zählt nur, solange die Bewerbung dort steht. Wer danach
// auf "Zurückgezogen" oder "Absage erhalten" wechselt, ist nicht (mehr)
// eingestellt; das erreichte Angebot bleibt aber gezählt.
//
// Rein (kein Electron), damit testbar.

const { localDayString } = require("./applicationFields");
const { STATUS_OPTIONS } = require("./statusWorkflow");
const { selectProofApplications } = require("./proofExport");

const DAY_MS = 24 * 60 * 60 * 1000;

// Abgeschlossen: nicht mehr offen, auch wenn nicht archiviert.
const CLOSED_STATUSES = Object.freeze(["hired", "rejected", "withdrawn"]);

// Status, die eine Reaktion der Firma bedeuten.
const RESPONSE_STATUSES = Object.freeze(["acknowledged", "interview", "offer", "hired", "rejected"]);
const INTERVIEW_STATUSES = Object.freeze(["interview", "offer", "hired"]);
const OFFER_STATUSES = Object.freeze(["offer", "hired"]);

// Status, die einer Zusage im Feld Ergebnis widersprechen. Der Status ist
// das, was zuletzt geändert wurde, und hat dann Vorrang.
const NOT_HIRED_STATUSES = Object.freeze(["withdrawn", "rejected", "no_response"]);

// Ergebnis-Werte (Feld result), die eine Reaktion der Firma bedeuten.
const RESPONSE_RESULTS = Object.freeze(["offer_accepted", "rejected"]);

const FUNNEL_STAGES = Object.freeze([
  { key: "sent", label: "Beworben" },
  { key: "response", label: "Antwort erhalten" },
  { key: "interview", label: "Vorstellungsgespräch" },
  { key: "offer", label: "Angebot" },
  { key: "hired", label: "Eingestellt" },
]);

function dayStart(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day || "");
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

// Woche (Montag bis Sonntag), in der `date` liegt, verschoben um
// offsetWeeks. Liefert { from, to } als JJJJ-MM-TT.
function weekPeriod(date = new Date(), offsetWeeks = 0) {
  const weekday = (date.getDay() + 6) % 7; // Montag = 0
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate() - weekday + offsetWeeks * 7);
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  return { from: localDayString(monday), to: localDayString(sunday) };
}

function isSent(app) {
  return !!app && app.status !== "planned";
}

// Alle Status, die die Bewerbung je hatte (aktuell und laut Historie).
function reachedStatuses(app) {
  const reached = new Set([app.status]);
  for (const entry of Array.isArray(app.status_history) ? app.status_history : []) {
    if (entry && entry.to) reached.add(entry.to);
  }
  return reached;
}

function reachedAny(app, statuses) {
  const reached = reachedStatuses(app);
  return statuses.some(s => reached.has(s));
}

function hasResponse(app) {
  return reachedAny(app, RESPONSE_STATUSES) || RESPONSE_RESULTS.includes(app.result);
}

function hasInterview(app) {
  return reachedAny(app, INTERVIEW_STATUSES);
}

function hasOffer(app) {
  return reachedAny(app, OFFER_STATUSES) || app.result === "offer_accepted";
}

function isHired(app) {
  if (app.status === "hired") return true;
  return app.result === "offer_accepted" && !NOT_HIRED_STATUSES.includes(app.status);
}

// Ganze Tage vom Bewerbungsdatum bis zur ersten Antwort. Gezählt wird nur ein
// echter Statuswechsel (from gesetzt) in einen Antwort-Status; der erste
// Eintrag beim Anlegen sagt nichts über die Antwortzeit. null, wenn unbekannt.
function daysToResponse(app) {
  if (!isSent(app) || !app.applied_at) return null;
  const start = dayStart(app.applied_at);
  if (!start) return null;
  const history = Array.isArray(app.status_history) ? app.status_history : [];
  const first = history.find(e => e && e.from && RESPONSE_STATUSES.includes(e.to));
  if (!first) return null;
  const at = new Date(first.at);
  if (Number.isNaN(at.valueOf())) return null;
  const days = Math.round((dayStart(localDayString(at)) - start) / DAY_MS);
  return days >= 0 ? days : null;
}

function percent(part, whole) {
  return whole > 0 ? Math.round((part / whole) * 100) : null;
}

function isOpen(app) {
  return !!app && !app.archived && !app.result && !CLOSED_STATUSES.includes(app.status);
}

// Alle Kennzahlen fürs Dashboard.
function computeDashboardStats(applications, now = new Date()) {
  const apps = (Array.isArray(applications) ? applications : []).filter(Boolean);
  const sent = apps.filter(isSent);

  const openCounts = new Map();
  for (const app of apps) {
    if (!isOpen(app)) continue;
    openCounts.set(app.status, (openCounts.get(app.status) || 0) + 1);
  }
  const openByStatus = STATUS_OPTIONS
    .filter(o => openCounts.get(o.value))
    .map(o => ({ status: o.value, label: o.label, count: openCounts.get(o.value) }));
  const planned = openCounts.get("planned") || 0;
  const open = openByStatus.reduce((sum, s) => sum + s.count, 0) - planned;

  const thisWeekPeriod = weekPeriod(now, 0);
  const lastWeekPeriod = weekPeriod(now, -1);
  const thisWeek = selectProofApplications(apps, thisWeekPeriod).length;
  const lastWeek = selectProofApplications(apps, lastWeekPeriod).length;

  const counts = {
    sent: sent.length,
    response: sent.filter(hasResponse).length,
    interview: sent.filter(hasInterview).length,
    offer: sent.filter(hasOffer).length,
    hired: sent.filter(isHired).length,
  };

  const responseDays = sent.map(daysToResponse).filter(d => d !== null);
  const avgDaysToResponse = responseDays.length
    ? Math.round((responseDays.reduce((a, b) => a + b, 0) / responseDays.length) * 10) / 10
    : null;

  return {
    total: apps.length,
    sent: counts.sent,
    open,
    planned,
    openByStatus,
    thisWeek,
    lastWeek,
    thisWeekPeriod,
    lastWeekPeriod,
    responseRate: percent(counts.response, counts.sent),
    interviewRate: percent(counts.interview, counts.sent),
    avgDaysToResponse,
    responseSamples: responseDays.length,
    funnel: FUNNEL_STAGES.map(stage => ({
      key: stage.key,
      label: stage.label,
      count: counts[stage.key],
      percent: percent(counts[stage.key], counts.sent),
    })),
  };
}

// Anzeigetexte für die Kennzahl-Karten.
function rateText(rate) {
  return rate === null ? "–" : `${rate} %`;
}

function avgDaysText(avg) {
  if (avg === null) return "–";
  const value = String(avg).replace(".", ",");
  return avg === 1 ? "1 Tag" : `${value} Tage`;
}

function weekTrendText(thisWeek, lastWeek) {
  if (thisWeek === lastWeek) return `wie letzte Woche (${lastWeek})`;
  const diff = thisWeek - lastWeek;
  return `${diff > 0 ? "+" : "−"}${Math.abs(diff)} zur letzten Woche (${lastWeek})`;
}

// Fertig aufbereitet für den Renderer.
function dashboardStatsView(stats) {
  return {
    ...stats,
    texts: {
      responseRate: rateText(stats.responseRate),
      interviewRate: rateText(stats.interviewRate),
      avgDaysToResponse: avgDaysText(stats.avgDaysToResponse),
      weekTrend: weekTrendText(stats.thisWeek, stats.lastWeek),
      openHint: stats.planned ? `dazu ${stats.planned} geplant` : "ohne geplante",
      rateBase: stats.sent === 1 ? "von 1 Bewerbung" : `von ${stats.sent} Bewerbungen`,
      avgBase: stats.responseSamples === 1 ? "aus 1 Antwort" : `aus ${stats.responseSamples} Antworten`,
    },
  };
}

module.exports = {
  CLOSED_STATUSES,
  RESPONSE_STATUSES,
  FUNNEL_STAGES,
  weekPeriod,
  hasResponse,
  hasInterview,
  hasOffer,
  isHired,
  daysToResponse,
  computeDashboardStats,
  rateText,
  avgDaysText,
  weekTrendText,
  dashboardStatsView,
};
