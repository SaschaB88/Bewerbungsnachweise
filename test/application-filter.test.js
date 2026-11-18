"use strict";

const test = require("node:test");
const assert = require("node:assert");

// ES-Modul (wird auch von Vite im Renderer geladen).
const load = () => import("../src/applicationFilter.mjs");

const STATUS_ORDER = ["planned", "applied", "acknowledged", "interview", "offer", "hired", "rejected", "withdrawn", "no_response", "on_hold"];

function app(id, fields = {}) {
  return {
    id,
    company: `Firma ${id}`,
    role: null,
    status: "applied",
    notes: null,
    source: null,
    tags: [],
    archived: false,
    applied_at: null,
    created_at: `2026-11-${String(id).padStart(2, "0")}T10:00:00.000Z`,
    ...fields,
  };
}

const ids = rows => rows.map(r => r.id);

test("default filters hide archived applications only", async () => {
  const { filterApplications } = await load();
  const rows = [app(1), app(2, { archived: true }), app(3)];
  assert.deepStrictEqual(ids(filterApplications(rows)), [1, 3]);
  assert.deepStrictEqual(ids(filterApplications(rows, { hideArchived: false })), [1, 2, 3]);
});

test("search matches company, role, notes and tags, case-insensitive, all words", async () => {
  const { filterApplications } = await load();
  const rows = [
    app(1, { company: "Müller GmbH", role: "Buchhalter" }),
    app(2, { company: "Acme", notes: "Kontakt über Messe in Köln" }),
    app(3, { company: "Beta", tags: ["Remote"] }),
    app(4, { company: "Gamma", role: "Entwickler", notes: "remote möglich" }),
  ];
  assert.deepStrictEqual(ids(filterApplications(rows, { query: "müller" })), [1]);
  assert.deepStrictEqual(ids(filterApplications(rows, { query: "MESSE" })), [2]);
  assert.deepStrictEqual(ids(filterApplications(rows, { query: "remote" })), [3, 4]);
  assert.deepStrictEqual(ids(filterApplications(rows, { query: "  remote   entwickler " })), [4]);
  assert.deepStrictEqual(ids(filterApplications(rows, { query: "nichts" })), []);
  assert.deepStrictEqual(ids(filterApplications(rows, { query: "   " })), [1, 2, 3, 4]);
});

test("status, source and tag filters", async () => {
  const { filterApplications } = await load();
  const rows = [
    app(1, { status: "interview", source: "StepStone", tags: ["remote"] }),
    app(2, { status: "applied", source: "stepstone" }),
    app(3, { status: "interview", source: "LinkedIn", tags: ["Remote", "Teilzeit"] }),
  ];
  assert.deepStrictEqual(ids(filterApplications(rows, { status: "interview" })), [1, 3]);
  assert.deepStrictEqual(ids(filterApplications(rows, { source: "StepStone" })), [1, 2]);
  assert.deepStrictEqual(ids(filterApplications(rows, { tag: "REMOTE" })), [1, 3]);
  assert.deepStrictEqual(ids(filterApplications(rows, { status: "interview", tag: "teilzeit" })), [3]);
});

test("date range uses applied_at, falling back to the creation day", async () => {
  const { filterApplications, applicationDay } = await load();
  const rows = [
    app(1, { applied_at: "2026-10-31" }),
    app(2, { applied_at: "2026-11-01" }),
    app(3, { applied_at: "2026-11-30" }),
    app(4, { status: "planned", applied_at: null, created_at: "2026-11-15T10:00:00.000Z" }),
  ];
  assert.strictEqual(applicationDay(rows[3]), "2026-11-15");
  assert.deepStrictEqual(ids(filterApplications(rows, { from: "2026-11-01", to: "2026-11-30" })), [2, 3, 4]);
  assert.deepStrictEqual(ids(filterApplications(rows, { from: "2026-11-16" })), [3]);
  assert.deepStrictEqual(ids(filterApplications(rows, { to: "2026-10-31" })), [1]);
});

