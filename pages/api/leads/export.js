const XLSX = require("xlsx");
const connectDB = require("../../../lib/db");
const Lead = require("../../../models/Lead");
const Settings = require("../../../models/Settings");
const { requireCompanyMemberOrSuperAdminView } = require("../../../lib/auth");
const { pickField, prettify } = require("../../../lib/leadFields");
const { baseLeadFilter, followUpBuckets, hotCandidateFilter, isHotLead } = require("../../../lib/leadQuery");
const { statusChangesByLead, stageSteps, formatGap, VIA } = require("../../../lib/stageHistory");

// Dates in the export are India time, written the same way on any server.
function istDateTime(d) {
  if (!d) return "";
  return new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

// Lead fields (name, remarks, anything from the public API's freeform
// payload) aren't fully trusted — they can originate from a public lead
// form or an external integration. Excel/Sheets treats a cell starting with
// =, +, -, or @ as a formula; prefixing it with a plain quote forces
// "text", the standard mitigation for CSV/Excel formula injection (an
// exported file that gets opened by an admin should never be able to run
// code just because a "customer name" was crafted maliciously).
const FORMULA_TRIGGER_RE = /^[=+\-@]/;
function sanitizeCell(value) {
  if (typeof value !== "string") return value;
  return FORMULA_TRIGGER_RE.test(value) ? `'${value}` : value;
}

async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });

  await connectDB();
  const { hot = "", followUpFilter = "" } = req.query;

  // Exactly the leads the Leads table shows for the same filters — search,
  // follow-up tab, Hot leads and the Meta platform/form/ad filters included
  // (lib/leadQuery.js is shared with pages/api/leads.js).
  const filter = baseLeadFilter(req.query, req.session);
  let leadQuery;
  if (hot === "true") {
    leadQuery = Lead.find(hotCandidateFilter(filter));
  } else {
    if (followUpFilter) {
      const { bucketIds } = await followUpBuckets(filter);
      if (bucketIds[followUpFilter]) filter._id = { $in: bucketIds[followUpFilter] };
    }
    leadQuery = Lead.find(filter);
  }

  const [found, settings] = await Promise.all([
    leadQuery.sort({ sheetCreatedAt: -1 }).populate("assignedTo", "name").lean(),
    Settings.findOne({ companyId: req.session.companyId }).select("leadFieldColumns").lean(),
  ]);
  const leads = hot === "true" ? found.filter(isHotLead) : found;
  const fieldColumns = (settings?.leadFieldColumns || []).map((c) => ({
    ...c,
    patterns: (c.matchers || []).map((m) => new RegExp(m, "i")),
  }));

  // Remark counts vary per lead, but a spreadsheet needs one fixed set of
  // columns — so the number of "Remark N" columns is sized to whichever lead
  // in this export has the most, and shorter leads just leave the extra cells blank.
  const maxRemarks = leads.reduce((max, lead) => Math.max(max, (lead.remarks || []).length), 0);
  const remarkHeaders = Array.from({ length: maxRemarks }, (_, i) => `Remark ${i + 1}`);

  // Stage history (lib/stageHistory.js): "Stage 1" is the lead arriving as
  // New, then one column per stage it was moved to, in order, sized like
  // the remarks to the lead with the most steps.
  const changesByLead = await statusChangesByLead(req.session.companyId, leads.map((l) => l._id));
  const stepsByLead = new Map(leads.map((l) => [String(l._id), stageSteps(l, changesByLead.get(String(l._id)))]));
  const maxSteps = Math.max(1, ...[...stepsByLead.values()].map((st) => st.length));
  const stageHeaders = Array.from({ length: maxSteps }, (_, i) => `Stage ${i + 1}`);
  const stepCell = (st) => {
    if (!st) return "";
    const parts = [st.stage, st.unknown ? "date not recorded" : istDateTime(st.at)];
    if (st.by) parts.push(st.by);
    if (st.note) parts.push(`reason: ${st.note}`);
    return parts.filter(Boolean).join(" · ");
  };

  const header = [
    "Created",
    "Model",
    "Name",
    "Phone",
    "Email",
    "Source",
    "Agent",
    "Status",
    "Calls Made",
    "Stage changes",
    ...stageHeaders,
    ...fieldColumns.map((c) => c.label),
    ...remarkHeaders,
    "Next Follow-up",
  ];

  const rows = leads.map((lead) => {
    const remarks = [...(lead.remarks || [])].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    const remarkCells = Array.from({ length: maxRemarks }, (_, i) =>
      remarks[i] ? `${new Date(remarks[i].createdAt).toLocaleDateString()}: ${remarks[i].text}` : ""
    );
    const pendingFollowUps = (lead.followUps || [])
      .filter((f) => !f.completed)
      .sort((a, b) => new Date(a.date) - new Date(b.date));
    const nextFollowUp = pendingFollowUps.length ? new Date(pendingFollowUps[0].date).toLocaleDateString() : "";

    return [
      lead.sheetCreatedAt ? new Date(lead.sheetCreatedAt).toLocaleDateString() : "",
      lead.canonicalModel || lead.model || "",
      lead.name || "",
      lead.phone || "",
      lead.email || "",
      lead.source || "Meta Ads",
      lead.assignedTo?.name || "Unassigned",
      lead.status || "New",
      (lead.calls || []).length,
      (changesByLead.get(String(lead._id)) || []).length,
      ...stageHeaders.map((_, i) => stepCell(stepsByLead.get(String(lead._id))[i])),
      ...fieldColumns.map((c) => prettify(pickField(lead.data, c.patterns))),
      ...remarkCells,
      nextFollowUp,
    ].map(sanitizeCell);
  });

  const sheet = XLSX.utils.aoa_to_sheet([header, ...rows]);
  sheet["!cols"] = [
    { wch: 14 }, // Created
    { wch: 14 }, // Model
    { wch: 22 }, // Name
    { wch: 14 }, // Phone
    { wch: 26 }, // Email
    { wch: 14 }, // Source
    { wch: 18 }, // Agent
    { wch: 18 }, // Status
    { wch: 11 }, // Calls Made
    { wch: 13 }, // Stage changes
    ...stageHeaders.map(() => ({ wch: 38 })),
    ...fieldColumns.map(() => ({ wch: 20 })),
    ...remarkHeaders.map(() => ({ wch: 30 })),
    { wch: 14 }, // Next Follow-up
  ];

  // Second sheet: one row per stage change, for sorting and pivoting.
  const historyRows = [["Lead", "Phone", "Agent", "Step", "From", "To", "Changed at", "Changed by", "How", "Reason / note", "Time since previous stage"]];
  for (const lead of leads) {
    const steps = stepsByLead.get(String(lead._id));
    for (let i = 1; i < steps.length; i++) {
      const st = steps[i];
      const prev = steps[i - 1];
      historyRows.push(
        [
          lead.name || "",
          lead.phone || "",
          lead.assignedTo?.name || "Unassigned",
          i + 1,
          prev.stage,
          st.stage,
          st.unknown ? "date not recorded" : istDateTime(st.at),
          st.by,
          VIA[st.via] || "",
          st.note,
          st.at && prev.at ? formatGap(new Date(st.at) - new Date(prev.at)) : "",
        ].map(sanitizeCell)
      );
    }
  }
  const historySheet = XLSX.utils.aoa_to_sheet(historyRows);
  historySheet["!cols"] = [{ wch: 22 }, { wch: 14 }, { wch: 16 }, { wch: 6 }, { wch: 16 }, { wch: 16 }, { wch: 20 }, { wch: 14 }, { wch: 16 }, { wch: 30 }, { wch: 14 }];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Leads");
  XLSX.utils.book_append_sheet(workbook, historySheet, "Stage history");
  const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });

  const filename = `leads-export-${new Date().toISOString().slice(0, 10)}.xlsx`;
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.status(200).send(buffer);
}

export default requireCompanyMemberOrSuperAdminView(handler);
