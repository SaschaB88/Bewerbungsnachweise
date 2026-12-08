"use strict";

// Detailseite im Renderer (Review Punkt 12): Zeitstrahl, Link-Prüfung und die
// Sicherheitsgarantien, die vorher das separate Detailfenster hatte.

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { rendererSource } = require("./rendererSource");
const { openDatabase, createApplication, updateApplication, createActivity, getApplicationFull } = require("../src/db");

const load = () => import("../src/applicationTimeline.mjs");
const loadCsp = () => import("../src/rendererCsp.mjs");

const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// 18.11.2026, 12:00 Ortszeit
const NOW = new Date(2026, 10, 18, 12, 0).getTime();
const LABELS = { planned: "Geplant", applied: "Beworben", interview: "Vorstellungsgespräch" };
const statusLabel = (k) => LABELS[k] || k;

function full(app = {}, activities = []) {
  return {
    application: {
      id: 1,
      company: "Acme",
      status: "interview",
      created_at: new Date(2026, 10, 1, 9, 0).toISOString(),
      applied_at: "2026-11-02",
      status_history: [
        { from: null, to: "planned", at: new Date(2026, 10, 1, 9, 0).toISOString() },
        { from: "planned", to: "applied", at: new Date(2026, 10, 2, 10, 0).toISOString() },
        { from: "applied", to: "interview", at: new Date(2026, 10, 10, 8, 0).toISOString() },
      ],
      ...app,
    },
    contacts: [],
    activities,
    tags: [],
  };
}

test("Zeitstrahl: Erfassung, Bewerbung, Statuswechsel und Aktivitäten, neueste zuerst", async () => {
  const { buildTimeline } = await load();
  const entries = buildTimeline(full({}, [
    { id: 5, type: "Telefoninterview", date: new Date(2026, 10, 8, 14, 0).toISOString(), notes: "mit HR" },
  ]), { statusLabel, now: NOW });
  assert.deepStrictEqual(entries.map(e => e.title), [
    "Status: Beworben → Vorstellungsgespräch",
    "Telefoninterview",
    "Status: Geplant → Beworben",
    "Beworben",
    "Status: Geplant",
    "Erfasst",
  ]);
  const act = entries.find(e => e.kind === "activity");
  assert.strictEqual(act.detail, "mit HR");
  assert.strictEqual(act.activityId, 5);
  assert.ok(entries.every(e => e.upcoming === false));
  assert.strictEqual(entries.find(e => e.kind === "applied").dateOnly, true);
});

test("Zeitstrahl: kommende Termine und Fristen stehen oben und sind markiert", async () => {
  const { buildTimeline } = await load();
  const entries = buildTimeline(full({ deadline: "2026-11-30", follow_up_at: "2026-11-18" }, [
    { id: 1, type: "Vorstellungsgespräch", date: new Date(2026, 10, 20, 10, 0).toISOString() },
    { id: 2, type: "Vorbei", date: new Date(2026, 10, 18, 9, 0).toISOString() },
  ]), { statusLabel, now: NOW });
  assert.deepStrictEqual(entries.slice(0, 4).map(e => [e.kind, e.upcoming]), [
    ["deadline", true],
    ["activity", true],
    ["activity", false], // heute 9 Uhr, jetzt ist 12 Uhr
    ["follow_up", true], // Frist am heutigen Tag gilt noch als offen
  ]);
});

test("Zeitstrahl: Aktivität ohne Datum steht beim Erfassungszeitpunkt", async () => {
  const { buildTimeline } = await load();
  const entries = buildTimeline(full({}, [
    { id: 3, type: "Notiz", date: null, created_at: new Date(2026, 10, 3, 9, 0).toISOString() },
  ]), { statusLabel, now: NOW });
  const e = entries.find(x => x.kind === "activity");
  assert.strictEqual(e.undated, true);
  assert.strictEqual(e.upcoming, false);
  const titles = entries.map(x => x.title);
  assert.ok(titles.indexOf("Notiz") < titles.indexOf("Status: Geplant → Beworben"));
});

