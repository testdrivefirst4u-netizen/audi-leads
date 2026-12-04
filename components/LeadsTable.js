import { useEffect, useMemo, useRef, useState } from "react";
import Skeleton from "react-loading-skeleton";
import LeadDetailModal from "./LeadDetailModal";
import LeadsBoard from "./LeadsBoard";
import { telHref, waHref } from "../lib/phone";
import { FaWhatsapp } from "react-icons/fa6";
import {
  pickField,
  prettify,
  modelColor,
  avatarColor,
  initials,
  nextFollowUp,
  LEAD_STATUSES,
  statusColor,
  SHOWROOM_LOCATIONS,
  BUCKETS,
  prettyBucket,
  bucketColor,
} from "../lib/leadFields";
import { WhatsAppIcon, SortIcon, FireIcon } from "./icons";
import SourceBadge from "./SourceBadge";

function formatDate(value) {
  if (!value) return "-";
  return new Date(value).toLocaleDateString();
}

function latestRemarkText(lead) {
  const remarks = lead.remarks || [];
  if (!remarks.length) return null;
  return remarks[remarks.length - 1].text;
}

function ModelBadge({ lead }) {
  const label = lead.canonicalModel || lead.model;
  if (!label) return <span>-</span>;
  const { bg, text } = modelColor(label);
  return (
    <span className="pill" style={{ background: bg, color: text }} title={lead.model !== label ? lead.model : undefined}>
      {label}
    </span>
  );
}

// Classification badge for duplicate detection — repeat enquiries take
// priority over the original new/existing-customer classification since
// it's the more actionable signal for a rep looking at the table.
function LeadTypeBadge({ lead }) {
  if ((lead.duplicateCount || 0) > 0) {
    return (
      <span className="pill bg-[#fffbeb] text-[#b45309]" title={`${lead.duplicateCount + 1} total enquiries for this model`}>
        🟡 Repeat Enquiry ({lead.duplicateCount + 1}x)
      </span>
    );
  }
  if (lead.leadType === "new_model_existing_customer") {
    return (
      <span className="pill bg-[#eff6ff] text-[#1d4ed8]" title="This customer already has a lead for a different model">
        🔵 New Model
      </span>
    );
  }
  return (
    <span className="pill bg-[#ecfdf5] text-[#047857]">🟢 New Lead</span>
  );
}

// The most recent submission for this customer+model — for a repeat
// enquirer this is the date a rep should treat as "current", not the
// original created date the lead document carries.
function LatestEnquiryCell({ lead }) {
  const repeats = lead.duplicateCount || 0;
  const latest = lead.lastEnquiryAt || lead.sheetCreatedAt;
  if (repeats === 0) return <span className="text-muted">{formatDate(latest)}</span>;
  return (
    <div>
      <div className="font-semibold text-[#b45309]" title="Most recent enquiry — the current one">
        ★ {formatDate(latest)}
      </div>
      <div className="hint m-0">{repeats + 1} enquiries · first {formatDate(lead.sheetCreatedAt)}</div>
    </div>
  );
}

// Facebook / Instagram badge for Meta Lead Ads leads (platform is set by
// the webhook pipeline); every other source renders as plain text.
export function SourceCell({ lead }) {
  const detail = lead.metaFormName ? ` · ${lead.metaFormName}` : lead.campaign ? ` · ${lead.campaign}` : "";
  return <SourceBadge source={lead.source} platform={lead.platform} title={`${lead.platform === "facebook" ? "Facebook Lead Ads" : lead.platform === "instagram" ? "Instagram Lead Ads" : lead.source || "Meta Ads"}${detail}`} />;
}

const NEW_LEAD_WINDOW_MS = 24 * 60 * 60 * 1000;
// Matches lib/untouched.js UNTOUCHED_ALERT_MS: an untouched lead older than this is flagged.
const WAITING_ALERT_MS = 2 * 60 * 60 * 1000;

