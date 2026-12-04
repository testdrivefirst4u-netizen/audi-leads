const connectDB = require("../../../../lib/db");
const Lead = require("../../../../models/Lead");
const { requireCompanyMemberOrSuperAdmin } = require("../../../../lib/auth");
const { leadOwnershipFilter } = require("../../../../lib/leadAccess");
const { completeDueFollowUps } = require("../../../../lib/followUps");
const { invalidate } = require("../../../../lib/serverCache");
const Settings = require("../../../../models/Settings");
const { effectiveStatuses } = require("../../../../lib/leadFields");
const { recordLeadEvent } = require("../../../../lib/leadEvents");
const { sendStatusCallback } = require("../../../../lib/statusCallback");
const capi = require("../../../../lib/meta/capi");

// A call that got through moves a lead that's still New on, so a worked lead
// never sits as "New" (and reads as untouched) just because nobody also
// changed its status. Only from New, only to a status the company uses.
const STATUS_AFTER_CALL = { Connected: "Contacted", "Call back later": "Call Back" };

async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const { id } = req.query;
  const { note, outcome } = req.body || {};

  await connectDB();
  const filter = leadOwnershipFilter(req.session, id);

  // Same reasoning as remarks.js — logging a call is the agent acting on
  // this lead, so any follow-up already due (overdue or due today) is
  // resolved by it. A future-scheduled follow-up is left alone.
  const followUpsCleared = await completeDueFollowUps(Lead, filter);

  const lead = await Lead.findOneAndUpdate(
    filter,
    { $push: { calls: { calledAt: new Date(), note: (note || "").trim() } } },
    { new: true }
  );

  if (!lead) return res.status(404).json({ error: "Lead not found" });

  if (followUpsCleared > 0) invalidate(`followup-tabs:${req.session.companyId}`);

  let statusChangedTo = null;
  const next = STATUS_AFTER_CALL[outcome];
  if (next && (lead.status || "New") === "New") {
    const settings = await Settings.findOne({ companyId: req.session.companyId }).select("statusOptions").lean();
    if (effectiveStatuses(settings?.statusOptions).includes(next)) {
      const moved = await Lead.findOneAndUpdate({ ...filter, status: { $in: ["New", null] } }, { status: next }, { new: true });
      if (moved) {
        statusChangedTo = next;
        // same follow-ons as a status change on pages/api/leads/[id]/status.js
        await recordLeadEvent(req, { lead: moved, type: "status", from: "New", to: next });
        try {
          await sendStatusCallback(moved, next, "New");
        } catch (err) {
          console.error("Status callback dispatch failed:", err);
        }
        await capi.sendStatusChange(moved, next);
        return res.status(200).json({ lead: moved, followUpsCleared, statusChangedTo });
      }
    }
  }

  res.status(200).json({ lead, followUpsCleared, statusChangedTo });
}

export default requireCompanyMemberOrSuperAdmin(handler);
