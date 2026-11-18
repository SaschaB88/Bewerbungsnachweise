"use strict";

const test = require("node:test");
const assert = require("node:assert");
const { describeApplicationDeleteImpact } = require("../src/deleteImpact");

test("describeApplicationDeleteImpact names contacts and activities with counts", () => {
  assert.strictEqual(
    describeApplicationDeleteImpact({ contacts: 2, activities: 3 }),
    "Dabei werden auch 2 Kontakte und 3 Aktivitäten dieser Bewerbung endgültig gelöscht."
  );
});

test("describeApplicationDeleteImpact uses singular forms", () => {
  assert.strictEqual(
    describeApplicationDeleteImpact({ contacts: 1, activities: 1 }),
    "Dabei werden auch 1 Kontakt und 1 Aktivität dieser Bewerbung endgültig gelöscht."
  );
});

test("describeApplicationDeleteImpact omits empty categories", () => {
  assert.strictEqual(
    describeApplicationDeleteImpact({ contacts: 0, activities: 4 }),
    "Dabei werden auch 4 Aktivitäten dieser Bewerbung endgültig gelöscht."
  );
  assert.strictEqual(
    describeApplicationDeleteImpact({ contacts: 1, activities: 0 }),
    "Dabei werden auch 1 Kontakt dieser Bewerbung endgültig gelöscht."
  );
});

test("describeApplicationDeleteImpact returns null when nothing else is deleted", () => {
  assert.strictEqual(describeApplicationDeleteImpact({ contacts: 0, activities: 0 }), null);
  assert.strictEqual(describeApplicationDeleteImpact(null), null);
});