test("Zeitstrahl: Bewerbungsdatum und Abschluss sind nie offen, auch heute oder künftig", async () => {
  const { buildTimeline } = await load();
  const entries = buildTimeline(full({ applied_at: "2026-11-18", closed_at: "2026-11-25", created_at: new Date(NOW + 3600e3).toISOString() }), { statusLabel, now: NOW });
  for (const kind of ["applied", "closed", "created", "status"]) {
    assert.ok(entries.filter(e => e.kind === kind).every(e => e.upcoming === false), kind);
  }
});

test("Zeitstrahl: robust bei fehlenden und ungültigen Daten", async () => {
  const { buildTimeline } = await load();
  assert.deepStrictEqual(buildTimeline(null), []);
  assert.deepStrictEqual(buildTimeline({ application: null }), []);
  const entries = buildTimeline({
    application: { id: 1, created_at: "kaputt", status_history: [null, { to: "applied", at: "2026-11-02T10:00:00.000Z" }] },
  }, { now: NOW });
  assert.deepStrictEqual(entries.map(e => e.title), ["Status: applied"]);
});

test("Zeitstrahl übernimmt Texte unverändert (Maskierung macht React)", async () => {
  const { buildTimeline } = await load();
  const payload = `<img src=x onerror="window.api.deleteApplication(1)">`;
  const entries = buildTimeline(full({}, [{ id: 9, type: payload, date: "2026-11-05T10:00:00.000Z", notes: payload }]), { statusLabel, now: NOW });
  const e = entries.find(x => x.kind === "activity");
  assert.strictEqual(e.title, payload);
  assert.strictEqual(e.detail, payload);
});

test("formatTimelineDate formatiert Tage und Zeitpunkte deutsch", async () => {
  const { formatTimelineDate } = await load();
  assert.strictEqual(formatTimelineDate("2026-11-03"), "03.11.2026");
  assert.strictEqual(formatTimelineDate(new Date(2026, 10, 3, 14, 5).toISOString()), "03.11.2026, 14:05");
  assert.strictEqual(formatTimelineDate(""), "");
  assert.strictEqual(formatTimelineDate("kaputt"), "kaputt");
});

test("safeHttpUrl, safeMailto und safeTel lassen nur harmlose Links zu", async () => {
  const { safeHttpUrl, safeMailto, safeTel } = await load();
  assert.strictEqual(safeHttpUrl("https://firma.de/stelle"), "https://firma.de/stelle");
  assert.strictEqual(safeHttpUrl(" http://example.com "), "http://example.com/");
  for (const bad of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", " javascript:alert(1)", "data:text/html,x", "file:///C:/Windows", "vbscript:x", "example.com", "", null, 42]) {
    assert.strictEqual(safeHttpUrl(bad), null, String(bad));
  }
  assert.strictEqual(safeMailto(" hr@firma.de "), "mailto:hr@firma.de");
  for (const bad of ["hr@firma.de?bcc=x@y.de", "a b@c.de", "javascript:alert(1)//@x.de", "keine-adresse", null]) {
    assert.strictEqual(safeMailto(bad), null, String(bad));
  }
  assert.strictEqual(safeTel("+49 (30) 123-45"), "tel:+493012345");
  for (const bad of ["javascript:alert(1)", "abc", "12", "", null]) {
    assert.strictEqual(safeTel(bad), null, String(bad));
  }
});

test("Zeitstrahl aus echten Datenbankdaten", async (t) => {
  const { buildTimeline } = await load();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "detail-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const db = openDatabase({ path: path.join(dir, "apptracker.json") });
  const a = createApplication(db, { company: "Acme", status: "planned" });
  updateApplication(db, a.id, { status: "applied", applied_at: "2026-11-02" });
  createActivity(db, { applicationId: a.id, type: "Nachfassen", date: "2026-11-05T10:00:00.000Z" });
  const entries = buildTimeline(getApplicationFull(db, a.id), { statusLabel });
  const kinds = entries.map(e => e.kind);
  for (const k of ["created", "applied", "status", "activity"]) assert.ok(kinds.includes(k), k);
  assert.strictEqual(entries.filter(e => e.kind === "status").length, 2);
});

