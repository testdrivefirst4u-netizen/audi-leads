import { useEffect, useMemo, useState } from "react";
import Skeleton from "react-loading-skeleton";
import Layout from "../components/Layout";
import CompanySwitcher from "../components/CompanySwitcher";
import { getSessionFromCookieHeader } from "../lib/auth";
import { getCompanyBranding } from "../lib/companyBranding";
import { apiFetch } from "../lib/apiFetch";

// Ad quality: which campaigns, ad sets and ads bring leads that get somewhere
// (qualified, test drive, booked) and which mostly bring junk — so budget can
// follow buyers, not form fills. Rates are of the leads already worked
// (called, remarked or moved on): a lead nobody has called yet says nothing
// about its ad. Data from /api/reports/ad-quality.
export async function getServerSideProps(context) {
  const session = getSessionFromCookieHeader(context.req.headers.cookie);
  if (!session) return { redirect: { destination: "/login", permanent: false } };
  if (session.role === "agent") return { redirect: { destination: "/", permanent: false } };
  if (session.role === "super_admin") return { props: { username: session.username, role: "super_admin" } };
  const branding = await getCompanyBranding(session.companyId);
  return { props: { username: session.username, role: session.role || "admin", ...branding } };
}

const LEVELS = [
  ["campaign", "Campaign"],
  ["adset", "Ad set"],
  ["ad", "Ad"],
];
const PERIODS = [
  ["all", "All time"],
  ["30", "Last 30 days"],
  ["90", "Last 90 days"],
  ["month", "This month"],
];
// Below this many worked leads a rate is noise, so no verdict.
const MIN_WORKED = 10;

const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function periodRange(period) {
  const now = new Date();
  if (period === "month") return { from: ymd(new Date(now.getFullYear(), now.getMonth(), 1)), to: ymd(now) };
  if (period === "30" || period === "90") return { from: ymd(new Date(now.getTime() - Number(period) * 864e5)), to: ymd(now) };
  return { from: "", to: "" };
}
const pct = (n, d) => (d ? (n / d) * 100 : 0);
const fmtPct = (v) => (v >= 10 || v === 0 ? Math.round(v) : v.toFixed(1)) + "%";

// Worked = everything but the untouched leads.
function withRates(r) {
  const worked = r.leads - r.untouched;
  return { ...r, worked, qualifiedRate: pct(r.qualified, worked), lostRate: pct(r.lost, worked) };
}

function verdict(r, avg) {
  if (r.worked < MIN_WORKED) return { label: "Too early", tone: "muted", why: `Only ${r.worked} worked so far` };
  if (r.qualified >= 2 && r.qualifiedRate >= avg.qualifiedRate * 1.5) return { label: "Strong", tone: "good", why: "Qualifies well above your average" };
  if (r.qualified === 0 && r.worked >= 20) return { label: "No buyers yet", tone: "bad", why: `0 qualified out of ${r.worked} worked` };
  if (r.lostRate >= avg.lostRate + 15) return { label: "High junk", tone: "warn", why: "Lost far more often than your average" };
  return { label: "Average", tone: "plain", why: "" };
}

const TONES = {
  good: "bg-success/10 text-success",
  bad: "bg-danger/10 text-danger",
  warn: "bg-[#eda100]/15 text-[#a16b00]",
  muted: "bg-bg text-muted",
  plain: "bg-bg text-ink",
};

function Rate({ value, of, tone }) {
  return (
    <div className="min-w-[92px]">
      <div className="flex items-baseline gap-1.5">
        <span className={`font-semibold tabular-nums ${tone === "good" ? "text-success" : tone === "bad" ? "text-danger" : "text-ink"}`}>{fmtPct(value)}</span>
        <span className="text-[11px] text-muted tabular-nums">{of}</span>
      </div>
      <div className="mt-1 h-1.5 rounded-full bg-bg overflow-hidden">
        <div className={`h-full rounded-full ${tone === "bad" ? "bg-danger" : tone === "good" ? "bg-success" : "bg-accent"}`} style={{ width: `${Math.min(100, value)}%` }} />
      </div>
    </div>
  );
}

