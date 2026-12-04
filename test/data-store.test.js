"use strict";

// Store für Listen und Kennzahlen im Renderer (Review: Datenfluss) und
// zentrale Fokus-Behandlung statt Workarounds pro Button.

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { rendererFiles, rendererSource } = require("./rendererSource");

const load = () => import("../src/dataStore.mjs");
const read = (rel) => fs.readFileSync(path.join(__dirname, "..", rel), "utf8");

function loaded(state, name, data, request = 1) {
  const { dataReducer } = state.__mod;
  let s = dataReducer(state, { type: "load/start", name, request });
  s = dataReducer(s, { type: "load/done", name, request, data });
  s.__mod = state.__mod;
  return s;
}

async function fresh() {
  const mod = await load();
  const s = mod.initialDataState();
  s.__mod = mod;
  return s;
}

test("Store: Liste lädt einmal, Antwort landet im Zustand", async () => {
  const { dataReducer, needsLoad } = await load();
  let s = await fresh();
  assert.strictEqual(needsLoad(s.resources.applications), true, "noch nie geladen");
  s = dataReducer(s, { type: "load/start", name: "applications", request: 1 });
  assert.strictEqual(needsLoad(s.resources.applications), false, "läuft schon");
  s = dataReducer(s, { type: "load/done", name: "applications", request: 1, data: [{ id: 1 }] });
  assert.deepStrictEqual(s.resources.applications.data, [{ id: 1 }]);
  assert.strictEqual(s.resources.applications.loaded, true);
  assert.strictEqual(needsLoad(s.resources.applications), false);
});

test("Store: eine Änderung markiert nur betroffene, schon geladene Listen als veraltet", async () => {
  const { dataReducer, needsLoad } = await load();
  let s = await fresh();
  s = loaded(s, "contacts", []);
  s = loaded(s, "activities", []);
  s = loaded(s, "stats", {});
  s = dataReducer(s, { type: "changed", kind: "contact" });
  assert.strictEqual(needsLoad(s.resources.contacts), true, "Kontakte neu laden");
  assert.strictEqual(needsLoad(s.resources.activities), false, "Aktivitäten bleiben");
  assert.strictEqual(needsLoad(s.resources.stats), false, "Kennzahlen bleiben");
  // Nie angezeigte Listen werden nicht angefasst, sie laden beim ersten Anzeigen.
  assert.strictEqual(s.resources.companies.stale, false);
  assert.strictEqual(s.detailVersion, 1, "offene Detailseite lädt neu");
});

test("Store: Bewerbungsänderung erreicht Dashboard und Listen", async () => {
  const { AFFECTS } = await load();
  for (const name of ["applications", "tags", "companies", "stats", "goal", "reminders", "detail"]) {
    assert.ok(AFFECTS.application.includes(name), name);
  }
  assert.deepStrictEqual(AFFECTS.settings, ["goal"]);
  assert.deepStrictEqual(AFFECTS.document, ["detail"]);
  // Wiederherstellen einer Sicherung lädt alles neu.
  assert.deepStrictEqual(AFFECTS.restore, [...(await load()).RESOURCES, "detail"]);
});

test("Store: Änderung während des Ladens führt zu einem weiteren Ladevorgang", async () => {
  const { dataReducer, needsLoad } = await load();
  let s = await fresh();
  s = dataReducer(s, { type: "load/start", name: "applications", request: 1 });
  s = dataReducer(s, { type: "changed", kind: "application" });
  s = dataReducer(s, { type: "load/done", name: "applications", request: 1, data: [] });
  assert.strictEqual(needsLoad(s.resources.applications), true);
});

test("Store: veraltete Antwort überschreibt keine neuere", async () => {
  const { dataReducer } = await load();
  let s = await fresh();
  s = dataReducer(s, { type: "load/start", name: "tags", request: 1 });
  s = dataReducer(s, { type: "load/start", name: "tags", request: 2 });
  s = dataReducer(s, { type: "load/done", name: "tags", request: 2, data: ["neu"] });
  s = dataReducer(s, { type: "load/done", name: "tags", request: 1, data: ["alt"] });
  assert.deepStrictEqual(s.resources.tags.data, ["neu"]);
});

