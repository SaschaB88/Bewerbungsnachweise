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
  if (contacts === 0 && activities === 0) return null;
  const parts = [];
  if (activities > 0) {
    parts.push(`Dabei werden auch ${countLabel(activities, "Aktivität", "Aktivitäten")} dieser Bewerbung endgültig gelöscht.`);
  }
  if (contacts > 0) {
    parts.push(contacts === 1
      ? "Der verknüpfte Kontakt bleibt erhalten, nur die Verknüpfung wird entfernt."
      : `Die ${contacts} verknüpften Kontakte bleiben erhalten, nur die Verknüpfungen werden entfernt.`);
  }
  return parts.join(" ");
}

module.exports = { describeApplicationDeleteImpact };
