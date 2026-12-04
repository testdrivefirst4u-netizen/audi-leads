import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/router";
import { BellIcon } from "./icons";
import Toast from "./Toast";
import { apiFetch } from "../lib/apiFetch";
import { playNotificationSound } from "../lib/notificationSound";
import { usePolling } from "../lib/usePolling";
import Portal from "./Portal";
import { remindersSupported, turnOnReminders } from "../lib/followUpReminders";

// Kept shorter than the other pollers (20s) since this drives an audible
// new-lead alert, which is more time-sensitive than a dashboard number —
// still a 5x cut from the previous 3s, and the underlying data can't
// change faster than the sync's own cadence anyway.
const POLL_MS = 15000;
const LAST_SEEN_KEY = "audi-leads:notifications-last-seen";

function timeAgo(date) {
  const seconds = Math.floor((Date.now() - new Date(date).getTime()) / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export default function NotificationBell() {
  const router = useRouter();
  const [recentLeads, setRecentLeads] = useState([]);
  const [waiting, setWaiting] = useState(0); // untouched for 2h+
  const [lastSeenAt, setLastSeenAt] = useState(null);
  const [open, setOpen] = useState(false);
  const [displayedLeads, setDisplayedLeads] = useState([]);
  const [toastMessage, setToastMessage] = useState(null);
  const seenFreshIdsRef = useRef(null);
  const dropdownRef = useRef(null);

  // Initialize "last seen" once — defaults to now, so leads that already
  // existed before this feature shipped don't all show up as "new".
  useEffect(() => {
    const stored = localStorage.getItem(LAST_SEEN_KEY);
    setLastSeenAt(stored ? new Date(stored) : new Date());
  }, []);

  usePolling(
    async function poll() {
      if (!lastSeenAt) return;
      const res = await apiFetch("/api/leads/recent");
      if (!res.ok) return;
      const data = await res.json();
      const leads = data.leads || [];
      setRecentLeads(leads);
      setWaiting(data.waiting || 0);

      const freshLeads = leads.filter((l) => new Date(l.activityAt) > lastSeenAt);

      if (seenFreshIdsRef.current !== null) {
        const arrived = freshLeads.filter((l) => !seenFreshIdsRef.current.has(l._id));
        if (arrived.length > 0) {
          const repeats = arrived.filter((l) => l.isRepeat).length;
          const brandNew = arrived.length - repeats;
          const parts = [];
          if (brandNew > 0) parts.push(`${brandNew} new lead${brandNew > 1 ? "s" : ""}`);
          if (repeats > 0) parts.push(`${repeats} repeat enquir${repeats > 1 ? "ies" : "y"}`);
          setToastMessage(parts.join(" · "));
          playNotificationSound();
        }
      }
      seenFreshIdsRef.current = new Set(freshLeads.map((l) => l._id));
    },
    POLL_MS,
    [lastSeenAt]
  );

  // Close the dropdown on outside click.
  useEffect(() => {
    if (!open) return;
    function handleClick(e) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [open]);

  const newCount = lastSeenAt ? recentLeads.filter((l) => new Date(l.activityAt) > lastSeenAt).length : 0;

  function handleToggle() {
    if (!open) {
      // Snapshot what's new right now so the dropdown still shows them after
      // the badge clears, then mark everything as seen.
      // New ones first and marked, then the rest of the recent list as "Earlier".
      setDisplayedLeads(recentLeads.slice(0, 15).map((l) => ({ ...l, isNew: new Date(l.activityAt) > lastSeenAt })));
      const now = new Date();
      setLastSeenAt(now);
      localStorage.setItem(LAST_SEEN_KEY, now.toISOString());
      seenFreshIdsRef.current = new Set();
    }
    setOpen((o) => !o);
  }

  // Straight to the lead itself (Leads page, filtered to it, details open).
  function goToLead(lead) {
    setOpen(false);
    router.push(`/leads?q=${encodeURIComponent(lead.phone || lead.name || "")}&open=${lead._id}`);
  }

  // Daily follow-up reminder (lib/followUpReminders.js): "default" until asked.
  const [reminderPermission, setReminderPermission] = useState(null);
  useEffect(() => {
    if (remindersSupported()) setReminderPermission(Notification.permission);
  }, []);

  const newOnes = displayedLeads.filter((l) => l.isNew);
  const earlier = displayedLeads.filter((l) => !l.isNew);

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        className="relative flex items-center justify-center w-[38px] h-[38px] rounded-[10px] border border-border bg-card text-muted cursor-pointer transition-colors duration-150 hover:bg-bg hover:text-ink"
        onClick={handleToggle}
        aria-label="Notifications"
      >
        <BellIcon />
        {newCount === 0 && waiting > 0 && <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-danger" aria-label={`${waiting} leads waiting`} />}
        {newCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-danger text-white text-[10px] font-bold flex items-center justify-center leading-none">
            {newCount > 9 ? "9+" : newCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute top-[calc(100%+8px)] right-0 w-80 bg-card border border-border rounded-xl shadow-dropdown z-50 overflow-hidden">
          <div className="px-4 py-3 text-[13px] font-bold text-ink border-b border-border">
            New leads &amp; repeat enquiries
          </div>
          {waiting > 0 && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                router.push("/leads?untouched=true");
              }}
              className="w-full flex items-center gap-2 px-4 py-2.5 border-0 border-b border-border bg-danger/5 text-left text-[12.5px] text-danger font-semibold cursor-pointer hover:bg-danger/10"
            >
              <span className="flex-1">
                {waiting} lead{waiting === 1 ? "" : "s"} waiting 2h+ for a first call
              </span>
              <span aria-hidden>→</span>
            </button>
          )}
          {reminderPermission && (
            <div className="flex items-center gap-2 px-4 py-2.5 border-b border-border bg-bg text-[12px] text-muted">
              <span className="flex-1">Daily follow-up reminder on this computer</span>
              {reminderPermission === "granted" ? (
                <span className="font-semibold text-success">On</span>
              ) : reminderPermission === "denied" ? (
                <span className="font-semibold" title="Allow notifications for this site in the browser's settings to turn it on">
                  Blocked
                </span>
              ) : (
                <button type="button" className="btn-sm" onClick={async () => setReminderPermission(await turnOnReminders())}>
                  Turn on
                </button>
              )}
            </div>
          )}
          {displayedLeads.length === 0 ? (
            <div className="text-center text-muted text-sm px-4 py-5">No recent leads yet.</div>
          ) : (
            <div className="max-h-96 overflow-y-auto">
              {[
                ["New since your last visit", newOnes],
                ["Earlier", earlier],
              ].map(
                ([title, items]) =>
                  items.length > 0 && (
                    <div key={title}>
                      <div className="px-4 pt-2.5 pb-1 text-[10.5px] font-bold uppercase tracking-[0.12em] text-muted">{title}</div>
                      <ul className="list-none m-0 p-0">
                        {items.map((lead) => (
                          <li key={lead._id}>
                            <button
                              type="button"
                              onClick={() => goToLead(lead)}
                              className={`w-full flex items-start gap-3 px-4 py-2.5 border-none text-left cursor-pointer hover:bg-bg ${lead.isNew ? "bg-accent/5" : "bg-transparent"}`}
                            >
                              <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${lead.isNew ? "bg-accent" : "bg-border"}`} />
                              <span className="flex-1 min-w-0 flex flex-col gap-0.5">
                                <span className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
                                  <span className="truncate">{lead.name || "Unknown"}</span>
                                  {lead.isRepeat && <span className="pill bg-[#fffbeb] text-[#b45309] text-[10px] px-1.5 py-0">Repeat</span>}
                                </span>
                                <span className="text-xs text-muted truncate">
                                  {lead.model} · {lead.phone || "no phone"}
                                </span>
                              </span>
                              <span className="shrink-0 text-[11px] text-muted">{timeAgo(lead.activityAt)}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )
              )}
            </div>
          )}
        </div>
      )}

      {/* rendered outside the TopBar, whose blur would otherwise trap this fixed-position toast */}
      <Portal>
        <Toast message={toastMessage} onDismiss={() => setToastMessage(null)} />
      </Portal>
    </div>
  );
}
