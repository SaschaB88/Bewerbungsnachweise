"use strict";

// Review P4: Datumsanzeige explizit de-DE und relativ, ID-Spalte ausblenden.

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const load = () => import("../src/dateFormat.mjs");
// Mittwoch, 18.11.2026, 15:00 Ortszeit
const NOW = new Date(2026, 10, 18, 15, 0, 0);

test("formatDay: de-DE, Kalendertage ohne Zeitzonenversatz", async () => {
  const { formatDay } = await load();
  assert.strictEqual(formatDay("2026-11-03"), "03.11.2026");
  assert.strictEqual(formatDay("2026-01-01"), "01.01.2026");
  assert.strictEqual(formatDay("2026-02-30"), "");
  assert.strictEqual(formatDay(""), "");
  assert.strictEqual(formatDay(null), "");
  assert.strictEqual(formatDay("kein Datum"), "");
});

test("formatDateTime: Datum mit Uhrzeit, Kalendertag ohne", async () => {
  const { formatDateTime } = await load();
  assert.strictEqual(formatDateTime(new Date(2026, 10, 3, 9, 5).toISOString()), "03.11.2026, 09:05");
  assert.strictEqual(formatDateTime("2026-11-03"), "03.11.2026");
  assert.strictEqual(formatDateTime(undefined), "");
});

test("formatRelative: Tage", async () => {
  const { formatRelative } = await load();
  assert.strictEqual(formatRelative("2026-11-18", NOW), "heute");
  assert.strictEqual(formatRelative("2026-11-17", NOW), "gestern");
  assert.strictEqual(formatRelative("2026-11-16", NOW), "vorgestern");
  assert.strictEqual(formatRelative("2026-11-15", NOW), "vor 3 Tagen");
  assert.strictEqual(formatRelative("2026-11-19", NOW), "morgen");
  assert.strictEqual(formatRelative("2026-11-22", NOW), "in 4 Tagen");
});

test("formatRelative: Zeitstempel zählen nach Kalendertag, nicht nach 24 Stunden", async () => {
  const { formatRelative } = await load();
  // gestern 23:30 ist "gestern", auch wenn keine 24 Stunden vergangen sind
  assert.strictEqual(formatRelative(new Date(2026, 10, 17, 23, 30).toISOString(), NOW), "gestern");
  assert.strictEqual(formatRelative(new Date(2026, 10, 18, 0, 1).toISOString(), NOW), "heute");
});

test("formatRelative: Wochen, Monate, Jahre", async () => {
  const { formatRelative } = await load();
  assert.strictEqual(formatRelative("2026-11-11", NOW), "letzte Woche");
  assert.strictEqual(formatRelative("2026-11-01", NOW), "vor 2 Wochen");
  assert.strictEqual(formatRelative("2026-12-09", NOW), "in 3 Wochen");
  assert.strictEqual(formatRelative("2026-09-01", NOW), "vor 2 Monaten");
  assert.strictEqual(formatRelative("2025-10-01", NOW), "letztes Jahr");
  assert.strictEqual(formatRelative("2023-11-01", NOW), "vor 3 Jahren");
  assert.strictEqual(formatRelative("", NOW), "");
});

test("machineDate liefert Werte für das datetime-Attribut", async () => {
  const { machineDate } = await load();
  assert.strictEqual(machineDate("2026-11-03"), "2026-11-03");
  assert.strictEqual(machineDate("2026-11-03T10:00:00.000Z"), "2026-11-03T10:00:00.000Z");
  assert.strictEqual(machineDate("Unsinn"), "");
});

test("Renderer: keine systemabhängigen toLocaleString()-Aufrufe, keine ID-Spalte", () => {
  const app = fs.readFileSync(path.join(__dirname, "..", "renderer", "App.jsx"), "utf8");
  assert.ok(!/toLocale(Date|Time)?String\(\)/.test(app), "toLocaleString() ohne Locale gefunden");
  assert.ok(!app.includes("<th>ID</th>"), "ID-Spalte ist noch sichtbar");
  assert.ok(!/function formatDay\(/.test(app), "formatDay doppelt im Renderer");
});