test("Renderer-CSP verbietet Inline-Script, eval und fremde Quellen", async () => {
  const { RENDERER_CONTENT_SECURITY_POLICY: csp, cspMetaTag } = await loadCsp();
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /script-src 'self'(;|$)/);
  assert.ok(!/script-src[^;]*(unsafe|data:|http)/.test(csp), "kein unsafe-inline/unsafe-eval im script-src");
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /base-uri 'none'/);
  assert.match(csp, /form-action 'none'/);
  assert.match(csp, /connect-src 'none'/);
  assert.ok(cspMetaTag().startsWith('<meta http-equiv="Content-Security-Policy"'));
  assert.ok(!csp.includes('"'), "keine Anführungszeichen, die das Meta-Attribut brechen");
  assert.match(read("vite.config.js"), /rendererCsp\(\)/, "Vite-Build schreibt die CSP in dist/index.html");
});

test("Detailseite: kein separates Detailfenster und kein ungeprüftes HTML im Renderer", () => {
  const main = read("electron/main.js");
  const preload = read("preload/index.js");
  const app = rendererSource();
  assert.ok(!main.includes("open-application-window"), "IPC für das alte Detailfenster entfernt");
  assert.ok(!preload.includes("openApplicationWindow"));
  assert.ok(!app.includes("openApplicationWindow"));
  assert.ok(!/dangerouslySetInnerHTML\s*=/.test(app), "Nutzerdaten nur als React-Text");
  // Externe Links nur über setWindowOpenHandler -> Standardbrowser.
  assert.match(main, /setWindowOpenHandler/);
  assert.match(main, /will-navigate/);
  // Die Detailseite verlinkt nur geprüfte Werte.
  const detail = read("renderer/components/ApplicationDetailPanel.jsx") + read("renderer/components/links.jsx");
  const hrefs = detail.match(/href=\{[^}]+\}/g) || [];
  assert.ok(hrefs.length >= 2);
  for (const h of hrefs) assert.match(h, /^href=\{(href|mail|tel)\}$/, h);
  const links = read("renderer/components/links.jsx");
  const ext = links.slice(links.indexOf("function ExternalLink"), links.indexOf("function ContactPhone"));
  assert.match(ext, /const href = safeHttpUrl\(value\)/);
  assert.match(ext, /rel="noopener noreferrer"/);
});

test("Zeitstrahl zeigt Aktivitätsart und Ergebnis, Ort/Link, Teilnehmer", async () => {
  const { buildTimeline, activityDetail } = await import("../src/applicationTimeline.mjs");
  const act = {
    id: 4,
    type: "interview",
    type_label: "Vorstellungsgespräch",
    date: "2026-11-05T10:00:00.000Z",
    outcome: "Zweite Runde",
    location: "https://meet.example/abc",
    participants: "Frau Meier",
    notes: "gut gelaufen",
  };
  assert.strictEqual(activityDetail(act), "Ergebnis: Zweite Runde\nOrt/Link: https://meet.example/abc\nTeilnehmer: Frau Meier\ngut gelaufen");
  assert.strictEqual(activityDetail({ notes: "nur Notiz" }), "nur Notiz");
  assert.strictEqual(activityDetail(null), "");
  const entry = buildTimeline(full({}, [act]), { statusLabel: (k) => k, now: new Date(2026, 10, 18, 12, 0).getTime() })
    .find(e => e.kind === "activity");
  assert.strictEqual(entry.title, "Vorstellungsgespräch");
  assert.match(entry.detail, /^Ergebnis: Zweite Runde/);
});
test("buildTimeline: Statuseinträge tragen ihren Index in der Historie (F2)", async () => {
  const { buildTimeline } = await load();
  const entries = buildTimeline({
    application: {
      id: 1, created_at: "2026-11-01T10:00:00.000Z", status: "rejected",
      status_history: [
        { from: null, to: "applied", at: "2026-11-01T10:00:00.000Z" },
        { from: "applied", to: "rejected", at: "2026-11-10T12:00:00.000Z" },
      ],
    },
    activities: [],
  });
  const status = entries.filter(e => e.kind === "status");
  assert.deepStrictEqual(status.map(e => e.historyIndex).sort(), [0, 1]);
});
