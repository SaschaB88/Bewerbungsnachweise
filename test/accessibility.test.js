"use strict";

// Review P4 "Barrierefreiheit": Labels mit htmlFor/id, Tabellenzeilen per
// Tastatur erreichbar, Dialoge mit Fokusfalle.

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { rendererFiles, rendererSource } = require("./rendererSource");

const read = (rel) => fs.readFileSync(path.join(__dirname, "..", rel), "utf8");
const RENDERER = rendererFiles();

test("jedes <label> ist über htmlFor mit seinem Feld verbunden", () => {
  for (const rel of RENDERER) {
    const labels = read(rel).match(/<label\b[^>]*>/g) || [];
    for (const label of labels) {
      assert.ok(/htmlFor=/.test(label), `${rel}: ${label}`);
    }
  }
});

test("statische htmlFor-Werte zeigen auf ein vorhandenes id", () => {
  for (const rel of RENDERER) {
    const src = read(rel);
    const ids = new Set([...src.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
    for (const [, target] of src.matchAll(/htmlFor="([^"]+)"/g)) {
      assert.ok(ids.has(target), `${rel}: htmlFor="${target}" ohne passendes id`);
    }
  }
});

test("feste ids kommen nur einmal vor", () => {
  const src = rendererSource();
  const counts = {};
  for (const [, id] of src.matchAll(/\bid="([^"]+)"/g)) counts[id] = (counts[id] || 0) + 1;
  const twice = Object.entries(counts).filter(([, n]) => n > 1).map(([id]) => id);
  assert.deepStrictEqual(twice, []);
  // ActivityForm kann im Detailpanel und auf der Seite gleichzeitig existieren
  assert.ok(!/id="activity-(application|type|date|notes)"/.test(src));
});

test("Tabellenzeilen: Details auch per Tastatur über einen Button", () => {
  const src = rendererSource();
  const rowLinks = src.match(/className="link link-button row-link" onClick=\{\(\) => openDetail\(/g) || [];
  assert.strictEqual(rowLinks.length, 2, "Bewerbungs- und Aktivitätentabelle");
});

test("alle Dialoge laufen über Modal mit Fokusfalle, Drawer hält den Fokus", () => {
  const src = rendererSource();
  assert.strictEqual((src.match(/className="modal-backdrop"/g) || []).length, 1, "nur Modal selbst rendert den Hintergrund");
  assert.strictEqual((src.match(/<Modal label="[^"]+" role="alertdialog"/g) || []).length, 4);
  assert.match(src, /onKeyDown=\{e => trapTabKey\(e, drawerRef\.current\)\}/);
  assert.match(src, /aria-modal="true"/);
});

test("Navigation meldet die aktuelle Seite", () => {
  const src = rendererSource();
  assert.match(src, /<nav className="nav" aria-label="Hauptnavigation">/);
  assert.strictEqual((src.match(/aria-current=\{page==='\w+' \? 'page' : undefined\}/g) || []).length, 7);
});
