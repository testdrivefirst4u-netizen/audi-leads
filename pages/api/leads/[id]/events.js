const connectDB = require("../../../../lib/db");
const Lead = require("../../../../models/Lead");
const LeadEvent = require("../../../../models/LeadEvent");
const { requireCompanyMemberOrSuperAdmin } = require("../../../../lib/auth");
const { leadOwnershipFilter } = require("../../../../lib/leadAccess");

// A lead's change log (models/LeadEvent.js) — newest first. Same access rule
// as the lead itself: an agent only sees the log of leads assigned to them.
// ?view=stages → the stage history instead (components/StageHistory.js):
// when and how the lead arrived, its current status, and every status
// change oldest first.
async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  await connectDB();
  const { id } = req.query;

  const lead = await Lead.findOne(leadOwnershipFilter(req.session, id)).select("_id status sheetCreatedAt createdAt source platform metaFormName data.form_name model").lean();
  if (!lead) return res.status(404).json({ error: "Lead not found" });

  if (req.query.view === "stages") {
    const changes = await LeadEvent.find({ companyId: req.session.companyId, leadId: lead._id, type: "status" })
      .sort({ createdAt: 1 })
      .limit(200)
      .select("from to by via note createdAt")
      .lean();
    // when stage history began for this company: earlier moves weren't recorded
    const firstEver = await LeadEvent.findOne({ companyId: req.session.companyId }).sort({ createdAt: 1 }).select("createdAt").lean();
    return res.status(200).json({
      status: lead.status || "New",
      arrival: {
        at: lead.sheetCreatedAt || lead.createdAt,
        source: lead.source || "",
        platform: lead.platform || "",
        form: lead.metaFormName || lead.data?.form_name || lead.model || "",
      },
      historySince: firstEver?.createdAt || null,
      changes,
    });
  }

  const events = await LeadEvent.find({ companyId: req.session.companyId, leadId: lead._id })
    .sort({ createdAt: -1 })
    .limit(50)
    .select("type from to by role via note createdAt")
    .lean();
  res.status(200).json({ events });
}

export default requireCompanyMemberOrSuperAdmin(handler);
