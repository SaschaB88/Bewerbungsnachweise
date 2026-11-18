"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { openDatabase, createApplication, updateApplication, listApplications } = require("../src/db");
const {
  weekPeriod,
  daysToResponse,
  computeDashboardStats,
  avgDaysText,
  weekTrendText,
  dashboardStatsView,
} = require("../src/dashboardStats");

// Mittwoch, 18.11.2026
const NOW = new Date(2026, 10, 18, 9, 30);

function at(day, hour = 10) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d, hour).toISOString();
}

function app(id, status, extra = {}) {
  return { id, company: `Firma ${id}`, status, archived: false, result: null, applied_at: null, status_history: [], ...extra };
}

test("Woche läuft von Montag bis Sonntag", () => {
  assert.deepStrictEqual(weekPeriod(NOW), { from: "2026-11-16", to: "2026-11-22" });
  assert.deepStrictEqual(weekPeriod(NOW, -1), { from: "2026-11-09", to: "2026-11-15" });
  // Sonntag gehört noch zur laufenden Woche
  assert.deepStrictEqual(weekPeriod(new Date(2026, 10, 22, 23)), { from: "2026-11-16", to: "2026-11-22" });
  // Jahreswechsel
  assert.deepStrictEqual(weekPeriod(new Date(2027, 0, 1)), { from: "2026-12-28", to: "2027-01-03" });
});

test("Tage bis Antwort zählen ab Bewerbungsdatum bis zum ersten echten Wechsel", () => {
  const a = app(1, "rejected", {
    applied_at: "2026-11-02",
    status_history: [
      { from: null, to: "applied", at: at("2026-11-02") },
      { from: "applied", to: "acknowledged", at: at("2026-11-05") },
      { from: "acknowledged", to: "rejected", at: at("2026-11-20") },
    ],
  });
  assert.strictEqual(daysToResponse(a), 3);

  // Direkt mit Antwort-Status angelegt: keine Antwortzeit bekannt
  const b = app(2, "interview", {
    applied_at: "2026-11-02",
    status_history: [{ from: null, to: "interview", at: at("2026-11-10") }],
  });
  assert.strictEqual(daysToResponse(b), null);

  // Ohne Bewerbungsdatum oder ohne Antwort: null
  assert.strictEqual(daysToResponse(app(3, "applied", { applied_at: "2026-11-02" })), null);
  assert.strictEqual(daysToResponse(app(4, "interview", {
    status_history: [{ from: "applied", to: "interview", at: at("2026-11-10") }],
  })), null);
});

test("Kennzahlen aus gemischten Bewerbungen", () => {
  const apps = [
    // geplant: zählt nur als offen/geplant
    app(1, "planned", { applied_at: "2026-11-17" }),
    // diese Woche beworben, wartet
    app(2, "applied", { applied_at: "2026-11-16" }),
    app(3, "acknowledged", {
      applied_at: "2026-11-18",
      status_history: [{ from: "applied", to: "acknowledged", at: at("2026-11-18", 15) }],
    }),
    // letzte Woche: Gespräch, danach Absage → zählt als Einladung, nicht offen
    app(4, "rejected", {
      applied_at: "2026-11-10",
      status_history: [
        { from: null, to: "applied", at: at("2026-11-10") },
        { from: "applied", to: "interview", at: at("2026-11-14") },
        { from: "interview", to: "rejected", at: at("2026-11-17") },
      ],
    }),
    // letzte Woche, archiviert und eingestellt
    app(5, "hired", {
      applied_at: "2026-11-09",
      archived: true,
      status_history: [
        { from: "applied", to: "interview", at: at("2026-11-11") },
        { from: "interview", to: "offer", at: at("2026-11-13") },
        { from: "offer", to: "hired", at: at("2026-11-15") },
      ],
    }),
    // älter, ohne Rückmeldung, Ergebnis gesetzt → nicht offen, keine Antwort
    app(6, "no_response", { applied_at: "2026-09-01", result: "no_response" }),
  ];

  const s = computeDashboardStats(apps, NOW);
  assert.strictEqual(s.total, 6);
  assert.strictEqual(s.sent, 5);
  assert.strictEqual(s.planned, 1);
  assert.strictEqual(s.open, 2);
  assert.deepStrictEqual(s.openByStatus.map(x => [x.status, x.count]), [
    ["planned", 1],
    ["applied", 1],
    ["acknowledged", 1],
  ]);
  assert.strictEqual(s.openByStatus[2].label, "Eingangsbestätigung");
  assert.strictEqual(s.thisWeek, 2);
  assert.strictEqual(s.lastWeek, 2);
  // Antwort: 3, 4, 5 von 5 → 60 %; Einladung: 4, 5 → 40 %
  assert.strictEqual(s.responseRate, 60);
  assert.strictEqual(s.interviewRate, 40);
  // Antwortzeiten: 0 (Nr. 3), 4 (Nr. 4), 2 (Nr. 5) → 2
  assert.strictEqual(s.avgDaysToResponse, 2);
  assert.strictEqual(s.responseSamples, 3);
  assert.deepStrictEqual(s.funnel.map(f => [f.key, f.count, f.percent]), [
    ["sent", 5, 100],
    ["response", 3, 60],
    ["interview", 2, 40],
    ["offer", 1, 20],
    ["hired", 1, 20],
  ]);
});

