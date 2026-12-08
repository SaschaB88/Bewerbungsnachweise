"use strict";

// Builds the warning shown in the "delete application" confirmation dialog.
// Activities belong to exactly one application and are removed together with
// it. Contacts are linked n:m since schema 7 (Review Punkt 13): they stay and
// only lose the link, which the dialog says as well.

function countLabel(n, singular, plural) {
  return `${n} ${n === 1 ? singular : plural}`;
}

function describeApplicationDeleteImpact(impact) {
  const contacts = Math.max(0, Number(impact?.contacts) || 0);
  const activities = Math.max(0, Number(impact?.activities) || 0);
  const documents = Math.max(0, Number(impact?.documents) || 0);
  const proofs = Math.max(0, Number(impact?.proofs) || 0);
  if (contacts === 0 && activities === 0 && documents === 0 && proofs === 0) return null;
  const parts = [];
  if (proofs > 0) {
    parts.push(proofs === 1
      ? "Achtung: Diese Bewerbung ist bereits in einem erstellten Nachweis enthalten. Der Nachweis beim Amt führt sie weiter auf, in der App fehlt sie danach."
      : `Achtung: Diese Bewerbung ist bereits in ${proofs} erstellten Nachweisen enthalten. Die Nachweise beim Amt führen sie weiter auf, in der App fehlt sie danach.`);
  }
  const removed = [];
  if (activities > 0) removed.push(countLabel(activities, "Aktivität", "Aktivitäten"));
  if (documents > 0) removed.push(`${countLabel(documents, "Dokument", "Dokumente")} samt Datei${documents === 1 ? "" : "en"}`);
  if (removed.length) {
    parts.push(`Dabei werden auch ${removed.join(" und ")} dieser Bewerbung endgültig gelöscht.`);
  }
  if (contacts > 0) {
    parts.push(contacts === 1
      ? "Der verknüpfte Kontakt bleibt erhalten, nur die Verknüpfung wird entfernt."
      : `Die ${contacts} verknüpften Kontakte bleiben erhalten, nur die Verknüpfungen werden entfernt.`);
  }
  return parts.join(" ");
}

module.exports = { describeApplicationDeleteImpact };