// Rate sorts put rows with too few worked leads last: 2 of 4 isn't "50%".
const tooEarly = (r) => (r.worked < MIN_WORKED ? 1 : 0);
const SORTS = {
  leads: (a, b) => b.leads - a.leads,
  qualifiedRate: (a, b) => tooEarly(a) - tooEarly(b) || b.qualifiedRate - a.qualifiedRate || b.worked - a.worked,
  lostRate: (a, b) => tooEarly(a) - tooEarly(b) || b.lostRate - a.lostRate || b.worked - a.worked,
  untouched: (a, b) => b.untouched - a.untouched,
};

export default function AdQualityPage({ username, role, companyName, companyLogoUrl, companyBrandColor }) {
  const isSuperAdminView = role === "super_admin";
  const [viewCompanyId, setViewCompanyId] = useState("");
  const [level, setLevel] = useState("campaign");
  const [period, setPeriod] = useState("all");
  const [sortBy, setSortBy] = useState("leads");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (isSuperAdminView && !viewCompanyId) return;
    let alive = true;
    setData(null);
    setError("");
    const { from, to } = periodRange(period);
    const params = new URLSearchParams({ level, from, to });
    if (isSuperAdminView) params.set("companyId", viewCompanyId);
    apiFetch(`/api/reports/ad-quality?${params}`)
      .then(async (res) => {
        const d = await res.json();
        if (!res.ok) throw new Error(d.error || "Couldn't load the report");
        if (alive) setData(d);
      })
      .catch((err) => alive && setError(err.message));
    return () => {
      alive = false;
    };
  }, [level, period, viewCompanyId, isSuperAdminView]);

  const avg = useMemo(() => (data ? withRates(data.totals) : null), [data]);
  const rows = useMemo(() => (data ? data.rows.map(withRates).sort(SORTS[sortBy]) : []), [data, sortBy]);
  const judged = rows.filter((r) => r.worked >= MIN_WORKED);
  const best = [...judged].sort(SORTS.qualifiedRate)[0];
  const worst = judged.filter((r) => r.qualified === 0).sort((a, b) => b.worked - a.worked)[0];
  const unit = LEVELS.find(([k]) => k === level)[1].toLowerCase();

  const th = (key, label, title) => (
    <th className="py-2.5 px-3 font-semibold whitespace-nowrap">
      {key ? (
        <button type="button" className={`border-0 bg-transparent p-0 font-semibold cursor-pointer ${sortBy === key ? "text-accent" : "text-ink"}`} onClick={() => setSortBy(key)} title={title}>
          {label}
          {sortBy === key ? " ↓" : ""}
        </button>
      ) : (
        <span title={title}>{label}</span>
      )}
    </th>
  );

  return (
    <Layout username={username} role={role} companyName={companyName} companyLogoUrl={companyLogoUrl} companyBrandColor={companyBrandColor}>
      <h1 className="page-title mb-1">Ad quality</h1>
      <p className="hint mt-0 mb-5">Which ads bring leads that qualify, test drive and book, and which mostly bring junk. Rates are of leads already worked; a lead nobody has called yet doesn&apos;t count for or against its ad.</p>

      {isSuperAdminView && <CompanySwitcher companyId={viewCompanyId} onChange={setViewCompanyId} />}

      <div className="flex flex-wrap items-center gap-3 mb-5">
        <div className="seg-toggle" role="group" aria-label="Group by">
          {LEVELS.map(([k, label]) => (
            <button key={k} type="button" aria-pressed={level === k} className={level === k ? "is-active" : ""} onClick={() => setLevel(k)}>
              {label}
            </button>
          ))}
        </div>
        <div className="seg-toggle" role="group" aria-label="Period">
          {PERIODS.map(([k, label]) => (
            <button key={k} type="button" aria-pressed={period === k} className={period === k ? "is-active" : ""} onClick={() => setPeriod(k)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="panel mb-5 p-4 text-danger">{error}</div>}

      {isSuperAdminView && !viewCompanyId ? null : !data ? (
        !error && (
          <div className="panel p-5">
            <Skeleton count={8} height={34} className="mb-2" />
          </div>
        )
      ) : (
        <>
          <div className="dash-stat-grid">
            <div className="dash-card" style={{ "--dash-accent": "#2a78d6" }}>
              <div className="label">Leads</div>
              <div className="value text-[20px]">{avg.leads}</div>
              <div className="dash-card-caption">from {rows.length} {unit}s</div>
            </div>
            <div className="dash-card" style={{ "--dash-accent": avg.untouched ? "#e5484d" : "#94a3b8" }}>
              <div className="label">Not worked yet</div>
              <div className="value text-[20px]">{avg.untouched}</div>
              <div className="dash-card-caption">{fmtPct(pct(avg.untouched, avg.leads))} of leads never called or noted</div>
            </div>
            <div className="dash-card" style={{ "--dash-accent": "#1baf7a" }}>
              <div className="label">Qualified rate</div>
              <div className="value text-[20px]">{fmtPct(avg.qualifiedRate)}</div>
              <div className="dash-card-caption">
                {avg.qualified} of {avg.worked} worked · {avg.testDrive} test drives · {avg.booked} booked
              </div>
            </div>
            <div className="dash-card" style={{ "--dash-accent": "#4a3aa7" }}>
              <div className="label">Lost rate</div>
              <div className="value text-[20px]">{fmtPct(avg.lostRate)}</div>
              <div className="dash-card-caption">{avg.lost} of {avg.worked} worked marked Lost</div>
            </div>
          </div>

          {(best || worst) && (
            <div className="panel mt-4 mb-4 p-4 text-[13px] flex flex-col gap-1.5">
              {best && best.qualified > 0 && (
                <div>
                  <span className="font-semibold text-success">Best {unit}:</span> {best.name || "(unnamed)"}: {fmtPct(best.qualifiedRate)} qualified ({best.qualified} of {best.worked} worked).
                </div>
              )}
              {worst && (
                <div>
                  <span className="font-semibold text-danger">Check this {unit}:</span> {worst.name || "(unnamed)"}: 0 qualified out of {worst.worked} worked, {fmtPct(worst.lostRate)} lost.
                </div>
              )}
            </div>
          )}

          <div className="panel overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[13px]">
                <thead>
                  <tr className="border-b border-border text-left bg-bg">
                    {th(null, LEVELS.find(([k]) => k === level)[1])}
                    {th("leads", "Leads")}
                    {th("untouched", "Not worked", "Still New: never called or noted")}
                    {th("qualifiedRate", "Qualified", "Qualified or further, of worked leads")}
                    {th(null, "Test drive+")}
                    {th(null, "Booked")}
                    {th("lostRate", "Lost", "Marked Lost, of worked leads")}
                    {th(null, "Verdict")}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const v = verdict(r, avg);
                    return (
                      <tr key={r.name || "(none)"} className="border-b border-border/70 align-top">
                        <td className="py-2.5 px-3 min-w-[200px]">
                          <div className="font-semibold text-ink">{r.name || <span className="text-muted">(no {unit} name)</span>}</div>
                          {level !== "campaign" && r.campaign && <div className="text-[11.5px] text-muted">{r.campaign}</div>}
                        </td>
                        <td className="py-2.5 px-3 tabular-nums font-semibold">{r.leads}</td>
                        <td className={`py-2.5 px-3 tabular-nums ${r.untouched ? "text-danger font-semibold" : "text-muted"}`}>{r.untouched}</td>
                        <td className="py-2.5 px-3">
                          <Rate value={r.qualifiedRate} of={`${r.qualified}/${r.worked}`} tone={v.tone === "good" ? "good" : v.tone === "bad" ? "bad" : ""} />
                        </td>
                        <td className="py-2.5 px-3 tabular-nums">{r.testDrive}</td>
                        <td className="py-2.5 px-3 tabular-nums">{r.booked}</td>
                        <td className="py-2.5 px-3">
                          <Rate value={r.lostRate} of={`${r.lost}/${r.worked}`} tone={v.tone === "warn" || v.tone === "bad" ? "bad" : ""} />
                        </td>
                        <td className="py-2.5 px-3">
                          <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold whitespace-nowrap ${TONES[v.tone]}`} title={v.why}>
                            {v.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {rows.length === 0 && <p className="hint p-5 m-0 text-center">No leads with {unit} details in this period.</p>}
          </div>
        </>
      )}
    </Layout>
  );
}
