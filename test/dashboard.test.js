"use strict";

// Ersatzseite ohne gebaute Oberfläche (Review P4): echte Zählungen statt
// Fantasiewerten, deutsche Texte.

const test = require("node:test");
const assert = require("node:assert");
const { dashboardData, renderDashboard } = require("../src/dashboard");
const { openDatabase, createApplication, getStats } = require("../src/db");

test("dashboardData übernimmt die echten Zählungen aus getStats", () => {
  const db = openDatabase({ memory: true });
  createApplication(db, { company: "Acme" });
  createApplication(db, { company: "Beta" });
  const data = dashboardData(getStats(db), { now: new Date("2026-11-18T10:00:00Z") });
  assert.strictEqual(data.title, "Bewerbungs-Cockpit");
  assert.deepStrictEqual(data.stats, { applications: 2, contacts: 0, activities: 0 });
  assert.strictEqual(data.hasDatabase, true);
  assert.strictEqual(data.generatedAt, "2026-11-18T10:00:00.000Z");
});

test("dashboardData ohne Datenbank erfindet keine Zahlen", () => {
  const data = dashboardData(null);
  assert.strictEqual(data.hasDatabase, false);
  assert.deepStrictEqual(data.stats, { applications: null, contacts: null, activities: null });
});

test("renderDashboard: deutsches Dokument ohne Fantasiewerte", () => {
  const html = renderDashboard(dashboardData({ applications: 3, contacts: 1, activities: 7 }));
  assert.ok(html.startsWith("<!doctype html>"));
  assert.ok(html.includes('<html lang="de">'));
  assert.ok(html.includes("<title>Bewerbungs-Cockpit</title>"));
  assert.ok(html.includes("npm run build:renderer"));
  assert.ok(html.includes(">Bewerbungen<") && html.includes(">3<"));
  assert.ok(html.includes(">Aktivitäten<") && html.includes(">7<"));
  for (const fake of ["Active Users", "Sessions", "Uptime", "MVP Dashboard"]) {
    assert.ok(!html.includes(fake), `enthält noch "${fake}"`);
  }
});

test("renderDashboard ohne Datenbank nennt das Problem statt Zahlen", () => {
  const html = renderDashboard(dashboardData(null));
  assert.ok(html.includes("Datenbank konnte nicht geöffnet werden"));
  assert.ok(!html.includes('class="kpi"'));
});
