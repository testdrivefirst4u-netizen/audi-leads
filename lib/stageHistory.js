const LeadEvent = require("../models/LeadEvent");

// Stage history for exports (pages/api/leads/export.js): the same steps the
// lead window's timeline shows (components/StageHistory.js) — the lead's
// arrival as New, then every recorded status change in order. A lead moved
// before stage history began gets one "date not recorded" step, so its
// current stage is never missing.

const VIA = { call: "after a call", board: "on the board", manual: "status dropdown" };

// All status changes of these leads, oldest first, grouped by lead id.
async function statusChangesByLead(companyId, leadIds) {
  const byLead = new Map();
  if (!leadIds.length) return byLead;
  const events = await LeadEvent.find({ companyId, type: "status", leadId: { $in: leadIds } })
    .sort({ createdAt: 1 })
    .select("leadId from to by via note createdAt")
    .lean();
  for (const e of events) {
    const k = String(e.leadId);
    if (!byLead.has(k)) byLead.set(k, []);
    byLead.get(k).push(e);
  }
  return byLead;
}

// → [{ stage, at (Date|null), by, via, note, unknown }]
function stageSteps(lead, changes = []) {
  const steps = [{ stage: "New", at: lead.sheetCreatedAt || lead.createdAt || null, by: "", via: "", note: "", unknown: false }];
  const first = changes[0];
  const current = lead.status || "New";
  if (!first && current !== "New") steps.push({ stage: current, at: null, by: "", via: "", note: "", unknown: true });
  if (first && first.from && first.from !== "New") steps.push({ stage: first.from, at: null, by: "", via: "", note: "", unknown: true });
  for (const c of changes) steps.push({ stage: c.to, at: c.createdAt, by: c.by || "", via: c.via || "", note: c.note || "", unknown: false });
  return steps;
}

function formatGap(ms) {
  if (!(ms >= 0)) return "";
  const m = Math.round(ms / 60000);
  if (m < 60) return `${Math.max(1, m)}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h${m % 60 ? ` ${m % 60}m` : ""}`;
  const d = Math.floor(h / 24);
  return `${d}d${h % 24 ? ` ${h % 24}h` : ""}`;
}

module.exports = { statusChangesByLead, stageSteps, formatGap, VIA };
