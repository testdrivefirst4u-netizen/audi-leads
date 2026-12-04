import { useEffect, useState, useCallback } from "react";
import Layout from "../components/Layout";
import LeadsTable from "../components/LeadsTable";
import CompanySwitcher from "../components/CompanySwitcher";
import { useToast } from "../components/ToastProvider";
import { getSessionFromCookieHeader } from "../lib/auth";
import { getCompanyBranding } from "../lib/companyBranding";
import { apiFetch } from "../lib/apiFetch";

// Polls our own database only (never Google Sheets directly). The sync
// itself only runs once a day on Vercel (vercel.json), so a new lead can't
// actually appear faster than that regardless of poll speed — 20s keeps the
// page feeling current without re-running this endpoint's queries 7x more
// often than the data can change.
const POLL_INTERVAL_MS = 20000;
// Rows per page: 100 by default, changeable from the table footer (20 / 50
// / 100 / 200 — the API caps at 200) and remembered per browser.
const PAGE_SIZE_OPTIONS = [20, 50, 100, 200];
const DEFAULT_PAGE_SIZE = 100;
const PAGE_SIZE_STORAGE_KEY = "broaddcast:leads-page-size";

export async function getServerSideProps(context) {
  const session = getSessionFromCookieHeader(context.req.headers.cookie);
  if (!session) return { redirect: { destination: "/login", permanent: false } };
  // Super admin isn't redirected away anymore — they get a company-picker-
  // driven view of this same page (see CompanySwitcher) and can work the
  // chosen company's leads exactly as its admin would.
  if (session.role === "super_admin") {
    return { props: { username: session.username, role: "super_admin", initialHot: false, initialUntouched: context.query.untouched === "true", initialSearch: context.query.q || "", initialOpenLeadId: context.query.open || null } };
  }
  const branding = await getCompanyBranding(session.companyId);
  return {
    props: {
      username: session.username,
      role: session.role || "admin",
      initialHot: context.query.hot === "true",
      initialUntouched: context.query.untouched === "true",
      initialSearch: context.query.q || "",
      // set by the top bar search: open this lead's details once it's in the list
      initialOpenLeadId: context.query.open || null,
      ...branding,
    },
  };
}

// Turns an export date-range preset into concrete from/to date strings.
function resolveExportRange(preset, custom) {
  if (preset === "custom") return { from: custom.from, to: custom.to };
  if (preset === "all") return { from: "", to: "" };
  if (preset === "today") {
    const today = new Date().toISOString().slice(0, 10);
    return { from: today, to: today };
  }
  if (preset === "yesterday") {
    const y = new Date();
    y.setDate(y.getDate() - 1);
    const yesterday = y.toISOString().slice(0, 10);
    return { from: yesterday, to: yesterday };
  }

  const months = { "1m": 1, "2m": 2, "3m": 3 }[preset] || 1;
  const to = new Date();
  const from = new Date();
  from.setMonth(from.getMonth() - months);

  const toISODate = (d) => d.toISOString().slice(0, 10);
  return { from: toISODate(from), to: toISODate(to) };
}