test("Ergebnis Zusage zählt als Antwort, Angebot und Einstellung", () => {
  const s = computeDashboardStats([app(1, "applied", { applied_at: "2026-11-02", result: "offer_accepted" })], NOW);
  assert.strictEqual(s.open, 0);
  assert.deepStrictEqual(s.funnel.map(f => f.count), [1, 1, 0, 1, 1]);
});

test("ohne Bewerbungen gibt es keine Quoten", () => {
  const s = computeDashboardStats([], NOW);
  assert.strictEqual(s.sent, 0);
  assert.strictEqual(s.responseRate, null);
  assert.strictEqual(s.interviewRate, null);
  assert.strictEqual(s.avgDaysToResponse, null);
  assert.ok(s.funnel.every(f => f.count === 0 && f.percent === null));
  const v = dashboardStatsView(s);
  assert.strictEqual(v.texts.responseRate, "–");
  assert.strictEqual(v.texts.avgDaysToResponse, "–");
  assert.strictEqual(v.texts.rateBase, "von 0 Bewerbungen");
  // auch mit null/undefined
  assert.strictEqual(computeDashboardStats(null, NOW).total, 0);
});

test("Anzeigetexte", () => {
  assert.strictEqual(avgDaysText(1), "1 Tag");
  assert.strictEqual(avgDaysText(2.5), "2,5 Tage");
  assert.strictEqual(weekTrendText(3, 3), "wie letzte Woche (3)");
  assert.strictEqual(weekTrendText(4, 1), "+3 zur letzten Woche (1)");
  assert.strictEqual(weekTrendText(0, 2), "−2 zur letzten Woche (2)");
  const v = dashboardStatsView(computeDashboardStats([app(1, "planned"), app(2, "applied", { applied_at: "2026-11-18" })], NOW));
  assert.strictEqual(v.texts.openHint, "dazu 1 geplant");
  assert.strictEqual(v.texts.rateBase, "von 1 Bewerbung");
  assert.strictEqual(v.texts.responseRate, "0 %");
});

test("Kennzahlen aus der Datenbank: Statuswechsel landen in Quote und Antwortzeit", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "apptracker-dash-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const db = openDatabase({ path: path.join(dir, "db.json") });
  const today = new Date();
  const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const { id } = createApplication(db, { company: "A", status: "applied", applied_at: day });
  createApplication(db, { company: "B", status: "applied", applied_at: day });
  createApplication(db, { company: "C" });
  updateApplication(db, id, { status: "interview" });

  const s = computeDashboardStats(listApplications(db), today);
  assert.strictEqual(s.sent, 2);
  assert.strictEqual(s.thisWeek, 2);
  assert.strictEqual(s.responseRate, 50);
  assert.strictEqual(s.interviewRate, 50);
  assert.strictEqual(s.avgDaysToResponse, 0);
  assert.strictEqual(s.planned, 1);
  assert.strictEqual(s.open, 2);
});

test("Zurückgezogen nach Eingestellt: zählt nicht mehr als eingestellt, Angebot bleibt", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "apptracker-dash-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const dbPath = path.join(dir, "db.json");
  const db = openDatabase({ path: dbPath });
  const { id } = createApplication(db, { company: "A", status: "applied", applied_at: "2026-11-10" });
  for (const status of ["interview", "offer", "hired"]) updateApplication(db, id, { status });

  const before = computeDashboardStats(listApplications(db), NOW);
  assert.deepStrictEqual(before.funnel.map(f => f.count), [1, 1, 1, 1, 1]);

  updateApplication(db, id, { status: "withdrawn" });
  const reopened = openDatabase({ path: dbPath });
  const [saved] = listApplications(reopened);
  assert.strictEqual(saved.status, "withdrawn");
  const after = computeDashboardStats([saved], NOW);
  assert.deepStrictEqual(after.funnel.map(f => [f.key, f.count]), [
    ["sent", 1],
    ["response", 1],
    ["interview", 1],
    ["offer", 1],
    ["hired", 0],
  ]);
  assert.strictEqual(after.open, 0);

  // Zurück auf Eingestellt zählt wieder
  updateApplication(reopened, id, { status: "hired" });
  assert.strictEqual(computeDashboardStats(listApplications(reopened), NOW).funnel[4].count, 1);
});

test("Ergebnis Zusage, aber Status Zurückgezogen oder Absage: nicht eingestellt", () => {
  for (const status of ["withdrawn", "rejected", "no_response"]) {
    const s = computeDashboardStats([app(1, status, { applied_at: "2026-11-02", result: "offer_accepted" })], NOW);
    assert.strictEqual(s.funnel[4].count, 0, status);
  }
});