function waitingFor(ms) {
  const h = Math.floor(ms / 3600000);
  if (h < 1) return `${Math.max(1, Math.floor(ms / 60000))}m`;
  if (h < 48) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

function NameCell({ lead }) {
  const isNew = lead.sheetCreatedAt && Date.now() - new Date(lead.sheetCreatedAt).getTime() < NEW_LEAD_WINDOW_MS;
  // untouched: still New, never called or noted — show how long it has waited
  const untouched = (lead.status || "New") === "New" && !(lead.calls || []).length && !(lead.remarks || []).length;
  const waited = untouched && lead.sheetCreatedAt ? Date.now() - new Date(lead.sheetCreatedAt).getTime() : 0;
  return (
    <div className="lead-name-cell">
      <div className="avatar-sm" style={{ background: avatarColor(lead.name) }}>
        {initials(lead.name)}
      </div>
      <span>{lead.name || "-"}</span>
      {isNew && <span className="pill pill-new">New</span>}
      {waited > 0 && (
        <span
          className={`pill text-[10.5px] ${waited > WAITING_ALERT_MS ? "bg-danger/10 text-danger" : "bg-[#eda100]/15 text-[#a16b00]"}`}
          title="Not called or noted yet"
        >
          waiting {waitingFor(waited)}
        </span>
      )}
    </div>
  );
}

function PhoneCell({ phone }) {
  if (!phone) return <span>-</span>;
  return (
    <span className="phone-cell">
      <a href={telHref(phone)} onClick={(e) => e.stopPropagation()} title="Call">
        {phone}
      </a>
      <a
        href={waHref(phone)}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        className="whatsapp-link"
        title="Chat on WhatsApp"
      >
        <FaWhatsapp className="text-green-500"/>
      </a>
    </span>
  );
}

function FollowUpBadge({ lead }) {
  const info = nextFollowUp(lead);
  if (!info) return <span className="hint">-</span>;
  const label = info.date.toLocaleDateString();
  return <span className={`pill followup-${info.status}`}>{label}</span>;
}

// One stroke glyph per pipeline stage; a company's own custom statuses (see
// effectiveStatuses) fall back to a plain dot.
const STATUS_ICON_PATHS = {
  new: "M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6",
  contacted: "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2",
  callback: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4l3 2",
  qualified: "m5 12 4.5 4.5L19 7",
  testdrive: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM12 4v6M5.5 16l4.8-2.8M18.5 16l-4.8-2.8",
  booking: "M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM9 8h6M9 12h6M9 16h3",
  won: "M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 20h8",
  lost: "M7 7l10 10M17 7 7 17",
  dot: "M12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
};

// Split tag: a solid block in the status colour carrying the stage icon,
// joined to a tinted label — the column reps scan most, so it reads first.
function StatusBadge({ status }) {
  const { bg, text, icon } = statusColor(status);
  return (
    <span className="inline-flex items-stretch overflow-hidden whitespace-nowrap rounded-lg text-[12.5px] font-semibold" style={{ border: `1px solid ${bg}` }}>
      <span className="inline-flex items-center px-[7px]" style={{ background: text, color: "#fff" }} aria-hidden="true">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d={STATUS_ICON_PATHS[icon] || STATUS_ICON_PATHS.dot} />
        </svg>
      </span>
      <span className="px-2.5 py-1" style={{ background: bg, color: text }}>
        {status || "New"}
      </span>
    </span>
  );
}

function BucketBadge({ lead }) {
  const bucket = lead.bucket || "unassigned";
  const { bg, text } = bucketColor(bucket);
  const locked = lead.bucketLocked === true;
  return (
    <span className="pill" style={{ background: bg, color: text, fontWeight: locked ? 700 : 500 }}>
      {locked ? "🔒 " : ""}
      {prettyBucket(bucket)}
    </span>
  );
}

function AgentCell({ lead, agents, role, readOnly, onReassign }) {
  if (role !== "admin" || readOnly) {
    return <span className="text-muted">{lead.assignedTo?.name || "Unassigned"}</span>;
  }
  return (
    <select
      value={lead.assignedTo?._id || ""}
      onChange={(e) => onReassign(lead._id, e.target.value)}
      onClick={(e) => e.stopPropagation()}
      className="text-[13px]"
    >
      <option value="">Unassigned</option>
      {agents.map((a) => (
        <option key={a._id} value={a._id}>
          {a.name}
        </option>
      ))}
    </select>
  );
}

function SortableHeader({ label, field, sortBy, sortDir, onSort }) {
  const active = sortBy === field;
  return (
    <th className="sortable-th" onClick={() => onSort(field)}>
      <span className="sortable-th-inner">
        {label}
        <SortIcon direction={active ? sortDir : null} />
      </span>
    </th>
  );
}

export default function LeadsTable({
  leads,
  loading,
  search,
  onSearchChange,
  model,
  onModelChange,
  models,
  status,
  onStatusChange,
  statuses,
  locations,
  agentFilter,
  onAgentFilterChange,
  locationFilter,
  onLocationFilterChange,
  sourceFilter,
  onSourceFilterChange,
  channelFilter,
  onChannelFilterChange,
  campaignFilter,
  onCampaignFilterChange,
  platformFilter,
  onPlatformFilterChange,
  formFilter,
  onFormFilterChange,
  adFilter,
  onAdFilterChange,
  forms,
  ads,
  platforms,
  bucketFilter,
  onBucketFilterChange,
  sources,
  channels,
  campaigns,
  followUpFilter,
  onFollowUpFilterChange,
  followUpTabs,
  leadFieldColumns,
  agents,
  role,
  readOnly,
  onReassign,
  hotOnly,
  onHotOnlyChange,
  untouchedOnly,
  onUntouchedOnlyChange,
  sortBy,
  sortDir,
  onSortChange,
  page,
  totalPages,
  total,
  pageSize,
  pageSizeOptions,
  onPageSizeChange,
  onPageChange,
  exportPreset,
  onExportPresetChange,
  customRange,
  onCustomRangeChange,
  onExport,
  exporting,
  onLeadUpdated,
  onLeadDeleted,
  canManageLead,
  manageCompanyId,
  onBulkAssign,
  onSelectAllMatching,
  autoOpenLeadId,
  loadBoardColumn,
  boardFilterKey,
}) {
  const [selected, setSelected] = useState(null);

  // Table or Board (components/LeadsBoard.js) — remembered per browser.
  const [view, setView] = useState("table");
  useEffect(() => {
    try {
      if (localStorage.getItem("broaddcast:leads-view") === "board") setView("board");
    } catch {}
  }, []);
  function chooseView(next) {
    setView(next);
    try {
      localStorage.setItem("broaddcast:leads-view", next);
    } catch {}
  }

  // Opened from the top bar search (/leads?q=…&open=<id>): show that lead's
  // details as soon as it appears in the list — once per id.
  const autoOpenedRef = useRef(null);
  useEffect(() => {
    if (!autoOpenLeadId || autoOpenedRef.current === autoOpenLeadId) return;
    const match = leads.find((l) => String(l._id) === String(autoOpenLeadId));
    if (match) {
      autoOpenedRef.current = autoOpenLeadId;
      setSelected(match);
    }
  }, [autoOpenLeadId, leads]);

  // Bulk assignment — checkbox selection lives here (ids only), the write
  // itself is the page's onBulkAssign. Selection is per current page; the
  // "Select all N matching" link extends it to every lead behind the
  // current filters via onSelectAllMatching.
  const canBulkAssign = Boolean(onBulkAssign) && role === "admin" && !readOnly;
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [bulkAgentId, setBulkAgentId] = useState("");
  const [bulkAssigning, setBulkAssigning] = useState(false);
  const [selectingAll, setSelectingAll] = useState(false);
  const [allMatchingTotal, setAllMatchingTotal] = useState(0); // >0 once "select all matching" was used
  const pageIds = useMemo(() => leads.map((l) => l._id), [leads]);
  const allOnPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id));
  const someOnPageSelected = pageIds.some((id) => selectedIds.has(id));

  // A selection made from "select all matching" survives paging; a plain
  // per-page selection is dropped when the filters change the visible set
  // enough that none of it is on screen — otherwise a stale count would sit
  // in the bar with nothing checked.
  useEffect(() => {
    if (allMatchingTotal > 0) return;
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const onScreen = [...prev].filter((id) => pageIds.includes(id));
      return onScreen.length === prev.size ? prev : new Set(onScreen);
    });
  }, [pageIds, allMatchingTotal]);

  function toggleOne(id) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setAllMatchingTotal(0);
  }

  function togglePage() {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) pageIds.forEach((id) => next.delete(id));
      else pageIds.forEach((id) => next.add(id));
      return next;
    });
    setAllMatchingTotal(0);
  }

  function clearSelection() {
    setSelectedIds(new Set());
    setAllMatchingTotal(0);
  }

  async function selectAllMatching() {
    if (!onSelectAllMatching) return;
    setSelectingAll(true);
    try {
      const { ids, total: matching } = await onSelectAllMatching();
      setSelectedIds(new Set(ids));
      setAllMatchingTotal(matching);
    } finally {
      setSelectingAll(false);
    }
  }

  async function runBulkAssign() {
    if (selectedIds.size === 0 || !bulkAgentId) return;
    setBulkAssigning(true);
    try {
      const ok = await onBulkAssign([...selectedIds], bulkAgentId === "__unassign__" ? null : bulkAgentId);
      if (ok) clearSelection();
    } finally {
      setBulkAssigning(false);
    }
  }

  // Compiled once per leadFieldColumns change, not per cell render — each
  // column's `matchers` are regex source strings (see models/Settings.js).
  const compiledFieldColumns = useMemo(
    () => (leadFieldColumns || []).map((c) => ({ ...c, patterns: (c.matchers || []).map((m) => new RegExp(m, "i")) })),
    [leadFieldColumns]
  );

  async function handleReassign(leadId, agentId) {
    const updated = await onReassign(leadId, agentId);
    if (updated && selected?._id === leadId) setSelected(updated);
  }

  function handleUpdated(updatedLead) {
    setSelected(updatedLead);
    onLeadUpdated?.(updatedLead);
  }

  function handleDeleted(leadId) {
    setSelected(null);
    onLeadDeleted?.(leadId);
  }

  const firstRow = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const lastRow = Math.min(page * pageSize, total);

  const followUpTabList = [
    { key: "", label: "All Leads", count: total },
    { key: "overdue", label: "Overdue", count: followUpTabs?.overdue || 0 },
    { key: "today", label: "Due Today", count: followUpTabs?.today || 0 },
    { key: "upcoming", label: "Upcoming", count: followUpTabs?.upcoming || 0 },
    { key: "completed", label: "Completed", count: followUpTabs?.completed || 0 },
  ];

  return (
    <div className="panel">
      <div className="panel-header">
        <h2>Leads ({total})</h2>
        <div className="chart-view-toggle ml-auto mr-3" role="tablist" aria-label="Leads view">
          {[
            ["table", "Table"],
            ["board", "Board"],
          ].map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={view === key} className={view === key ? "is-active" : ""} onClick={() => chooseView(key)}>
              {label}
            </button>
          ))}
        </div>
        <input
          className="search-input"
          placeholder="Search name, phone, email..."
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
        />
      </div>

      {onFollowUpFilterChange && (
        <div className="flex flex-wrap gap-2 px-5 pt-4">
          {followUpTabList.map((tab) => {
            const active = (followUpFilter || "") === tab.key;
            return (
              <button
                key={tab.key || "all"}
                type="button"
                onClick={() => onFollowUpFilterChange(tab.key)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[13px] font-semibold transition-colors ${
                  active
                    ? "bg-accent text-white border-accent"
                    : "bg-card text-ink border-border hover:border-accent/50"
                }`}
              >
                {tab.label}
                <span
                  className={`inline-flex items-center justify-center rounded-full px-1.5 min-w-[20px] text-[11px] font-bold ${
                    active ? "bg-white/20 text-white" : "bg-bg text-muted"
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <div className="table-toolbar">
        <div className="toolbar-group">
          <label className="toolbar-label">Model</label>
          <select value={model} onChange={(e) => onModelChange(e.target.value)}>
            <option value="">All models</option>
            {models.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>

        <div className="toolbar-group">
          <label className="toolbar-label">Status</label>
          <select value={status} onChange={(e) => onStatusChange(e.target.value)}>
            <option value="">All statuses</option>
            {(statuses && statuses.length > 0 ? statuses : LEAD_STATUSES).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        <div className="toolbar-group">
          <label className="toolbar-label">Bucket</label>
          <select value={bucketFilter} onChange={(e) => onBucketFilterChange(e.target.value)}>
            <option value="">All buckets</option>
            {BUCKETS.map((b) => (
              <option key={b} value={b}>
                {prettyBucket(b)}
              </option>
            ))}
          </select>
        </div>

        {role === "admin" && (
          <div className="toolbar-group">
            <label className="toolbar-label">Agent</label>
            <select value={agentFilter} onChange={(e) => onAgentFilterChange(e.target.value)}>
              <option value="">All agents</option>
              <option value="unassigned">Unassigned</option>
              {agents.map((a) => (
                <option key={a._id} value={a._id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="toolbar-group">
          <label className="toolbar-label">Location</label>
          <select value={locationFilter} onChange={(e) => onLocationFilterChange(e.target.value)}>
            <option value="">All locations</option>
            {locations && locations.length > 0 ? (
              // A company with its own Settings.locationField gets its real,
              // dynamically-discovered location values instead of Audi's
              // hardcoded showroom cities.
              locations.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))
            ) : (
              <>
                {SHOWROOM_LOCATIONS.map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
                <option value="Other">Other</option>
                <option value="unfilled">Not Filled</option>
              </>
            )}
          </select>
        </div>

        <div className="toolbar-group">
          <label className="toolbar-label">Source</label>
          <select value={sourceFilter} onChange={(e) => onSourceFilterChange(e.target.value)}>
            <option value="">All sources</option>
            {sources.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        {channels?.length > 0 && (
          <div className="toolbar-group">
            <label className="toolbar-label">Channel</label>
            <select value={channelFilter} onChange={(e) => onChannelFilterChange(e.target.value)}>
              <option value="">All channels</option>
              {channels.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        )}

        {platforms?.length > 0 && (
          <div className="toolbar-group">
            <label className="toolbar-label">Platform</label>
            <select value={platformFilter || ""} onChange={(e) => onPlatformFilterChange?.(e.target.value)}>
              <option value="">All leads</option>
              {platforms.includes("facebook") && <option value="facebook">Facebook</option>}
              {platforms.includes("instagram") && <option value="instagram">Instagram</option>}
              <option value="other">Other sources</option>
            </select>
          </div>
        )}
        {forms?.length > 0 && (
          <div className="toolbar-group">
            <label className="toolbar-label">Form</label>
            <select value={formFilter || ""} onChange={(e) => onFormFilterChange?.(e.target.value)}>
              <option value="">All forms</option>
              {forms.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </div>
        )}
        {ads?.length > 0 && (
          <div className="toolbar-group">
            <label className="toolbar-label">Ad</label>
            <select value={adFilter || ""} onChange={(e) => onAdFilterChange?.(e.target.value)}>
              <option value="">All ads</option>
              {ads.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </div>
        )}
        {campaigns?.length > 0 && (
          <div className="toolbar-group">
            <label className="toolbar-label">Campaign</label>
            <select value={campaignFilter} onChange={(e) => onCampaignFilterChange(e.target.value)}>
              <option value="">All campaigns</option>
              {campaigns.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="toolbar-group">
          <label className="toolbar-label">Created Date</label>
          <select value={exportPreset} onChange={(e) => onExportPresetChange(e.target.value)}>
            <option value="all">All time</option>
            <option value="today">Today</option>
            <option value="yesterday">Yesterday</option>
            <option value="1m">Last 1 month</option>
            <option value="2m">Last 2 months</option>
            <option value="3m">Last 3 months</option>
            <option value="custom">Custom range</option>
          </select>
        </div>

        {exportPreset === "custom" && (
          <>
            <div className="toolbar-group">
              <label className="toolbar-label">From</label>
              <input
                type="date"
                value={customRange.from}
                onChange={(e) => onCustomRangeChange({ ...customRange, from: e.target.value })}
              />
            </div>

            <div className="toolbar-group">
              <label className="toolbar-label">To</label>
              <input
                type="date"
                value={customRange.to}
                onChange={(e) => onCustomRangeChange({ ...customRange, to: e.target.value })}
              />
            </div>
          </>
        )}

        <button
          className={`btn-sm btn-hot ${hotOnly ? "active" : ""}`}
          onClick={() => onHotOnlyChange(!hotOnly)}
          title="Urgent leads with no calls or remarks yet"
        >
          <FireIcon /> Hot Leads
        </button>

        {onUntouchedOnlyChange && (
          <button
            className={`btn-sm ${untouchedOnly ? "border-danger text-danger bg-danger/5" : ""}`}
            onClick={() => onUntouchedOnlyChange(!untouchedOnly)}
            title="New leads nobody has called or noted yet"
            aria-pressed={!!untouchedOnly}
          >
            Untouched
          </button>
        )}

        <button className="btn-sm btn-export" onClick={onExport} disabled={exporting}>
          {exporting ? "Exporting..." : "Export to Excel"}
        </button>
      </div>

      {loading ? (
        <div className="p-5">
          <Skeleton count={8} height={36} className="mb-2" />
        </div>
      ) : leads.length === 0 ? (
        <div className="empty-state">
          {hotOnly ? "No hot leads right now." : untouchedOnly ? "Every lead has been called or noted. Nice work." : "No leads yet. Configure your Google Sheet in Settings."}
        </div>
      ) : (
        <>
          {canBulkAssign && (
            <div
              className={`mx-5 mb-3 flex flex-wrap items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-[13px] ${
                selectedIds.size > 0 ? "border-accent/40 bg-accent-soft" : "border-border bg-bg"
              }`}
            >
              <label className="flex items-center gap-2 cursor-pointer font-semibold">
                <input
                  type="checkbox"
                  checked={allOnPageSelected}
                  ref={(el) => el && (el.indeterminate = !allOnPageSelected && someOnPageSelected)}
                  onChange={togglePage}
                />
                {selectedIds.size === 0
                  ? "Select all on this page"
                  : allMatchingTotal > 0
                  ? `All ${selectedIds.size} matching leads selected`
                  : `${selectedIds.size} selected`}
              </label>
              {onSelectAllMatching && allOnPageSelected && allMatchingTotal === 0 && total > pageIds.length && (
                <button type="button" className="text-accent font-semibold underline-offset-2 hover:underline" onClick={selectAllMatching} disabled={selectingAll}>
                  {selectingAll ? "Selecting…" : `Select all ${total} matching leads`}
                </button>
              )}
              {selectedIds.size > 0 && (
                <>
                  <span className="text-muted">·</span>
                  <span className="toolbar-label m-0">Assign to</span>
                  <select value={bulkAgentId} onChange={(e) => setBulkAgentId(e.target.value)} className="text-[13px]" style={{ minWidth: 180 }}>
                    <option value="">Choose an agent…</option>
                    {agents.map((a) => (
                      <option key={a._id} value={a._id}>
                        {a.name}
                      </option>
                    ))}
                    <option value="__unassign__">— Unassign (remove agent)</option>
                  </select>
                  {agents.length === 0 && <span className="hint m-0">No active agents yet — add one on the Agents page.</span>}
                  <button type="button" className="btn-sm btn-export" onClick={runBulkAssign} disabled={bulkAssigning || !bulkAgentId}>
                    {bulkAssigning
                      ? "Assigning…"
                      : bulkAgentId === "__unassign__"
                      ? `Unassign ${selectedIds.size} lead${selectedIds.size === 1 ? "" : "s"}`
                      : `Assign ${selectedIds.size} lead${selectedIds.size === 1 ? "" : "s"}`}
                  </button>
                  <button type="button" className="btn-sm" onClick={clearSelection} disabled={bulkAssigning}>
                    Clear
                  </button>
                </>
              )}
            </div>
          )}

          {/* Mobile card list — the 17-column table below is unusable on a
              phone even with the sticky action column, so small screens get
              a stacked card per lead instead (tap anywhere to open). */}
          {view === "board" && (
            <LeadsBoard
              leads={leads}
              statuses={statuses}
              readOnly={readOnly}
              manageCompanyId={manageCompanyId}
              onOpen={setSelected}
              onMoved={(lead) => onLeadUpdated?.(lead)}
              loadColumn={loadBoardColumn}
              filterKey={boardFilterKey}
            />
          )}

          <div className={`sm:hidden flex flex-col gap-2.5 px-4 pb-3 ${view === "board" ? "!hidden" : ""}`}>
            {leads.map((lead) => {
              const remark = latestRemarkText(lead);
              return (
                <div
                  key={lead._id}
                  onClick={() => setSelected(lead)}
                  className="rounded-xl border border-border bg-card p-3.5 cursor-pointer active:bg-bg transition-colors"
                >
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {canBulkAssign && (
                        <input
                          type="checkbox"
                          checked={selectedIds.has(lead._id)}
                          onChange={() => toggleOne(lead._id)}
                          onClick={(e) => e.stopPropagation()}
                        />
                      )}
                      <NameCell lead={lead} />
                    </div>
                    <StatusBadge status={lead.status} />
                  </div>
                  <div className="flex flex-wrap items-center gap-2 mb-2">
                    <ModelBadge lead={lead} />
                    <SourceCell lead={lead} />
                    <LeadTypeBadge lead={lead} />
                    <BucketBadge lead={lead} />
                  </div>
                  <div onClick={(e) => e.stopPropagation()} className="mb-2">
                    <PhoneCell phone={lead.phone} />
                  </div>
                  {remark && <div className="mb-2 text-xs remark-cell text-muted">{remark}</div>}
                  {(lead.duplicateCount || 0) > 0 && (
                    <div className="mb-2 text-xs">
                      <LatestEnquiryCell lead={lead} />
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2 pt-2 text-xs border-t border-border">
                    <span onClick={(e) => e.stopPropagation()}>
                      <AgentCell lead={lead} agents={agents} role={role} readOnly={readOnly} onReassign={handleReassign} />
                    </span>
                    <FollowUpBadge lead={lead} />
                  </div>
                </div>
              );
            })}
          </div>

          <div className={`hidden table-scroll ${view === "board" ? "" : "sm:block"}`}>
            <table>
              <thead>
                <tr>
                  {canBulkAssign && (
                    <th style={{ width: 36 }}>
                      <input
                        type="checkbox"
                        checked={allOnPageSelected}
                        ref={(el) => el && (el.indeterminate = !allOnPageSelected && someOnPageSelected)}
                        onChange={togglePage}
                        title="Select all on this page"
                      />
                    </th>
                  )}
                  <th>#</th>
                  <SortableHeader label="Model" field="canonicalModel" sortBy={sortBy} sortDir={sortDir} onSort={onSortChange} />
                  <th
                    className="sortable-th sticky left-0 z-[1] bg-[#fafbfd]"
                    onClick={() => onSortChange("name")}
                  >
                    <span className="sortable-th-inner">
                      Name
                      <SortIcon direction={sortBy === "name" ? sortDir : null} />
                    </span>
                  </th>
                  <SortableHeader label="Status" field="status" sortBy={sortBy} sortDir={sortDir} onSort={onSortChange} />
                  <th>Source</th>
                  <th>Agent</th>
                  <th>Phone</th>
                  <th>Email</th>
                  <th>Type</th>
                  <th>Bucket</th>
                  <th>Calls</th>
                  {compiledFieldColumns.map((col) => (
                    <th key={col.key}>{col.label}</th>
                  ))}
                  <th>Latest Remark</th>
                  <th>Next Follow-up</th>
                  <SortableHeader label="Created" field="sheetCreatedAt" sortBy={sortBy} sortDir={sortDir} onSort={onSortChange} />
                  <SortableHeader label="Latest Enquiry" field="lastEnquiryAt" sortBy={sortBy} sortDir={sortDir} onSort={onSortChange} />
                  <th className="sticky right-0 z-[1] bg-[#fafbfd]"></th>
                </tr>
              </thead>
              <tbody>
                {leads.map((lead, index) => {
                  const remark = latestRemarkText(lead);
                  return (
                    <tr
                      key={lead._id}
                      onClick={() => setSelected(lead)}
                      className={`transition-colors cursor-pointer hover:bg-bg ${selectedIds.has(lead._id) ? "bg-accent-soft" : ""}`}
                    >
                      {canBulkAssign && (
                        <td onClick={(e) => e.stopPropagation()}>
                          <input type="checkbox" checked={selectedIds.has(lead._id)} onChange={() => toggleOne(lead._id)} />
                        </td>
                      )}
                      <td className="text-muted">{(page - 1) * pageSize + index + 1}</td>
                      <td>
                        <ModelBadge lead={lead} />
                      </td>
                      <td className="sticky left-0 z-[1] bg-card">
                        <NameCell lead={lead} />
                      </td>
                      <td>
                        <StatusBadge status={lead.status} />
                      </td>
                      <td className="text-muted">
                        <SourceCell lead={lead} />
                      </td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <AgentCell lead={lead} agents={agents} role={role} readOnly={readOnly} onReassign={handleReassign} />
                      </td>
                      <td>
                        <PhoneCell phone={lead.phone} />
                      </td>
                      <td className="text-muted">{lead.email || "-"}</td>
                      <td>
                        <LeadTypeBadge lead={lead} />
                      </td>
                      <td>
                        <BucketBadge lead={lead} />
                      </td>
                      <td className="text-muted">{(lead.calls || []).length}</td>
                      {compiledFieldColumns.map((col) => (
                        <td key={col.key}>{prettify(pickField(lead.data, col.patterns)) || "-"}</td>
                      ))}
                      <td className="remark-cell" title={remark || ""}>
                        {remark || <span className="hint">-</span>}
                      </td>
                      <td>
                        <FollowUpBadge lead={lead} />
                      </td>
                      <td className="text-muted">{formatDate(lead.sheetCreatedAt)}</td>
                      <td>
                        <LatestEnquiryCell lead={lead} />
                      </td>
                      <td className="sticky right-0 z-[1] bg-card" onClick={(e) => e.stopPropagation()}>
                        <button className="btn-sm" onClick={() => setSelected(lead)}>
                          {readOnly ? "View" : "Manage"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="pagination">
            <span className="hint flex items-center gap-2">
              {firstRow}-{lastRow} of {total}
              {onPageSizeChange && (
                <>
                  <span className="text-muted">·</span>
                  <label className="flex items-center gap-1.5">
                    Rows
                    <select value={pageSize} onChange={(e) => onPageSizeChange(Number(e.target.value))} className="text-[12px] py-1">
                      {(pageSizeOptions || [20, 50, 100, 200]).map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}
            </span>
            <div className="pagination-controls">
              <button className="btn-sm" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
                Prev
              </button>
              <span className="hint">
                Page {page} of {totalPages}
              </span>
              <button className="btn-sm" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)}>
                Next
              </button>
            </div>
          </div>
        </>
      )}

      {selected && (
        <LeadDetailModal
          lead={selected}
          onClose={() => setSelected(null)}
          onUpdated={handleUpdated}
          onDeleted={handleDeleted}
          agents={agents}
          role={role}
          readOnly={readOnly}
          onReassign={handleReassign}
          canManageLead={canManageLead}
          manageCompanyId={manageCompanyId}
          leadFieldColumns={leadFieldColumns}
          statuses={statuses}
        />
      )}
    </div>
  );
}
