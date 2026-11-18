"use strict";

const test = require("node:test");
const assert = require("node:assert");
const { describeApplicationDeleteImpact } = require("../src/deleteImpact");

test("describeApplicationDeleteImpact names deleted activities and kept contacts", () => {
  assert.strictEqual(
    describeApplicationDeleteImpact({ contacts: 2, activities: 3 }),
    "Dabei werden auch 3 Aktivitäten dieser Bewerbung endgültig gelöscht. " +
      "Die 2 verknüpften Kontakte bleiben erhalten, nur die Verknüpfungen werden entfernt."
  );
});

test("describeApplicationDeleteImpact uses singular forms", () => {
  assert.strictEqual(
    describeApplicationDeleteImpact({ contacts: 1, activities: 1 }),
    "Dabei werden auch 1 Aktivität dieser Bewerbung endgültig gelöscht. " +
      "Der verknüpfte Kontakt bleibt erhalten, nur die Verknüpfung wird entfernt."
  );
});

test("describeApplicationDeleteImpact omits empty categories", () => {
  assert.strictEqual(
    describeApplicationDeleteImpact({ contacts: 0, activities: 4 }),
    "Dabei werden auch 4 Aktivitäten dieser Bewerbung endgültig gelöscht."
  );
  assert.strictEqual(
    describeApplicationDeleteImpact({ contacts: 1, activities: 0 }),
    "Der verknüpfte Kontakt bleibt erhalten, nur die Verknüpfung wird entfernt."
  );
});

test("describeApplicationDeleteImpact returns null when nothing else is affected", () => {
  assert.strictEqual(describeApplicationDeleteImpact({ contacts: 0, activities: 0 }), null);
  assert.strictEqual(describeApplicationDeleteImpact(null), null);
});
