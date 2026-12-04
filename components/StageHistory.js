import { useEffect, useState } from "react";
import { apiFetch } from "../lib/apiFetch";
import { statusChartColor } from "../lib/leadFields";

// A lead's stage history (/api/leads/[id]/events?view=stages): where it
// started (when the customer's enquiry arrived) and every stage after it,
// oldest first — who moved it, how (dropdown, board, call outcome), the
// reason given, and how long it took since the stage before. Moves made
// before stage history began weren't recorded, so they show as one
// "date not recorded" step instead of being left out.
const fmt = (d) => new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
const fmtDay = (d) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

export function formatDuration(ms) {
  if (!(ms >= 0)) return "";
  const m = Math.round(ms / 60000);
  if (m < 60) return `${Math.max(1, m)}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h${m % 60 ? ` ${m % 60}m` : ""}`;
  const d = Math.floor(h / 24);
  return `${d}d${h % 24 ? ` ${h % 24}h` : ""}`;
}

const VIA = { call: "after a call", board: "on the board", manual: "" };

function arrivalText(a) {
  const form = a.form ? ` · ${a.form}` : "";
  if (a.platform === "facebook" || a.platform === "instagram") return `Enquiry came in · ${a.platform === "instagram" ? "Instagram" : "Facebook"} form${form}`;
  return `Enquiry came in${a.source ? ` · ${a.source}` : ""}${form}`;
}

function buildSteps(d) {
  const steps = [{ stage: "New", at: d.arrival?.at || null, detail: arrivalText(d.arrival || {}) }];
  const notRecorded = d.historySince ? `Changed before ${fmtDay(d.historySince)}: date not recorded` : "Date not recorded";
  const first = d.changes[0];
  if (!first && d.status !== "New") steps.push({ stage: d.status, at: null, detail: notRecorded, unknown: true });
  if (first && first.from && first.from !== "New") steps.push({ stage: first.from, at: null, detail: notRecorded, unknown: true });
  for (const c of d.changes) steps.push({ stage: c.to, at: c.createdAt, by: c.by, via: c.via, note: c.note });
  return steps;
}

export default function StageHistory({ leadId, companyId, refreshKey }) {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({ view: "stages" });
    if (companyId) params.set("companyId", companyId);
    apiFetch(`/api/leads/${leadId}/events?${params}`)
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((d) => !cancelled && setData(d))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [leadId, companyId, refreshKey]);

  if (failed) return <div className="hint">Couldn&apos;t load the stage history.</div>;
  if (!data) return <div className="hint">Loading…</div>;

  const steps = buildSteps(data);
  const last = steps[steps.length - 1];
  return (
    <ol className="list-none m-0 p-0">
      {steps.map((s, i) => {
        const prev = steps[i - 1];
        const gap = prev?.at && s.at ? formatDuration(new Date(s.at) - new Date(prev.at)) : "";
        const isLast = i === steps.length - 1;
        const color = statusChartColor(s.stage);
        const how = [s.by && `by ${s.by}`, VIA[s.via]].filter(Boolean).join(" ");
        return (
          <li key={`${s.stage}-${i}`} className="relative flex gap-3 pb-3 last:pb-0">
            {!isLast && <span className="absolute left-[6px] top-4 bottom-0 w-[2px] bg-border" aria-hidden />}
            <span className={`relative mt-1 w-[14px] h-[14px] shrink-0 rounded-full border-2 ${s.unknown ? "border-dashed bg-card" : ""}`} style={{ borderColor: color, background: s.unknown ? undefined : isLast ? color : "rgb(var(--card-rgb))" }} aria-hidden />
            <div className="flex-1 min-w-0">
              {gap && <div className="text-[11px] text-muted -mt-0.5 mb-0.5">after {gap}</div>}
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span className="text-[13.5px] font-bold" style={{ color }}>
                  {s.stage}
                </span>
                {s.at && <span className="text-[12px] text-muted">{fmt(s.at)}</span>}
                {isLast && <span className="pill text-[10.5px] bg-accent/10 text-accent">current · {s.at ? formatDuration(Date.now() - new Date(s.at)) : "since then"}</span>}
              </div>
              <div className="text-[12.5px] text-muted">
                {s.detail || how}
                {s.detail && how ? ` · ${how}` : ""}
              </div>
              {s.note && <div className="mt-1 text-[12.5px] text-ink rounded-lg bg-bg px-2.5 py-1.5">“{s.note}”</div>}
            </div>
          </li>
        );
      })}
      {last.unknown && <li className="hint text-[11.5px] mt-1">Stage history is recorded for every change from now on.</li>}
    </ol>
  );
}