export default function LeadsPage({ username, role, initialHot, initialUntouched, initialSearch, initialOpenLeadId, companyName, companyLogoUrl, companyBrandColor }) {
  const toast = useToast();
  const isSuperAdminView = role === "super_admin";
  const [viewCompanyId, setViewCompanyId] = useState("");
  const [leads, setLeads] = useState([]);
  const [search, setSearch] = useState(initialSearch || "");
  const [model, setModel] = useState("");
  const [status, setStatus] = useState("");
  const [agentFilter, setAgentFilter] = useState("");
  const [locationFilter, setLocationFilter] = useState("");
  const [sourceFilter, setSourceFilter] = useState("");
  const [channelFilter, setChannelFilter] = useState("");
  const [campaignFilter, setCampaignFilter] = useState("");
  const [platformFilter, setPlatformFilter] = useState("");
  const [formFilter, setFormFilter] = useState("");
  const [adFilter, setAdFilter] = useState("");
  const [forms, setForms] = useState([]);
  const [ads, setAds] = useState([]);
  const [platforms, setPlatforms] = useState([]);
  const [bucketFilter, setBucketFilter] = useState("");
  const [followUpFilter, setFollowUpFilter] = useState("");
  const [followUpTabs, setFollowUpTabs] = useState({ overdue: 0, today: 0, upcoming: 0, completed: 0 });
  const [hotOnly, setHotOnly] = useState(!!initialHot);
  const [untouchedOnly, setUntouchedOnly] = useState(!!initialUntouched);
  const [sortBy, setSortBy] = useState("sheetCreatedAt");
  const [sortDir, setSortDir] = useState("desc");
  const [models, setModels] = useState([]);
  const [sources, setSources] = useState([]);
  const [channels, setChannels] = useState([]);
  const [campaigns, setCampaigns] = useState([]);
  const [statuses, setStatuses] = useState([]);
  const [locations, setLocations] = useState([]);
  const [leadFieldColumns, setLeadFieldColumns] = useState([]);
  const [agents, setAgents] = useState([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  useEffect(() => {
    try {
      const saved = Number(window.localStorage.getItem(PAGE_SIZE_STORAGE_KEY));
      if (PAGE_SIZE_OPTIONS.includes(saved)) setPageSize(saved);
    } catch {
      /* private mode etc. — keep the default */
    }
  }, []);
  function handlePageSizeChange(size) {
    setPageSize(size);
    setPage(1);
    try {
      window.localStorage.setItem(PAGE_SIZE_STORAGE_KEY, String(size));
    } catch {
      /* ignore */
    }
  }
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [exportPreset, setExportPreset] = useState("all");
  const [customRange, setCustomRange] = useState({ from: "", to: "" });
  const [exporting, setExporting] = useState(false);
  const [loading, setLoading] = useState(true);

  // The Leads API query for a set of filters — shared by the table's fetch
  // and the Board view's per-column fetch (loadBoardColumn below).
  const leadsParams = useCallback(
    (filters) => {
      const { from, to } = resolveExportRange(filters.datePreset, filters.customRange);
      const params = new URLSearchParams({
        search: filters.search || "",
        model: filters.model || "",
        status: filters.status || "",
        agent: filters.agentFilter || "",
        location: filters.locationFilter || "",
        source: filters.sourceFilter || "",
        channel: filters.channelFilter || "",
        campaign: filters.campaignFilter || "",
        platform: filters.platformFilter || "",
        form: filters.formFilter || "",
        ad: filters.adFilter || "",
        bucket: filters.bucketFilter || "",
        followUpFilter: filters.followUpFilter || "",
        hot: filters.hotOnly ? "true" : "",
        untouched: filters.untouchedOnly ? "true" : "",
        from: from || "",
        to: to || "",
        sortBy: filters.sortBy || "updatedAt",
        sortDir: filters.sortDir || "desc",
        page: String(filters.page || 1),
        pageSize: String(filters.pageSize || DEFAULT_PAGE_SIZE),
      });
      if (isSuperAdminView) params.set("companyId", filters.viewCompanyId);
      return params;
    },
    [isSuperAdminView]
  );

  const fetchLeads = useCallback(
    (filters) => {
      if (isSuperAdminView && !filters.viewCompanyId) return Promise.resolve();
      const params = leadsParams(filters);
      return apiFetch(`/api/leads?${params.toString()}`)
        .then((res) => res.json())
        .then((data) => {
          setLeads(data.leads || []);
          setTotal(data.total || 0);
          setTotalPages(data.totalPages || 1);
          setModels(data.models || []);
          setSources(data.sources || []);
          setChannels(data.channels || []);
          setCampaigns(data.campaigns || []);
          setForms(data.forms || []);
          setAds(data.ads || []);
          setPlatforms(data.platforms || []);
          setStatuses(data.statuses || []);
          setLocations(data.locations || []);
          setLeadFieldColumns(data.leadFieldColumns || []);
          setAgents(data.agents || []);
          setFollowUpTabs(data.followUpTabs || { overdue: 0, today: 0, upcoming: 0, completed: 0 });
        })
        .finally(() => setLoading(false));
    },
    [isSuperAdminView, leadsParams]
  );

  const filters = {
    search,
    model,
    status,
    agentFilter,
    locationFilter,
    sourceFilter,
    channelFilter,
    campaignFilter,
    platformFilter,
    formFilter,
    adFilter,
    bucketFilter,
    followUpFilter,
    hotOnly,
    untouchedOnly,
    sortBy,
    sortDir,
    page,
    pageSize,
    datePreset: exportPreset,
    customRange,
    viewCompanyId,
  };

  useEffect(() => {
    const timeout = setTimeout(() => fetchLeads(filters), 250);
    return () => clearTimeout(timeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, model, status, agentFilter, locationFilter, sourceFilter, channelFilter, campaignFilter, platformFilter, formFilter, adFilter, bucketFilter, followUpFilter, hotOnly, untouchedOnly, sortBy, sortDir, page, pageSize, exportPreset, customRange, viewCompanyId, fetchLeads]);

  useEffect(() => {
    // skipped while the tab is in the background — nobody's looking at it
    const interval = setInterval(() => !document.hidden && fetchLeads(filters), POLL_INTERVAL_MS);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, model, status, agentFilter, locationFilter, sourceFilter, channelFilter, campaignFilter, platformFilter, formFilter, adFilter, bucketFilter, followUpFilter, hotOnly, untouchedOnly, sortBy, sortDir, page, pageSize, exportPreset, customRange, viewCompanyId, fetchLeads]);

  // Board view: one status column's leads across the whole result set (the
  // table's filters, any page), so columns show real totals, not just the
  // rows on the current page.
  const boardFilterKey = JSON.stringify({ ...filters, page: 1, status: "", pageSize: 0 });
  const loadBoardColumn = useCallback(
    async (columnStatus, limit) => {
      if (isSuperAdminView && !viewCompanyId) return { leads: [], total: 0 };
      const params = leadsParams({ ...JSON.parse(boardFilterKey), status: columnStatus, page: 1, pageSize: limit });
      const res = await apiFetch(`/api/leads?${params.toString()}`);
      const data = res.ok ? await res.json() : {};
      return { leads: data.leads || [], total: data.total || 0 };
    },
    [boardFilterKey, leadsParams, isSuperAdminView, viewCompanyId]
  );

  function handleSearchChange(value) {
    setSearch(value);
    setPage(1);
  }

  // A new search from the top bar while already on this page arrives as new
  // props (same page, no remount), so follow it here.
  useEffect(() => {
    setSearch(initialSearch || "");
    setPage(1);
  }, [initialSearch, initialOpenLeadId]);

  function handleModelChange(value) {
    setModel(value);
    setPage(1);
  }

  function handleStatusChange(value) {
    setStatus(value);
    setPage(1);
  }

  function handleHotOnlyChange(value) {
    setHotOnly(value);
    setPage(1);
  }

  function handleUntouchedOnlyChange(value) {
    setUntouchedOnly(value);
    setPage(1);
  }

  function handleAgentFilterChange(value) {
    setAgentFilter(value);
    setPage(1);
  }

  function handleLocationFilterChange(value) {
    setLocationFilter(value);
    setPage(1);
  }

  function handleSourceFilterChange(value) {
    setSourceFilter(value);
    setPage(1);
  }

  function handleChannelFilterChange(value) {
    setChannelFilter(value);
    setPage(1);
  }

  function handleCampaignFilterChange(value) {
    setCampaignFilter(value);
    setPage(1);
  }

  function handleBucketFilterChange(value) {
    setBucketFilter(value);
    setPage(1);
  }

  function handleFollowUpFilterChange(value) {
    setFollowUpFilter((prev) => (prev === value ? "" : value)); // click active tab again to clear
    setPage(1);
  }

  function handleViewCompanyChange(value) {
    setViewCompanyId(value);
    // Model/Status/Location/Source/Bucket option lists are all company-
    // scoped (some companies configure their own, per models/Settings.js) —
    // a selection valid for the previous company could silently match
    // nothing (or the wrong thing) under the new one, so clear them on
    // every switch rather than carry a stale value across.
    setModel("");
    setStatus("");
    setLocationFilter("");
    setSourceFilter("");
    setChannelFilter("");
    setCampaignFilter("");
    setPlatformFilter("");
    setFormFilter("");
    setAdFilter("");
    setBucketFilter("");
    setAgentFilter("");
    setPage(1);
  }

  // Same query the table is currently showing, minus paging — used by
  // "Select all N matching" so a bulk action can cover every page.
  async function fetchAllMatchingIds() {
    const { from, to } = resolveExportRange(exportPreset, customRange);
    const params = new URLSearchParams({
      search,
      model,
      status,
      agent: agentFilter,
      location: locationFilter,
      source: sourceFilter,
      channel: channelFilter,
      campaign: campaignFilter,
      platform: platformFilter,
      form: formFilter,
      ad: adFilter,
      bucket: bucketFilter,
      followUpFilter,
      hot: hotOnly ? "true" : "",
      untouched: untouchedOnly ? "true" : "",
      from: from || "",
      to: to || "",
      idsOnly: "1",
    });
    if (isSuperAdminView) params.set("companyId", viewCompanyId);
    const res = await apiFetch(`/api/leads?${params.toString()}`);
    if (!res.ok) throw new Error("Failed to load matching leads");
    const data = await res.json();
    return { ids: data.ids || [], total: data.total || 0 };
  }

  async function handleBulkAssign(leadIds, agentId) {
    const params = new URLSearchParams();
    if (isSuperAdminView) params.set("companyId", viewCompanyId);
    const res = await apiFetch(`/api/leads/bulk-assign${params.toString() ? `?${params}` : ""}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ leadIds, agentId: agentId || null }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast(data.error || "Failed to assign leads", { type: "err" });
      return false;
    }
    const byId = new Map((data.leads || []).map((l) => [l._id, l]));
    setLeads((prev) => prev.map((l) => byId.get(l._id) || l));
    toast(
      agentId
        ? `${data.updated} lead${data.updated === 1 ? "" : "s"} assigned to ${data.agent?.name || "agent"}`
        : `${data.updated} lead${data.updated === 1 ? "" : "s"} unassigned`
    );
    // Agent filter counts / agent-scoped views may have changed — refresh
    // the page in the background so the next poll doesn't surprise anyone.
    fetchLeads(filters);
    return true;
  }

  async function handleReassign(leadId, agentId) {
    const params = new URLSearchParams();
    if (isSuperAdminView) params.set("companyId", viewCompanyId);
    const res = await apiFetch(`/api/leads/${leadId}/assign${params.toString() ? `?${params}` : ""}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ agentId: agentId || null }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      toast(data.error || "Failed to reassign lead", { type: "err" });
      return undefined;
    }
    const data = await res.json();
    handleLeadUpdated(data.lead);
    toast(agentId ? "Lead reassigned" : "Lead unassigned");
    return data.lead;
  }

  function handleExportPresetChange(value) {
    setExportPreset(value);
    setPage(1);
  }

  function handleCustomRangeChange(value) {
    setCustomRange(value);
    setPage(1);
  }

  function handleSortChange(field) {
    if (sortBy === field) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(field);
      setSortDir("desc");
    }
    setPage(1);
  }

  function handleLeadUpdated(updatedLead) {
    setLeads((prev) => prev.map((l) => (l._id === updatedLead._id ? updatedLead : l)));
  }

  function handleLeadDeleted(leadId) {
    // LeadDetailModal already toasts on a successful delete — this just
    // removes the row from the currently-loaded page without waiting for
    // the next poll.
    setLeads((prev) => prev.filter((l) => l._id !== leadId));
  }

  async function handleExport() {
    setExporting(true);
    try {
      const { from, to } = resolveExportRange(exportPreset, customRange);
      // Every filter the table is using, so the file matches what's on screen.
      const params = new URLSearchParams();
      const current = {
        search,
        model,
        status,
        agent: agentFilter,
        location: locationFilter,
        source: sourceFilter,
        channel: channelFilter,
        campaign: campaignFilter,
        platform: platformFilter,
        form: formFilter,
        ad: adFilter,
        bucket: bucketFilter,
        followUpFilter,
        hot: hotOnly ? "true" : "",
        untouched: untouchedOnly ? "true" : "",
        from,
        to,
      };
      for (const [key, value] of Object.entries(current)) if (value) params.set(key, value);
      if (isSuperAdminView) params.set("companyId", viewCompanyId);

      const res = await apiFetch(`/api/leads/export?${params.toString()}`);
      if (!res.ok) throw new Error("Export failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `leads-export-${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      alert(err.message || "Export failed");
    } finally {
      setExporting(false);
    }
  }

  return (
    <Layout username={username} role={role} companyName={companyName} companyLogoUrl={companyLogoUrl} companyBrandColor={companyBrandColor}>
      <h1 className="page-title">Leads</h1>
      {isSuperAdminView && <CompanySwitcher companyId={viewCompanyId} onChange={handleViewCompanyChange} editable />}
      <LeadsTable
        leads={leads}
        loading={loading}
        search={search}
        onSearchChange={handleSearchChange}
        autoOpenLeadId={initialOpenLeadId}
        loadBoardColumn={loadBoardColumn}
        boardFilterKey={boardFilterKey}
        model={model}
        onModelChange={handleModelChange}
        status={status}
        onStatusChange={handleStatusChange}
        agentFilter={agentFilter}
        onAgentFilterChange={handleAgentFilterChange}
        locationFilter={locationFilter}
        onLocationFilterChange={handleLocationFilterChange}
        sourceFilter={sourceFilter}
        onSourceFilterChange={handleSourceFilterChange}
        channelFilter={channelFilter}
        onChannelFilterChange={handleChannelFilterChange}
        campaignFilter={campaignFilter}
        onCampaignFilterChange={handleCampaignFilterChange}
        platformFilter={platformFilter}
        onPlatformFilterChange={(v) => {
          setPlatformFilter(v);
          setPage(1);
        }}
        formFilter={formFilter}
        onFormFilterChange={(v) => {
          setFormFilter(v);
          setPage(1);
        }}
        adFilter={adFilter}
        onAdFilterChange={(v) => {
          setAdFilter(v);
          setPage(1);
        }}
        forms={forms}
        ads={ads}
        platforms={platforms}
        bucketFilter={bucketFilter}
        onBucketFilterChange={handleBucketFilterChange}
        sources={sources}
        channels={channels}
        campaigns={campaigns}
        followUpFilter={followUpFilter}
        onFollowUpFilterChange={handleFollowUpFilterChange}
        followUpTabs={followUpTabs}
        agents={agents}
        role={isSuperAdminView ? "admin" : role}
        onReassign={handleReassign}
        onBulkAssign={isSuperAdminView || role === "admin" ? handleBulkAssign : undefined}
        onSelectAllMatching={isSuperAdminView || role === "admin" ? fetchAllMatchingIds : undefined}
        hotOnly={hotOnly}
        onHotOnlyChange={handleHotOnlyChange}
        untouchedOnly={untouchedOnly}
        onUntouchedOnlyChange={handleUntouchedOnlyChange}
        sortBy={sortBy}
        sortDir={sortDir}
        onSortChange={handleSortChange}
        models={models}
        statuses={statuses}
        locations={locations}
        leadFieldColumns={leadFieldColumns}
        page={page}
        totalPages={totalPages}
        total={total}
        pageSize={pageSize}
        pageSizeOptions={PAGE_SIZE_OPTIONS}
        onPageSizeChange={handlePageSizeChange}
        onPageChange={setPage}
        exportPreset={exportPreset}
        onExportPresetChange={handleExportPresetChange}
        customRange={customRange}
        onCustomRangeChange={handleCustomRangeChange}
        onExport={handleExport}
        exporting={exporting}
        onLeadUpdated={handleLeadUpdated}
        onLeadDeleted={handleLeadDeleted}
        canManageLead={isSuperAdminView}
        manageCompanyId={isSuperAdminView ? viewCompanyId : ""}
      />
    </Layout>
  );
}
