"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  openDatabase,
  createApplication,
  updateApplication,
  listApplications,
  getApplicationFull,
  getStatusOptions,
  allowedStatuses,
  SCHEMA_VERSION,
} = require("../src/db");
const {
  STATUS_KEYS,
  NO_RESPONSE_AFTER_DAYS,
  toStatusKey,
  statusLabel,
  normalizeStatusHistory,
  suggestsNoResponse,
  annotateNoResponseSuggestions,
} = require("../src/statusWorkflow");
const { renderApplicationDetail } = require("../src/detailView");

const DAY_MS = 24 * 60 * 60 * 1000;

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "apptracker-status-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("Statusliste: stabile Schlüssel mit deutschen Bezeichnungen, neue Status vorhanden", () => {
  assert.deepStrictEqual(allowedStatuses, STATUS_KEYS);
  for (const key of STATUS_KEYS) assert.match(key, /^[a-z_]+$/, `Schlüssel ${key} taugt als CSS-Klasse`);
  const labels = Object.fromEntries(getStatusOptions().map(o => [o.value, o.label]));
  assert.strictEqual(labels.acknowledged, "Eingangsbestätigung");
  assert.strictEqual(labels.rejected, "Absage erhalten");
  assert.strictEqual(labels.withdrawn, "Zurückgezogen");
  assert.strictEqual(labels.no_response, "Keine Rückmeldung");
  // Kopien, keine gemeinsamen Objekte
  getStatusOptions()[0].label = "x";
  assert.strictEqual(statusLabel("planned"), "Geplant");
});

test("toStatusKey: Schlüssel, alte und aktuelle Bezeichnungen, unbekannte Werte", () => {
  assert.strictEqual(toStatusKey("interview"), "interview");
  assert.strictEqual(toStatusKey(" Beworben "), "applied");
  assert.strictEqual(toStatusKey("Abgelehnt"), "rejected");
  assert.strictEqual(toStatusKey("Zurückgestellt"), "on_hold");
  assert.strictEqual(toStatusKey("Keine Rückmeldung"), "no_response");
  assert.strictEqual(toStatusKey("Foo"), undefined);
  assert.strictEqual(toStatusKey(""), undefined);
  assert.strictEqual(toStatusKey(3), undefined);
  assert.strictEqual(statusLabel("unknown_key"), "unknown_key");
});

test("Neue Bewerbung speichert den Schlüssel und einen ersten Historieneintrag", () => {
  const db = openDatabase({ memory: true });
  const before = Date.now();
  const { id } = createApplication(db, { company: "Acme", status: "Beworben" });
  const plain = createApplication(db, { company: "Ohne Status" });
  const [row] = listApplications(db).filter(a => a.id === id);
  assert.strictEqual(row.status, "applied");
  assert.strictEqual(row.status_history.length, 1);
  assert.strictEqual(row.status_history[0].from, null);
  assert.strictEqual(row.status_history[0].to, "applied");
  assert.ok(new Date(row.status_history[0].at).valueOf() >= before - 1000);
  assert.strictEqual(listApplications(db).find(a => a.id === plain.id).status, "planned");
  assert.throws(() => createApplication(db, { company: "X", status: "Nope" }), /Invalid status/);
});

test("Statuswechsel schreibt von, nach und Datum in die Historie", () => {
  const db = openDatabase({ memory: true });
  const { id } = createApplication(db, { company: "Acme", status: "applied" });
  assert.strictEqual(updateApplication(db, id, { status: "acknowledged" }).changes, 1);
  assert.strictEqual(updateApplication(db, id, { status: "interview" }).changes, 1);
  // gleicher Status: keine Änderung, kein Eintrag
  assert.strictEqual(updateApplication(db, id, { status: "interview" }).changes, 0);
  // andere Felder ändern die Historie nicht
  updateApplication(db, id, { notes: "Telefonat" });
  assert.throws(() => updateApplication(db, id, { status: "Foo" }), /Invalid status/);

  const history = getApplicationFull(db, id).application.status_history;
  assert.deepStrictEqual(history.map(h => [h.from, h.to]), [
    [null, "applied"],
    ["applied", "acknowledged"],
    ["acknowledged", "interview"],
  ]);
  for (const entry of history) assert.ok(!Number.isNaN(new Date(entry.at).valueOf()));
});

test("Gelieferte Historie ist eine Kopie und verändert den Zustand nicht", () => {
  const db = openDatabase({ memory: true });
  const { id } = createApplication(db, { company: "Acme", status: "applied" });
  listApplications(db)[0].status_history.push({ from: "x", to: "y", at: "z" });
  getApplicationFull(db, id).application.status_history[0].to = "hired";
  assert.deepStrictEqual(db.state.applications[0].status_history.map(h => h.to), ["applied"]);
});

