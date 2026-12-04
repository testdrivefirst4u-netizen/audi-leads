const mongoose = require("mongoose");
const connectDB = require("../../../lib/db");
const Lead = require("../../../models/Lead");
const { requireCompanyMemberOrSuperAdminView } = require("../../../lib/auth");

// Ad quality (pages/ad-quality.js): for each campaign, ad set or ad, how many
// leads it brought and how far they got — worked, qualified, test drive,
// booked, lost — so budget can follow the ads that bring buyers, not just
// form fills. Leads carry their campaign / ad set / ad from the Meta webhook
// (top-level fields) or a Meta export sheet (data.campaign_name etc.).
//   GET ?level=campaign|adset|ad&from=YYYY-MM-DD&to=YYYY-MM-DD
const LEVELS = {
  campaign: ["$campaign", "$data.campaign_name"],
  adset: ["$adSet", "$data.adset_name"],
  ad: ["$ad", "$data.ad_name"],
};
const QUALIFIED_OR_LATER = ["Qualified", "Test Drive", "Booking", "Retail (Converted)"];
const TEST_DRIVE_OR_LATER = ["Test Drive", "Booking", "Retail (Converted)"];
const BOOKED = ["Booking", "Retail (Converted)"];
const MAX_ROWS = 300;

// first non-empty string of the given fields, else ""
function firstFilled(fields) {
  return fields.reduceRight(
    (fallback, f) => ({ $cond: [{ $gt: [{ $strLenCP: { $ifNull: [{ $toString: { $ifNull: [f, ""] } }, ""] } }, 0] }, f, fallback] }),
    ""
  );
}

const countIf = (cond) => ({ $sum: { $cond: [cond, 1, 0] } });

async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  await connectDB();
  const level = LEVELS[req.query.level] ? req.query.level : "campaign";
  const { from = "", to = "" } = req.query;

  // aggregate() doesn't cast like find(): ObjectIds by hand
  const match = { companyId: new mongoose.Types.ObjectId(String(req.session.companyId)) };
  if (req.session.role === "agent" && req.session.agentId) match.assignedTo = new mongoose.Types.ObjectId(String(req.session.agentId));
  if (/^\d{4}-\d{2}-\d{2}$/.test(from) || /^\d{4}-\d{2}-\d{2}$/.test(to)) {
    match.sheetCreatedAt = {};
    if (/^\d{4}-\d{2}-\d{2}$/.test(from)) match.sheetCreatedAt.$gte = new Date(`${from}T00:00:00+05:30`);
    if (/^\d{4}-\d{2}-\d{2}$/.test(to)) match.sheetCreatedAt.$lte = new Date(`${to}T23:59:59.999+05:30`);
  }

  const untouched = { $and: [{ $eq: [{ $ifNull: ["$status", "New"] }, "New"] }, { $eq: [{ $size: { $ifNull: ["$calls", []] } }, 0] }, { $eq: [{ $size: { $ifNull: ["$remarks", []] } }, 0] }] };
  const rows = await Lead.aggregate([
    { $match: match },
    { $project: { status: { $ifNull: ["$status", "New"] }, calls: 1, remarks: 1, key: firstFilled(LEVELS[level]), campaign: firstFilled(LEVELS.campaign) } },
    {
      $group: {
        _id: "$key",
        campaign: { $first: "$campaign" },
        leads: { $sum: 1 },
        untouched: countIf(untouched),
        contacted: countIf({ $ne: ["$status", "New"] }),
        qualified: countIf({ $in: ["$status", QUALIFIED_OR_LATER] }),
        testDrive: countIf({ $in: ["$status", TEST_DRIVE_OR_LATER] }),
        booked: countIf({ $in: ["$status", BOOKED] }),
        lost: countIf({ $eq: ["$status", "Lost"] }),
      },
    },
    { $sort: { leads: -1 } },
    { $limit: MAX_ROWS },
  ]);

  const totals = rows.reduce(
    (t, r) => {
      for (const k of ["leads", "untouched", "contacted", "qualified", "testDrive", "booked", "lost"]) t[k] += r[k];
      return t;
    },
    { leads: 0, untouched: 0, contacted: 0, qualified: 0, testDrive: 0, booked: 0, lost: 0 }
  );

  res.status(200).json({
    level,
    totals,
    rows: rows.map(({ _id, ...r }) => ({ name: _id || "", ...r })),
  });
}

export default requireCompanyMemberOrSuperAdminView(handler);
