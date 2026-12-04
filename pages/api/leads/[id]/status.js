const connectDB = require("../../../../lib/db");
const Lead = require("../../../../models/Lead");
const Settings = require("../../../../models/Settings");
const { requireCompanyMemberOrSuperAdmin } = require("../../../../lib/auth");
const { leadOwnershipFilter } = require("../../../../lib/leadAccess");
const { completeDueFollowUps } = require("../../../../lib/followUps");
const { invalidate } = require("../../../../lib/serverCache");
const { effectiveStatuses } = require("../../../../lib/leadFields");
const { sendStatusCallback } = require("../../../../lib/statusCallback");
const { changeLeadStatus } = require("../../../../lib/leadStatus");
const { reasonNeeded } = require("../../../../lib/stageRules");

// PATCH { status, note?, via? } — the status dropdown and the Leads board.
// The change and its stage-history entry are saved together
// (lib/leadStatus.js). Marking a lead Lost, or moving it back to an earlier
// stage, needs a reason (`note`, lib/stageRules.js): without one the
// request is refused with code "reason_required".
async function handler(req, res) {
  if (req.method !== "PATCH") return res.status(405).json({ error: "Method not allowed" });

  const { id } = req.query;
  const { status, note = "", via } = req.body || {};

  await connectDB();

  // Validated against this company's own status list (Settings.statusOptions
  // when configured, else the app-wide default) — not the shared Lead
  // model's global default list, since that's no longer schema-enforced.
  const settings = await Settings.findOne({ companyId: req.session.companyId }).select("statusOptions").lean();
  const validStatuses = effectiveStatuses(settings?.statusOptions);
  if (!validStatuses.includes(status)) {
    return res.status(400).json({ error: `status must be one of: ${validStatuses.join(", ")}` });
  }

  const filter = leadOwnershipFilter(req.session, id);
  const current = await Lead.findOne(filter).select("status").lean();
  if (!current) return res.status(404).json({ error: "Lead not found" });
  const kind = reasonNeeded(validStatuses, current.status || "New", status);
  if (kind && !String(note).trim()) {
    return res.status(400).json({ error: kind === "lost" ? "Add a reason for marking this lead Lost." : "Add a reason for moving this lead back.", code: "reason_required", kind });
  }

  // Same reasoning as remarks.js/calls.js/followups — changing status is the
  // admin/agent actively working this lead, so any follow-up already due
  // (overdue or due today) is resolved by it.
  const followUpsCleared = await completeDueFollowUps(Lead, filter);

  let result;
  try {
    result = await changeLeadStatus(req, { filter, to: status, via: via === "board" ? "board" : "manual", note });
  } catch (err) {
    return res.status(409).json({ error: err.message });
  }
  if (!result) return res.status(404).json({ error: "Lead not found" });

  if (followUpsCleared > 0) invalidate(`followup-tabs:${req.session.companyId}`);

  // Awaited (not fire-and-forget) — on Vercel's Node runtime, background
  // work started after the response is sent isn't guaranteed to finish, so
  // this has to complete before res.json() below. Bounded by
  // CALLBACK_TIMEOUT_MS inside sendStatusCallback (4s) and never throws — a
  // dead/slow partner endpoint shows up in that key's delivery logs, not as
  // a failure of the status change itself, which has already been saved.
  try {
    await sendStatusCallback(result.lead, status, result.from);
  } catch (err) {
    console.error("Status callback dispatch failed:", err);
  }

  res.status(200).json({ lead: result.lead, followUpsCleared });
}

export default requireCompanyMemberOrSuperAdmin(handler);
