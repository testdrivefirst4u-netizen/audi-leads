const mongoose = require("mongoose");
const connectDB = require("../../lib/db");
const Lead = require("../../models/Lead");
const { requireCompanyMemberOrSuperAdminView } = require("../../lib/auth");

async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });

  await connectDB();

  const includeAll = req.query.all === "true";
  const match = includeAll ? {} : { "followUps.completed": false };
  if (req.session.role === "agent") {
    match.assignedTo = new mongoose.Types.ObjectId(req.session.agentId);
  }

  const followUps = await Lead.aggregate([
    {
      $match: {
        companyId: new mongoose.Types.ObjectId(req.session.companyId),
        "followUps.0": { $exists: true },
      },
    },
    { $unwind: "$followUps" },
    ...(Object.keys(match).length ? [{ $match: match }] : []),
    // lost leads aren't chased: drop their pending follow-ups (lib/leadFields.js isLostLead)
    { $match: { $or: [{ "followUps.completed": true }, { status: { $ne: "Lost" }, bucket: { $ne: "lost" } }] } },
    {
      $project: {
        _id: 0,
        leadId: "$_id",
        name: 1,
        phone: 1,
        email: 1,
        model: 1,
        followUpId: "$followUps._id",
        date: "$followUps.date",
        note: "$followUps.note",
        completed: "$followUps.completed",
        completedAt: "$followUps.completedAt",
      },
    },
    { $sort: { date: 1 } },
  ]);

  res.status(200).json({ followUps });
}

export default requireCompanyMemberOrSuperAdminView(handler);
