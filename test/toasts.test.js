"use strict";

// Review P4: leere Zustände mit Call-to-Action, Toasts statt Textzeile.

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { rendererSource } = require("./rendererSource");

const load = () => import("../src/toasts.mjs");
const app = () => rendererSource();

test("createToast: Art und Anzeigedauer", async () => {
  const { createToast, TOAST_DURATION_MS } = await load();
  const ok = createToast("Gespeichert");
  assert.strictEqual(ok.kind, "success");
  assert.strictEqual(ok.duration, TOAST_DURATION_MS.success);
  const err = createToast("Fehler", "error");
  assert.ok(err.duration > ok.duration, "Fehler bleiben länger stehen");
  assert.strictEqual(createToast("x", "quatsch").kind, "info");
  assert.notStrictEqual(createToast("a").id, createToast("a").id);
});

test("toastReducer: hinzufügen, entfernen, höchstens drei", async () => {
  const { createToast, toastReducer, MAX_TOASTS } = await load();
  let state = [];
  const toasts = ["eins", "zwei", "drei", "vier"].map(m => createToast(m));
  for (const toast of toasts) state = toastReducer(state, { type: "add", toast });
  assert.strictEqual(state.length, MAX_TOASTS);
  assert.deepStrictEqual(state.map(t => t.message), ["zwei", "drei", "vier"]);
  state = toastReducer(state, { type: "remove", id: toasts[2].id });
  assert.deepStrictEqual(state.map(t => t.message), ["zwei", "vier"]);
});

test("toastReducer: gleiche Meldung ersetzt die alte, leere wird ignoriert", async () => {
  const { createToast, toastReducer } = await load();
  let state = toastReducer([], { type: "add", toast: createToast("Gespeichert") });
  const second = createToast("Gespeichert");
  state = toastReducer(state, { type: "add", toast: second });
  assert.deepStrictEqual(state.map(t => t.id), [second.id]);
  assert.strictEqual(toastReducer(state, { type: "add", toast: createToast("") }), state);
  assert.strictEqual(toastReducer(state, { type: "unbekannt" }), state);
});

test("Renderer: keine Textzeile mehr für Meldungen, Toast-Region ist live", () => {
  // Nachweis und Datensicherung zeigen Ergebnisse (Dateipfade) bewusst als Zeile.
  const src = rendererSource({ exclude: ["renderer/pages/ProofPage.jsx", "renderer/pages/DataPage.jsx"] });
  assert.ok(!/className="notice"/.test(src), "notice-Zeile gefunden");
  assert.ok(!/setNotice\(/.test(src), "setNotice gefunden");
  assert.match(src, /className="toast-region" role="status" aria-live="polite"/);
});

test("Renderer: leere Listen bieten eine Aktion an", () => {
  const src = app();
  for (const cta of [
    "Erste Bewerbung eintragen",
    "Ersten Kontakt hinzufügen",
    "Firma hinzufügen",
    "Erste Aktivität erfassen",
    "Filter zurücksetzen",
  ]) {
    assert.ok(src.includes(`>${cta}</button>`), `Button "${cta}" fehlt`);
  }
  for (const old of ["Keine Bewerbungen vorhanden.", "Keine Kontakte gespeichert.", "Keine Aktivitäten gespeichert."]) {
    assert.ok(!src.includes(old), `alter Leertext "${old}"`);
  }
});
