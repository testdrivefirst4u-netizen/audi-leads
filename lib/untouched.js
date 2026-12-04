// "Untouched" leads: still New, never called, never remarked on: nobody has
// started working them. One definition for the Leads filter, the dashboard
// count and the notification bell's "waiting" alert.

// How long a lead may wait for its first touch before it's flagged.
const UNTOUCHED_ALERT_MS = 2 * 60 * 60 * 1000;

function untouchedFilter() {
  return { status: "New", "calls.0": { $exists: false }, "remarks.0": { $exists: false } };
}

function isUntouched(lead) {
  return (lead?.status || "New") === "New" && !(lead?.calls || []).length && !(lead?.remarks || []).length;
}

module.exports = { UNTOUCHED_ALERT_MS, untouchedFilter, isUntouched };
