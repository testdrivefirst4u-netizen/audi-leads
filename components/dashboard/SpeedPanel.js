import { formatDuration } from "../StageHistory";
import { statusChartColor } from "../../lib/leadFields";

// "Speed & time in stage" (stats.speed, pages/api/stats.js): how fast new
// enquiries get their first call or stage move, overall and per telecaller,
// and how long leads usually sit in each stage before moving on — from the
// stage history of the last 30 days.
// Final stages aren't "waiting" stages, so they're left out of time in stage.
const FINAL = new Set(["Lost", "Retail (Converted)"]);

export default function SpeedPanel({ speed, statuses }) {
  if (!speed) return null;
  const order = statuses || [];
  const stages = (speed.stages || [])
    .filter((s) => !FINAL.has(s.stage) && s.medianMs != null)
    .sort((a, b) => (order.indexOf(a.stage) + 1 || 99) - (order.indexOf(b.stage) + 1 || 99));
  const maxStage = Math.max(1, ...stages.map((s) => s.medianMs));

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div>
        <div className="flex items-end gap-3">
          <div className="text-[34px] font-bold text-ink leading-none">{speed.medianMs != null ? formatDuration(speed.medianMs) : "–"}</div>
          <div className="pb-1 text-[12.5px] text-muted">
            typical time to first call or stage move
            <br />
            {speed.touched} of {speed.leads} new leads in {speed.days} days · {speed.waiting} still waiting
          </div>
        </div>
        {speed.perAgent?.length > 0 && (
          <table className="mt-4 w-full border-collapse text-[12.5px]">
            <thead>
              <tr className="border-b border-border text-left">
                <th className="py-1.5 pr-2 font-semibold">Telecaller</th>
                <th className="py-1.5 px-2 font-semibold text-right">New leads</th>
                <th className="py-1.5 px-2 font-semibold text-right">First response</th>
                <th className="py-1.5 pl-2 font-semibold text-right">Waiting</th>
              </tr>
            </thead>
            <tbody>
              {speed.perAgent.map((a) => (
                <tr key={a.name} className="border-b border-border/70 last:border-0">
                  <td className="py-1.5 pr-2 text-ink">{a.name}</td>
                  <td className="py-1.5 px-2 text-right tabular-nums">{a.leads}</td>
                  <td className={`py-1.5 px-2 text-right tabular-nums font-semibold ${a.medianMs > 2 * 36e5 ? "text-danger" : "text-success"}`}>{a.medianMs != null ? formatDuration(a.medianMs) : "–"}</td>
                  <td className={`py-1.5 pl-2 text-right tabular-nums ${a.waiting ? "text-danger font-semibold" : "text-muted"}`}>{a.waiting}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div>
        <div className="text-[12.5px] font-semibold text-ink mb-2">Typical time in each stage before moving on</div>
        {stages.length === 0 ? (
          <p className="m-0 text-[12.5px] text-muted">Shows up once leads have moved through a few stages.</p>
        ) : (
          <ul className="list-none m-0 p-0 flex flex-col gap-2.5">
            {stages.map((s) => (
              <li key={s.stage}>
                <div className="flex items-baseline justify-between text-[12.5px]">
                  <span className="font-semibold" style={{ color: statusChartColor(s.stage) }}>
                    {s.stage}
                  </span>
                  <span className="text-ink tabular-nums">
                    {formatDuration(s.medianMs)} <span className="text-muted">· {s.moves} moves</span>
                  </span>
                </div>
                <div className="mt-1 h-2 rounded-full bg-bg overflow-hidden">
                  <div className="h-full rounded-full" style={{ width: `${(s.medianMs / maxStage) * 100}%`, background: statusChartColor(s.stage) }} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
