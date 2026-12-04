const Lead = require("../models/Lead");
const LeadEvent = require("../models/LeadEvent");
const capi = require("./meta/capi");

// The one way a lead's stage changes (status dropdown, board drag, call
// outcome): the new status and its stage-history entry are saved together.
// If the history entry can't be written, the status is put back and the
// change fails, so a lead never moves without a record of it.
//   via: "manual" | "board" | "call"; note: reason or call outcome
// → { lead, from, changed } or null when the lead isn't found / the
//   expected current status (onlyFrom) no longer matches.
async function changeLeadStatus(req, { filter, to, via = "manual", note = "", onlyFrom = null }) {
  const current = await Lead.findOne(filter).select("status").lean();
  if (!current) return null;
  const from = current.status || "New";
  if (onlyFrom && !onlyFrom.includes(from)) return null;
  if (from === to) {
    const lead = await Lead.findOne(filter);
    return { lead, from, changed: false };
  }

  // only if nobody changed it in between, so the recorded "from" is true
  const lead = await Lead.findOneAndUpdate({ ...filter, status: current.status ?? { $in: [null, "New"] } }, { status: to }, { new: true });
  if (!lead) throw new Error("This lead was just changed by someone else. Refresh and try again.");

  try {
    await LeadEvent.create({
      companyId: lead.companyId || req.session.companyId,
      leadId: lead._id,
      leadName: lead.name || "",
      type: "status",
      from,
      to,
      by: req.session.username || "",
      role: req.session.role || "",
      via,
      note: String(note || "").trim().slice(0, 300),
    });
  } catch (err) {
    console.error("Stage history not saved, reverting status:", err.message);
    await Lead.updateOne({ _id: lead._id, status: to }, { status: current.status ?? "New" }).catch(() => {});
    throw new Error("Couldn't save the stage history, so the stage wasn't changed. Please try again.");
  }

  // Meta Conversions API (lib/meta/capi.js): never throws, bounded to 5s
  await capi.sendStatusChange(lead, to);
  return { lead, from, changed: true };
}

module.exports = { changeLeadStatus };
