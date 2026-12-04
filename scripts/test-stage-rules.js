/* eslint-disable no-console */
// Checks lib/stageRules.js — which stage moves need a reason (Lost, moving
// back). Pure functions: also run by the GitHub build check.
//
//   node scripts/test-stage-rules.js
const { reasonNeeded, REASONS } = require("../lib/stageRules");

let passed = 0;
let failed = 0;
function check(name, ok, detail = "") {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? "  ✓" : "  ✗"} ${name}${detail ? ` — ${detail}` : ""}`);
}

const S = ["New", "Contacted", "Call Back", "Qualified", "Test Drive", "Booking", "Retail (Converted)", "Lost"];
check("forward needs no reason", reasonNeeded(S, "New", "Contacted") === null && reasonNeeded(S, "Qualified", "Booking") === null);
check("marking Lost needs a reason", reasonNeeded(S, "Call Back", "Lost") === "lost" && reasonNeeded(S, "New", "Lost") === "lost");
check("moving back needs a reason", reasonNeeded(S, "Qualified", "Contacted") === "back" && reasonNeeded(S, "Test Drive", "Call Back") === "back");
check("reopening a Lost lead needs a reason", reasonNeeded(S, "Lost", "Contacted") === "back");
check("same stage needs nothing", reasonNeeded(S, "Lost", "Lost") === null);
check("a status outside the company's list doesn't block", reasonNeeded(S, "Old status", "New") === null);
check("quick reasons offered for both kinds", REASONS.lost.length > 3 && REASONS.back.length > 2);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
