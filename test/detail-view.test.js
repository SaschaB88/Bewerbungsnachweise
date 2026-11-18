"use strict";

const test = require("node:test");
const assert = require("node:assert");
const crypto = require("node:crypto");
const {
  escapeHtml,
  safeExternalUrl,
  renderApplicationDetail,
  CONTENT_SECURITY_POLICY,
  CLOSE_SCRIPT,
} = require("../src/detailView");

const PAYLOAD = `<img src=x onerror="window.api.deleteApplication(1)">`;

function sample(overrides = {}) {
  return {
    application: {
      id: 7,
      company: PAYLOAD,
      role: "Dev <script>alert(1)</script>",
      status: "Beworben",
      url: "javascript:window.api.deleteApplication(7)",
      notes: `Zeile 1\n"quoted" & 'single' \`tick\``,
      ...overrides,
    },
    contacts: [
      { name: PAYLOAD, email: "a@b.de", phone: "", title: "", linkedin: "https://www.linkedin.com/in/x?a=1&b=\"2\"" },
      { name: "Evil", email: "", phone: "", title: "", linkedin: "data:text/html,<script>alert(1)</script>" },
    ],
    activities: [{ type: PAYLOAD, date: "2026-01-02T10:00:00Z", notes: "</td><script>alert(1)</script>" }],
    tags: [{ name: "<b>tag</b>" }],
  };
}

test("escapeHtml maskiert alle HTML-Sonderzeichen", () => {
  assert.strictEqual(escapeHtml(`<a href="x" title='y'>&\`</a>`), "&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&#96;&lt;/a&gt;");
  assert.strictEqual(escapeHtml(null), "");
  assert.strictEqual(escapeHtml(undefined), "");
  assert.strictEqual(escapeHtml(0), "0");
});

test("safeExternalUrl erlaubt nur http(s)", () => {
  assert.strictEqual(safeExternalUrl("https://example.com/job"), "https://example.com/job");
  assert.strictEqual(safeExternalUrl("  http://example.com  "), "http://example.com/");
  for (const bad of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,x", "file:///C:/Windows", "vbscript:x", "example.com", "", null, 42]) {
    assert.strictEqual(safeExternalUrl(bad), null, String(bad));
  }
});

test("Detailansicht enthält keine unmaskierten Nutzerdaten", () => {
  const html = renderApplicationDetail(7, sample());
  assert.ok(!html.includes(PAYLOAD), "Firmenname darf nicht roh im HTML landen");
  assert.ok(!html.includes("<img"), "kein eingeschleustes <img>");
  assert.ok(!html.includes("<b>tag</b>"));
  assert.ok(!html.includes("</td><script>"));
  // Genau ein <script>-Tag: der Close-Button.
  assert.strictEqual(html.split("<script>").length - 1, 1);
  assert.ok(html.includes(`<script>${CLOSE_SCRIPT}</script>`));
  assert.ok(html.includes("&lt;img src=x onerror=&quot;window.api.deleteApplication(1)&quot;&gt;"));
  assert.ok(html.includes("&quot;quoted&quot; &amp; &#39;single&#39; &#96;tick&#96;"));
});

test("Detailansicht verlinkt nur sichere URLs", () => {
  const html = renderApplicationDetail(7, sample());
  assert.ok(!/href="(javascript|data):/i.test(html), "keine javascript:/data:-Links");
  assert.ok(html.includes("javascript:window.api.deleteApplication(7)"), "unsichere URL bleibt als Text sichtbar");
  assert.ok(html.includes(`href="https://www.linkedin.com/in/x?a=1&amp;b=%222%22"`));
  assert.ok(html.includes(`rel="noopener noreferrer"`));

  const ok = renderApplicationDetail(7, sample({ url: "https://firma.de/stelle" }));
  assert.ok(ok.includes(`href="https://firma.de/stelle"`));
});

test("Detailansicht setzt eine restriktive Content-Security-Policy", () => {
  const html = renderApplicationDetail(7, sample());
  assert.ok(html.includes(`http-equiv="Content-Security-Policy"`));
  assert.match(CONTENT_SECURITY_POLICY, /default-src 'none'/);
  assert.ok(!CONTENT_SECURITY_POLICY.includes("unsafe-inline'; script") && !/script-src[^;]*unsafe/.test(CONTENT_SECURITY_POLICY));
  const hash = crypto.createHash("sha256").update(CLOSE_SCRIPT, "utf8").digest("base64");
  assert.ok(CONTENT_SECURITY_POLICY.includes(`script-src 'sha256-${hash}'`));
  // CSP-Meta muss vor jedem Inhalt im <head> stehen.
  assert.ok(html.indexOf("Content-Security-Policy") < html.indexOf("<style>"));
});

test("Detailansicht behandelt fehlende Daten und Fehler", () => {
  assert.ok(renderApplicationDetail(3, null).includes("Not found."));
  assert.ok(renderApplicationDetail(3, null, { error: true }).includes("Error loading."));
  assert.ok(renderApplicationDetail("<x>", null).includes("#&lt;x&gt;"));
});

test("Detailansicht zeigt die Nachweis-Felder lesbar und maskiert", () => {
  const html = renderApplicationDetail(7, sample({
    applied_at: "2026-11-03",
    channel: "online_portal",
    source: PAYLOAD,
    placement_proposal: true,
    vv_number: "<b>VV-1</b>",
    vv_response_due: "2026-11-20",
    employer_street: "Hauptstr. 1",
    employer_zip: "10115",
    employer_city: "Berlin",
    work_mode: "remote",
    employment_type: "part_time",
    result: "rejected",
    closed_at: "2026-11-15",
    archived: true,
  }));
  assert.ok(html.includes("03.11.2026"), "Bewerbungsdatum im deutschen Format");
  assert.ok(html.includes("Online-Portal"), "Art der Bewerbung als Bezeichnung");
  assert.ok(html.includes("Teilzeit"));
  assert.ok(html.includes("Remote"));
  assert.ok(html.includes("Absage erhalten"));
  assert.ok(html.includes("Hauptstr. 1<br/>10115 Berlin"));
  assert.ok(html.includes("Nr. &lt;b&gt;VV-1&lt;/b&gt;, Rückmeldung bis 20.11.2026"));
  assert.ok(html.includes("Archiviert"));
  assert.ok(!html.includes("<b>VV-1</b>"));
  assert.ok(!html.includes(PAYLOAD));
});

test("Detailansicht ohne Nachweis-Felder zeigt Platzhalter", () => {
  const html = renderApplicationDetail(7, sample());
  assert.ok(html.includes("Vermittlungsvorschlag"));
  assert.ok(html.includes(">Nein<"));
  assert.ok(!html.includes("Archiviert"));
});