test("sorting by text columns uses German collation and puts empty values last", async () => {
  const { sortApplications } = await load();
  const rows = [
    app(1, { company: "Zeta", role: null }),
    app(2, { company: "Äpfel AG", role: "Entwickler" }),
    app(3, { company: "beta", role: "Analyst" }),
  ];
  assert.deepStrictEqual(ids(sortApplications(rows, { key: "company", dir: "asc" })), [2, 3, 1]);
  assert.deepStrictEqual(ids(sortApplications(rows, { key: "company", dir: "desc" })), [1, 3, 2]);
  assert.deepStrictEqual(ids(sortApplications(rows, { key: "role", dir: "asc" })), [3, 2, 1]);
  assert.deepStrictEqual(ids(sortApplications(rows, { key: "role", dir: "desc" })), [2, 3, 1]);
});

test("sorting by status follows the workflow order", async () => {
  const { sortApplications } = await load();
  const rows = [
    app(1, { status: "rejected" }),
    app(2, { status: "planned" }),
    app(3, { status: "interview" }),
  ];
  assert.deepStrictEqual(ids(sortApplications(rows, { key: "status", dir: "asc" }, STATUS_ORDER)), [2, 3, 1]);
  assert.deepStrictEqual(ids(sortApplications(rows, { key: "status", dir: "desc" }, STATUS_ORDER)), [1, 3, 2]);
});

test("sorting by dates; default is newest created first, ties by id", async () => {
  const { sortApplications, DEFAULT_SORT } = await load();
  const rows = [
    app(1, { applied_at: "2026-11-05" }),
    app(2, { applied_at: "2026-11-01" }),
    app(3, { applied_at: "2026-11-05" }),
  ];
  assert.deepStrictEqual(ids(sortApplications(rows, DEFAULT_SORT)), [3, 2, 1]);
  assert.deepStrictEqual(ids(sortApplications(rows, { key: "applied_at", dir: "asc" })), [2, 3, 1]);
  assert.deepStrictEqual(ids(sortApplications(rows, { key: "applied_at", dir: "desc" })), [3, 1, 2]);
  // Unbekannter Schlüssel fällt auf die Standardsortierung zurück.
  assert.deepStrictEqual(ids(sortApplications(rows, { key: "nope", dir: "asc" })), [1, 2, 3]);
});

test("sortApplications does not mutate its input", async () => {
  const { sortApplications } = await load();
  const rows = [app(1, { company: "B" }), app(2, { company: "A" })];
  sortApplications(rows, { key: "company", dir: "asc" });
  assert.deepStrictEqual(ids(rows), [1, 2]);
});

test("nextSort toggles the same column and picks a sensible start direction", async () => {
  const { nextSort } = await load();
  assert.deepStrictEqual(nextSort({ key: "created_at", dir: "desc" }, "company"), { key: "company", dir: "asc" });
  assert.deepStrictEqual(nextSort({ key: "company", dir: "asc" }, "company"), { key: "company", dir: "desc" });
  assert.deepStrictEqual(nextSort({ key: "company", dir: "desc" }, "applied_at"), { key: "applied_at", dir: "desc" });
  assert.deepStrictEqual(nextSort({ key: "applied_at", dir: "desc" }, "applied_at"), { key: "applied_at", dir: "asc" });
});

test("hasActiveFilters", async () => {
  const { hasActiveFilters, DEFAULT_FILTERS } = await load();
  assert.strictEqual(hasActiveFilters(DEFAULT_FILTERS), false);
  assert.strictEqual(hasActiveFilters({ query: "  " }), false);
  assert.strictEqual(hasActiveFilters({ query: "x" }), true);
  assert.strictEqual(hasActiveFilters({ tag: "remote" }), true);
  assert.strictEqual(hasActiveFilters({ hideArchived: false }), true);
});

test("distinctSources dedupes ignoring case and sorts", async () => {
  const { distinctSources } = await load();
  const rows = [app(1, { source: "StepStone" }), app(2, { source: "stepstone " }), app(3, { source: "Indeed" }), app(4)];
  assert.deepStrictEqual(distinctSources(rows), ["Indeed", "StepStone"]);
});

test("parseTagInput and formatTagInput", async () => {
  const { parseTagInput, formatTagInput } = await load();
  assert.deepStrictEqual(parseTagInput(" remote,  Wunsch   firma ;;x "), ["remote", "Wunsch firma", "x"]);
  assert.deepStrictEqual(parseTagInput(""), []);
  assert.deepStrictEqual(parseTagInput(null), []);
  assert.strictEqual(formatTagInput(["a", "b"]), "a, b");
  assert.strictEqual(formatTagInput(undefined), "");
});
