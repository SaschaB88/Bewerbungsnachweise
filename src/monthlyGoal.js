"use strict";

// Monatsziel (Review Punkt 7): Kooperationsplan bzw. Eingliederungsvereinbarung
// schreiben oft eine Mindestzahl an Bewerbungen pro Monat vor. Gezählt wird
// genau wie im Nachweis-Export (nach Bewerbungsdatum, ohne geplante, mit
// archivierten), damit Dashboard und Nachweis dieselbe Zahl nennen.
//
// Rein (kein Electron), damit testbar.

const { monthPeriod, selectProofApplications } = require("./proofExport");

const MONTH_NAMES_DE = Object.freeze([
  "Januar", "Februar", "März", "April", "Mai", "Juni",
  "Juli", "August", "September", "Oktober", "November", "Dezember",
]);

// Ganze Kalendertage von `now` bis zum Monatsende, ohne den heutigen Tag
// (am 18.11. sind es noch 12 Tage, am 30.11. noch 0).
function daysLeftInMonth(now) {
  const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  return lastDay - now.getDate();
}

// Fortschritt für den Monat, in dem `now` liegt.
// goal: Ganzzahl > 0 oder null (kein Ziel gesetzt).
function computeMonthlyGoal(applications, goal, now = new Date()) {
  const period = monthPeriod(now);
  const count = selectProofApplications(applications, period).length;
  const target = Number.isInteger(goal) && goal > 0 ? goal : null;
  const remaining = target === null ? null : Math.max(0, target - count);
  return {
    goal: target,
    count,
    remaining,
    reached: target !== null && count >= target,
    percent: target === null ? null : Math.min(100, Math.round((count / target) * 100)),
    period,
    monthLabel: MONTH_NAMES_DE[now.getMonth()],
    daysLeft: daysLeftInMonth(now),
  };
}

function daysLeftText(daysLeft) {
  if (daysLeft <= 0) return "heute ist der letzte Tag";
  return daysLeft === 1 ? "noch 1 Tag" : `noch ${daysLeft} Tage`;
}

// Kurzer Satz für das Dashboard, z. B. "3 von 5 im November, noch 12 Tage".
function monthlyGoalText(progress) {
  const { goal, count, monthLabel, daysLeft, reached } = progress;
  if (goal === null) {
    return `${count} ${count === 1 ? "Bewerbung" : "Bewerbungen"} im ${monthLabel}, kein Monatsziel festgelegt`;
  }
  if (reached) return `${count} von ${goal} im ${monthLabel}, Ziel erreicht`;
  return `${count} von ${goal} im ${monthLabel}, ${daysLeftText(daysLeft)}`;
}

module.exports = {
  MONTH_NAMES_DE,
  daysLeftInMonth,
  computeMonthlyGoal,
  monthlyGoalText,
};