test("Store: Fehler beim ersten Laden wird gemeldet, ohne Endlosschleife", async () => {
  const { dataReducer, needsLoad } = await load();
  let s = await fresh();
  s = dataReducer(s, { type: "load/start", name: "companies", request: 1 });
  s = dataReducer(s, { type: "load/error", name: "companies", request: 1, error: "kaputt" });
  assert.strictEqual(s.resources.companies.error, "kaputt");
  assert.strictEqual(needsLoad(s.resources.companies), false);
});

test("Store: gelöschter Eintrag verschwindet sofort aus der Liste", async () => {
  const { dataReducer } = await load();
  let s = await fresh();
  s = loaded(s, "contacts", [{ id: 1 }, { id: 2 }]);
  s = dataReducer(s, { type: "remove", name: "contacts", id: 1 });
  assert.deepStrictEqual(s.resources.contacts.data, [{ id: 2 }]);
});

test("Store: unbekannte Änderung fällt auf", async () => {
  const { dataReducer } = await load();
  const s = await fresh();
  assert.throws(() => dataReducer(s, { type: "changed", kind: "tippfehler" }), /Unbekannte Änderung/);
});

test("Renderer: kein globales statsChanged-Event mehr, Seiten lesen aus dem Store", () => {
  // DataStore.jsx erwähnt das alte Event nur im Kommentar.
  const app = rendererSource({ exclude: ["renderer/DataStore.jsx"] });
  assert.ok(!app.includes("statsChanged"), "statsChanged gefunden");
  assert.match(app, /<DataProvider>/);
  for (const name of ["applications", "contacts", "companies", "activities", "stats", "goal", "reminders"]) {
    assert.ok(app.includes(`useResource('${name}')`), name);
  }
  // Nur der Store ruft die Listen-APIs auf.
  for (const api of ["listApplications", "listContacts", "listCompanies", "listActivities", "getDashboardStats", "getMonthlyGoal", "getReminders"]) {
    assert.ok(!app.includes(`api?.${api}`) && !app.includes(`api.${api}`), api);
  }
});

test("Fokus: keine Workarounds pro Button, keine nativen Dialoge im Renderer", () => {
  const app = rendererSource();
  const main = read("electron/main.js");
  const preload = read("preload/index.js");
  for (const [name, src] of [["Renderer", app], ["main.js", main], ["preload", preload]]) {
    assert.ok(!/hardFocusReset|focusWindow|focus-window/.test(src), `${name}: alter Fokus-Workaround`);
  }
  // window.confirm/alert/prompt lösen unter Windows den Fokusverlust aus.
  for (const rel of rendererFiles()) {
    assert.ok(!/\b(window\.)?(confirm|alert|prompt)\(/.test(read(rel)), `${rel}: nativer Dialog`);
  }
  assert.ok(!/activeElement\.blur\(\)/.test(app), "blur-Workaround");
  // Startfokus per autoFocus statt setTimeout + ref.
  assert.ok(!/setTimeout\(\(\) => \{ try \{ \w+Ref\.current\?\.focus\(\)/.test(app));
  // Zentral im Main-Prozess.
  assert.match(main, /win\.on\("focus", \(\) => \{\s*if \(!win\.webContents\.isDevToolsFocused\(\)\) win\.webContents\.focus\(\);/);
});

test("Store: Tageswechsel/Fokus markiert Erinnerungen, Monatsziel und Kennzahlen als veraltet", async () => {
  const { dataReducer, needsLoad } = await load();
  let s = await fresh();
  s = loaded(s, "reminders", []);
  s = loaded(s, "goal", { target: 5 });
  s = loaded(s, "stats", {});
  s = loaded(s, "contacts", []);
  s = dataReducer(s, { type: "changed", kind: "time" });
  for (const n of ["reminders", "goal", "stats"]) assert.strictEqual(needsLoad(s.resources[n]), true, n);
  assert.strictEqual(needsLoad(s.resources.contacts), false, "Kontakte hängen nicht am Datum");
});

test("dayKey: lokaler Kalendertag, wechselt um Mitternacht", async () => {
  const { dayKey } = await load();
  assert.strictEqual(dayKey(new Date(2026, 11, 4, 23, 59)), "2026-12-04");
  assert.strictEqual(dayKey(new Date(2026, 11, 5, 0, 1)), "2026-12-05");
});

test("DataProvider: reagiert auf Fokus und Tageswechsel", () => {
  const src = read("renderer/DataStore.jsx");
  assert.match(src, /addEventListener\('focus'/);
  assert.match(src, /kind: 'time'/);
});