test("Historie übersteht einen Neustart", t => {
  const file = path.join(makeTempDir(t), "apptracker.json");
  const db = openDatabase({ path: file });
  const { id } = createApplication(db, { company: "Acme", status: "applied" });
  updateApplication(db, id, { status: "rejected" });
  const reopened = openDatabase({ path: file });
  assert.strictEqual(reopened.recovery, null);
  assert.deepStrictEqual(listApplications(reopened)[0].status_history.map(h => h.to), ["applied", "rejected"]);
});

test("Migration auf Schema 5: deutsche Statuswerte werden zu Schlüsseln, Historie bleibt leer", t => {
  assert.ok(SCHEMA_VERSION >= 5);
  const file = path.join(makeTempDir(t), "apptracker.json");
  const legacy = ["Geplant", "Beworben", "Vorstellungsgespräch", "Angebot", "Eingestellt", "Abgelehnt", "Zurückgestellt", "Unsinn"];
  fs.writeFileSync(file, JSON.stringify({
    meta: { schemaVersion: 4, nextApplicationId: 9, nextContactId: 1, nextActivityId: 1, nextTagId: 1 },
    settings: { monthly_goal: 5 },
    applications: legacy.map((status, i) => ({
      id: i + 1, company: `Firma ${i + 1}`, status, applied_at: "2026-11-02", created_at: "2026-11-02T10:00:00.000Z",
    })),
    contacts: [], activities: [], tags: [], applicationTags: [],
  }));
  const db = openDatabase({ path: file });
  assert.strictEqual(db.recovery, null);
  assert.strictEqual(db.state.meta.schemaVersion, SCHEMA_VERSION);
  const byId = Object.fromEntries(listApplications(db).map(a => [a.id, a]));
  assert.deepStrictEqual(
    legacy.map((_, i) => byId[i + 1].status),
    ["planned", "applied", "interview", "offer", "hired", "rejected", "on_hold", "planned"]
  );
  for (const app of Object.values(byId)) assert.deepStrictEqual(app.status_history, []);

  // Beim nächsten Speichern landet die aktuelle Version mit Schlüsseln in der Datei.
  updateApplication(db, 2, { status: "no_response" });
  const saved = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.strictEqual(saved.meta.schemaVersion, SCHEMA_VERSION);
  assert.strictEqual(saved.applications.find(a => a.id === 6).status, "rejected");
  assert.deepStrictEqual(saved.applications.find(a => a.id === 2).status_history.map(h => [h.from, h.to]), [["applied", "no_response"]]);
});

test("Migration aus Schema 1 erkennt geplante Bewerbungen weiterhin", t => {
  const file = path.join(makeTempDir(t), "apptracker.json");
  fs.writeFileSync(file, JSON.stringify({
    meta: { nextApplicationId: 3 },
    applications: [
      { id: 1, company: "Geplant GmbH", status: "Geplant", created_at: "2026-11-01T10:00:00.000Z" },
      { id: 2, company: "Beworben AG", status: "Beworben", created_at: "2026-11-01T10:00:00.000Z" },
    ],
  }));
  const db = openDatabase({ path: file });
  const byId = Object.fromEntries(listApplications(db).map(a => [a.id, a]));
  assert.strictEqual(byId[1].applied_at, null);
  assert.ok(byId[2].applied_at);
});

test("normalizeStatusHistory verwirft ungültige Einträge und sortiert", () => {
  const out = normalizeStatusHistory([
    { from: "applied", to: "interview", at: "2026-11-10T09:00:00.000Z" },
    { from: null, to: "Beworben", at: "2026-11-01T09:00:00.000Z" },
    { from: "applied", to: "Quatsch", at: "2026-11-05T09:00:00.000Z" },
    { from: "applied", to: "offer", at: "kein Datum" },
    null,
    "x",
  ]);
  assert.deepStrictEqual(out, [
    { from: null, to: "applied", at: "2026-11-01T09:00:00.000Z" },
    { from: "applied", to: "interview", at: "2026-11-10T09:00:00.000Z" },
  ]);
  assert.deepStrictEqual(normalizeStatusHistory(undefined), []);
});

