// Escapes regex metacharacters in free-text user input before it's used to
// build a Mongo $regex query (e.g. the Leads search box) — without this, a
// search term containing regex syntax either errors out or, worse, a
// crafted catastrophic-backtracking pattern (e.g. "(.*)+") can hang the
// query evaluating it against every document.
export function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Sheet column names vary slightly per model tab (e.g. "any_plan_to_exchange"
// vs "any_plan_to_exchange_your_existing_vehicle?"), so table columns are
// resolved by regex against whatever headers each row actually has.
export function pickField(data, patterns) {
  if (!data) return "";
  const keys = Object.keys(data);
  for (const pattern of patterns) {
    const key = keys.find((k) => pattern.test(k));
    if (key && data[key]) return data[key];
  }
  return "";
}

// The sheet's "created_time" column shows up in a few shapes depending on
// tab/export: ISO-8601 with an offset ("2026-07-06T03:22:19-05:00", which
// Date() parses natively), short US-style "M/D/YY" ("7/5/26", month first —
// which Date() parses inconsistently/ambiguously across engines), and
// dash-separated "DD-MM-YYYY" ("17-06-2026", day first — seen on tabs
// exported from a different source). Handle both non-ISO shapes explicitly:
// left to the native parser, a dash-separated day-first date silently gets
// misread as month-first whenever the day is <= 12, producing a
// wrong/future date instead of failing loudly.
export function parseSheetDate(value) {
  if (!value) return null;
  const str = value.toString().trim();

  const shortDate = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (shortDate) {
    const [, m, d, y] = shortDate;
    const year = y.length === 2 ? 2000 + Number(y) : Number(y);
    const date = new Date(Date.UTC(year, Number(m) - 1, Number(d)));
    return Number.isNaN(date.getTime()) ? null : date;
  }

  const dashDate = str.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (dashDate) {
    const [, d, m, y] = dashDate;
    const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
    return Number.isNaN(date.getTime()) ? null : date;
  }

  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export const FIELD_MATCHERS = {
  createdTime: [/created_time/i],
  campaign: [/campaign_name/i],
  purchaseTimeline: [/when_are_you_planning_to_purchase/i],
  exchangePlan: [/any_plan_to_exchange/i],
  showroom: [/showroom|preferred.*location/i],
};

// "within_1_month" -> "Within 1 Month"
export function prettify(value) {
  if (!value) return "";
  return value
    .toString()
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

const MODEL_COLORS = {
  A6: { bg: "#eef2ff", text: "#4338ca" },
  Q3: { bg: "#ecfdf5", text: "#047857" },
  Q5: { bg: "#fff7ed", text: "#c2410c" },
  Q7: { bg: "#fef2f2", text: "#b91c1c" },
  SQ8: { bg: "#f5f3ff", text: "#6d28d9" },
  "Master Leads": { bg: "#f0fdfa", text: "#0f766e" },
  Service: { bg: "#f8fafc", text: "#475569" },
  Other: { bg: "#f8fafc", text: "#64748b" },
};

// The known canonical models — shared with any UI that lets someone pick a
// model directly (e.g. the super-admin lead-edit form), so a manual edit
// can't introduce a value canonicalModelFor() would never itself produce.
export const CANONICAL_MODELS = Object.keys(MODEL_COLORS);

// The sheet has 20+ tabs (A6, Q3, Q5, Q7, SQ8, plus per-campaign variants
// like "Q5 jun", "q5 jun 26", "Q5Remareting jun") that all represent the same
// handful of real models. This folds any tab name down to one of a small,
// stable set of canonical categories for filtering/charting/reporting —
// hardcoded against the tab names seen so far; update if new tabs show up
// that don't match any of these substrings (falls through to "Other").
export function canonicalModelFor(tabName) {
  if (!tabName) return "Other";
  const t = tabName.toLowerCase();
  if (t.includes("master")) return "Master Leads";
  if (t.includes("premonsoon") || t.includes("service")) return "Service";
  if (t.includes("sq8")) return "SQ8";
  if (t.includes("q3")) return "Q3";
  if (t.includes("q5")) return "Q5";
  if (t.includes("q7")) return "Q7";
  if (t.includes("a6")) return "A6";
  return "Other";
}

// Consistent color per model — a known palette for the usual Audi models,
// falling back to a hash-derived hue so any new/unexpected tab still gets a
// stable (not random-per-render) color instead of all looking the same gray.
export function modelColor(model) {
  if (MODEL_COLORS[model]) return MODEL_COLORS[model];
  let hash = 0;
  for (let i = 0; i < (model || "").length; i++) {
    hash = model.charCodeAt(i) + ((hash << 5) - hash);
  }
  const hue = Math.abs(hash) % 360;
  return { bg: `hsl(${hue}, 70%, 95%)`, text: `hsl(${hue}, 55%, 32%)` };
}

const AVATAR_COLORS = ["#3d5afe", "#12b76a", "#d48806", "#e5484d", "#6d28d9", "#0891b2"];

// Same idea for the name-avatar initials circle: stable color derived from the name.
export function avatarColor(name) {
  if (!name) return AVATAR_COLORS[0];
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

export function initials(name) {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  const first = parts[0]?.[0] || "";
  const last = parts.length > 1 ? parts[parts.length - 1][0] : "";
  return (first + last).toUpperCase();
}

// Keep in sync with models/Lead.js's LEAD_STATUSES — duplicated here because
// this file is imported by client components, which can't require() a
// Mongoose model.
export const LEAD_STATUSES = ["New", "Contacted", "Call Back", "Qualified", "Test Drive", "Booking", "Retail (Converted)", "Lost"];

// Colour follows meaning: blue/purple = moving forward, amber = needs a call
// back, teal/green = booking and sale, red = lost. `icon` names the stage
// glyph the Leads table's status tag shows (components/LeadsTable.js).
const STATUS_COLORS = {
  New: { bg: "#eaf1fd", text: "#2f6fe4", icon: "new" },
  Contacted: { bg: "#eef1f5", text: "#475569", icon: "contacted" },
  "Call Back": { bg: "#fdf3e3", text: "#b45309", icon: "callback" },
  Qualified: { bg: "#eeedfd", text: "#4f46e5", icon: "qualified" },
  "Test Drive": { bg: "#f3eefe", text: "#7c3aed", icon: "testdrive" },
  Booking: { bg: "#e3f4f1", text: "#0f766e", icon: "booking" },
  "Retail (Converted)": { bg: "#e5f5ea", text: "#15803d", icon: "won" },
  Lost: { bg: "#fbeaea", text: "#c2372f", icon: "lost" },
};

export function statusColor(status) {
  return STATUS_COLORS[status] || STATUS_COLORS.New;
}

// A company can override the global status list via Settings.statusOptions
// (see models/Settings.js) — empty/unset means "use the app-wide default."
export function effectiveStatuses(customList) {
  return Array.isArray(customList) && customList.length > 0 ? customList : LEAD_STATUSES;
}

// Keep in sync with models/Lead.js's BUCKETS — duplicated here for the same
// reason LEAD_STATUSES is above. Every lead starts "unassigned" (untriaged);
// "unassigned" and "lost" are both editable, "qualified"/"retail" are
// permanent locks. Filter dropdowns and the chart use the full 4; the
// bucket-change buttons in the lead modal use BUCKET_ACTIONS below instead,
// since "unassigned" is a starting state, never something a user explicitly
// picks — see REQUESTABLE_BUCKETS in pages/api/leads/[id]/bucket.js.
export const BUCKETS = ["unassigned", "qualified", "retail", "lost"];
export const BUCKET_ACTIONS = ["qualified", "retail", "lost"];

const BUCKET_LABELS = { unassigned: "Unassigned", qualified: "Qualified", retail: "Retail", lost: "Lost" };
export function prettyBucket(bucket) {
  return BUCKET_LABELS[bucket] || "Unassigned";
}

// Deliberately distinct from STATUS_COLORS above (bucket and status are
// independent axes — a lead can be Status: Follow-up + Bucket: Qualified at
// the same time, so their badges shouldn't look like the same kind of thing).
const BUCKET_COLORS = {
  unassigned: { bg: "#f1f5f9", text: "#475569" }, // still editable, untouched
  qualified: { bg: "#f5f3ff", text: "#6d28d9" }, // locked
  retail: { bg: "#f0fdfa", text: "#0f766e" }, // locked
  lost: { bg: "#fffbeb", text: "#b45309" }, // still editable, flagged
};
export function bucketColor(bucket) {
  return BUCKET_COLORS[bucket] || BUCKET_COLORS.unassigned;
}

// Saturated, side-by-side-safe colors for chart marks (pie slices, bars) —
// deliberately distinct from the pastel BUCKET_COLORS above, which are for
// text/pill badges where a label sits right next to the color and WCAG text
// contrast is what matters, not hue-differentiation between adjacent marks.
// Qualified/Retail/Lost reuse the same validated 8-hue categorical order as
// STATUS_CHART_COLORS (see the dataviz skill) — slots 1/2/3, the only three
// guaranteed to pass all-pairs CVD/normal-vision separation together.
// Unassigned is deliberately a plain neutral gray rather than a 4th
// differentiated hue (a 4th slot from that palette fails the all-pairs
// check) — it reads as "no value yet" by desaturation, the same convention
// this app already uses for "Not Filled" categories elsewhere.
const BUCKET_CHART_COLORS = {
  unassigned: "#94a3b8",
  qualified: "#2a78d6",
  retail: "#eb6834",
  lost: "#1baf7a",
};
export function bucketChartColor(bucket) {
  return BUCKET_CHART_COLORS[bucket] || BUCKET_CHART_COLORS.unassigned;
}

// Mongo's `{ field: null }` matching quirk also catches documents where the
// field doesn't exist at all — used here so leads created before the bucket
// field existed (schema default only applies to brand-new docs) still count
// as "unassigned" everywhere this filter is built. Shared by
// pages/api/leads.js and pages/api/leads/export.js so the two never drift
// out of sync.
export function bucketFilterValue(bucket) {
  return bucket === "unassigned" ? { $in: ["unassigned", null] } : bucket;
}

// Validated 8-slot categorical palette (see the dataviz skill), assigned to
// the 7 lead statuses in the palette's fixed slot order. Distinct from the
// pastel STATUS_COLORS above (used for badges/pills) — this is the chart
// series palette, shared by StatusPieChart and PipelineStats so the same
// status always maps to the same hue across both dashboard charts.
const STATUS_CHART_COLORS = {
  New: "#2a78d6",
  Contacted: "#008300",
  "Call Back": "#00acc1",
  Qualified: "#e87ba4",
  "Test Drive": "#eda100",
  Booking: "#1baf7a",
  "Retail (Converted)": "#eb6834",
  Lost: "#4a3aa7",
};

export function statusChartColor(status) {
  return STATUS_CHART_COLORS[status] || STATUS_CHART_COLORS.New;
}

// A lead's enquiry timeline for display: every submission this customer
// made for this model, oldest first, each tagged with its position. The
// lead document is the FIRST enquiry (that's the row it was created from);
// `lastEnquiryAt` and the last entry here are the most recent one — the
// "current" enquiry a rep should be acting on. Entries that point at the
// exact same sheet row are collapsed (an old overlapping-sync bug could
// record one row twice), so the count here is the true number of
// submissions. Falls back to the lead's own created date for leads that
// predate enquiryHistory.
export function enquiryTimeline(lead) {
  const raw = Array.isArray(lead?.enquiryHistory) && lead.enquiryHistory.length ? lead.enquiryHistory : [];
  const seen = new Set();
  const entries = [];
  for (const e of raw) {
    const key = `${e.model || ""}#${e.rowNumber ?? ""}#${e.date ? new Date(e.date).getTime() : ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({ model: e.model || lead.model || "", rowNumber: e.rowNumber, date: e.date, source: e.source || lead.source || "" });
  }
  if (entries.length === 0) {
    entries.push({ model: lead?.model || "", rowNumber: lead?.rowNumber, date: lead?.sheetCreatedAt || lead?.createdAt, source: lead?.source || "" });
  }
  entries.sort((a, b) => new Date(a.date || 0) - new Date(b.date || 0));
  return entries.map((e, i) => ({
    ...e,
    number: i + 1,
    total: entries.length,
    isFirst: i === 0,
    isLatest: i === entries.length - 1,
  }));
}

// A lead counts as high-urgency if its purchase-timeline answer suggests a
// near-term buy (used to build the "Hot Leads" view: urgent + not yet touched).
export function isUrgentTimeline(value) {
  if (!value) return false;
  return /within_(1_month|15_days|in_week|24_hours)|immediately|this_week|asap|as_soon_as_possible/i.test(
    value.toString()
  );
}

// The known showroom cities — shared between stats/reports (for grouping)
// and agent location assignment (so an agent's location can only ever be
// one of the values this same normalizer can actually produce).
export const SHOWROOM_LOCATIONS = ["Hyderabad", "Vijayawada", "Visakhapatnam"];

// Sheet columns spell "showroom"/"location" fields wildly differently per tab
// and sometimes hold a Google Maps link instead of a city name — normalize by
// looking for a known city name in the value rather than trusting its shape.
export function normalizeShowroom(value) {
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return null;
  const v = value.toLowerCase();
  if (v.includes("hyderabad")) return "Hyderabad";
  if (v.includes("vijayawada")) return "Vijayawada";
  if (v.includes("visakhapatnam") || v.includes("vizag")) return "Visakhapatnam";
  return "Other";
}

// A company whose real locations aren't Audi's showroom cities can set
// Settings.locationField to a raw sheet-data key — when set, that field's
// raw value is used verbatim (trimmed) instead of running it through
// normalizeShowroom()'s fixed 3-city classifier. Every company without one
// configured keeps today's exact normalizeShowroom() behavior.
// Not escaped — treated as a real regex source, same convention as
// lib/leadFields.js's own FIELD_MATCHERS, since one company can easily have
// several raw field names meaning the same thing across different lead
// forms (e.g. a plain "city" field on a manually-imported sheet vs.
// "preferred_service_location" / "which_..._location_is_convenient_for_you"
// on different Meta Lead Ad forms) — "city|location" catches all three.
export function resolveLocation(rawData, locationField) {
  if (locationField) {
    const raw = pickField(rawData, [new RegExp(locationField, "i")]);
    return raw ? String(raw).trim() : null;
  }
  return normalizeShowroom(pickField(rawData, FIELD_MATCHERS.showroom));
}

// A company can remap raw synced source values to its own vocabulary (e.g.
// a sheet's literal "Meta Ads" -> "Meta") via Settings.sourceMap — applied at
// ingest time so a company's Lead Source filter options actually match what
// gets stored. No match (or an empty/unset map) leaves the value unchanged.
export function applySourceMap(rawSource, sourceMap) {
  if (!rawSource || !Array.isArray(sourceMap) || sourceMap.length === 0) return rawSource;
  const lower = String(rawSource).trim().toLowerCase();
  const match = sourceMap.find((entry) => entry?.from && String(entry.from).trim().toLowerCase() === lower);
  return match ? match.to : rawSource;
}

// Classifies a lead's soonest pending follow-up into overdue/today/upcoming,
// matching the same bucketing FollowUpsCard uses for the dashboard summary.
// A lost lead (status Lost, or moved to the Lost bucket) isn't being chased,
// so its pending follow-ups don't count as overdue / due today / upcoming.
// They're kept, not deleted: reopening the lead brings them back.
export function isLostLead(lead) {
  return lead?.status === "Lost" || lead?.bucket === "lost";
}

export function nextFollowUp(lead) {
  if (isLostLead(lead)) return null;
  const pending = (lead.followUps || [])
    .filter((f) => !f.completed)
    .sort((a, b) => new Date(a.date) - new Date(b.date));
  if (!pending.length) return null;

  const date = new Date(pending[0].date);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const day = new Date(date);
  day.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);

  let status = "upcoming";
  if (day < today) status = "overdue";
  else if (day < tomorrow) status = "today";

  return { date, status };
}