test("Keine Rückmeldung: Vorschlag erst nach der Wartezeit", () => {
  const now = new Date("2026-11-18T12:00:00.000Z");
  const at = days => new Date(now.valueOf() - days * DAY_MS).toISOString();
  const app = (overrides = {}) => ({
    id: 1, status: "applied", archived: false, applied_at: null, created_at: at(100),
    status_history: [{ from: null, to: "applied", at: at(NO_RESPONSE_AFTER_DAYS) }],
    ...overrides,
  });

  assert.strictEqual(suggestsNoResponse(app(), [], now), true);
  assert.strictEqual(suggestsNoResponse(app({ status_history: [{ from: null, to: "applied", at: at(NO_RESPONSE_AFTER_DAYS - 1) }] }), [], now), false);
  // Eingangsbestätigung wartet ebenfalls auf eine Antwort
  assert.strictEqual(suggestsNoResponse(app({ status: "acknowledged", status_history: [{ from: "applied", to: "acknowledged", at: at(50) }] }), [], now), true);
  // andere Status, archivierte Bewerbungen: kein Vorschlag
  assert.strictEqual(suggestsNoResponse(app({ status: "interview", status_history: [] }), [], now), false);
  assert.strictEqual(suggestsNoResponse(app({ archived: true }), [], now), false);
  // eine Aktivität setzt die Wartezeit zurück, ein Termin in der Zukunft nicht
  assert.strictEqual(suggestsNoResponse(app(), [{ application_id: 1, date: at(3) }], now), false);
  assert.strictEqual(suggestsNoResponse(app(), [{ application_id: 1, date: at(-3) }], now), true);
  assert.strictEqual(suggestsNoResponse(app(), [{ application_id: 1, date: null }], now), true);
});

test("Keine Rückmeldung: ohne Historie zählt Bewerbungsdatum, dann Erfassungsdatum", () => {
  const now = new Date(2026, 10, 18, 12, 0);
  const base = { id: 1, status: "applied", archived: false, status_history: [] };
  assert.strictEqual(suggestsNoResponse({ ...base, applied_at: "2026-10-01", created_at: now.toISOString() }, [], now), true);
  assert.strictEqual(suggestsNoResponse({ ...base, applied_at: "2026-11-01", created_at: "2026-01-01T00:00:00.000Z" }, [], now), false);
  assert.strictEqual(suggestsNoResponse({ ...base, applied_at: null, created_at: "2026-09-01T00:00:00.000Z" }, [], now), true);
  // Historie passt nicht zum aktuellen Status (z. B. Altdaten): Bewerbungsdatum gilt
  const stale = { ...base, applied_at: "2026-11-10", status_history: [{ from: null, to: "planned", at: "2026-01-01T00:00:00.000Z" }] };
  assert.strictEqual(suggestsNoResponse(stale, [], now), false);
});

test("annotateNoResponseSuggestions ordnet Aktivitäten der richtigen Bewerbung zu", () => {
  const now = new Date("2026-11-18T12:00:00.000Z");
  const old = new Date(now.valueOf() - 60 * DAY_MS).toISOString();
  const recent = new Date(now.valueOf() - 2 * DAY_MS).toISOString();
  const apps = [
    { id: 1, status: "applied", status_history: [{ from: null, to: "applied", at: old }] },
    { id: 2, status: "applied", status_history: [{ from: null, to: "applied", at: old }] },
  ];
  const out = annotateNoResponseSuggestions(apps, [{ application_id: 2, date: recent }], now);
  assert.deepStrictEqual(out.map(a => a.no_response_suggested), [true, false]);
  assert.strictEqual(apps[0].no_response_suggested, undefined, "Eingabe bleibt unverändert");
});

test("Detailfenster zeigt Statusbezeichnung und Statusverlauf (escaped)", () => {
  const html = renderApplicationDetail(1, {
    application: {
      id: 1, company: "Acme", status: "no_response",
      status_history: [
        { from: null, to: "applied", at: "2026-11-01T09:00:00.000Z" },
        { from: "applied", to: "no_response", at: "2026-11-15T09:00:00.000Z" },
        { from: "<b>", to: "<img src=x>", at: "2026-11-16T09:00:00.000Z" },
      ],
    },
    contacts: [], activities: [], tags: [],
  });
  assert.match(html, /Statusverlauf/);
  assert.match(html, /<span class="badge">Keine Rückmeldung<\/span>/);
  assert.match(html, /<td>Beworben<\/td><td>Keine Rückmeldung<\/td>/);
  assert.ok(!html.includes("<img src=x>"));
  assert.ok(html.includes("&lt;img src=x&gt;"));
  // neueste Änderung zuerst
  assert.ok(html.indexOf("&lt;img") < html.indexOf("<td>Beworben</td><td>Keine"));

  const empty = renderApplicationDetail(2, { application: { id: 2, company: "B", status: "planned" }, contacts: [], activities: [], tags: [] });
  assert.match(empty, /Noch keine Statusänderungen erfasst/);
});
