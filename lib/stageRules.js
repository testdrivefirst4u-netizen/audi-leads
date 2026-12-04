// Which stage moves need a reason, shared by the server (pages/api/leads/[id]/status.js)
// and the screens that change a stage (lead window, board). A lead marked
// Lost, or moved back to an earlier stage (reopened from Lost included),
// needs a short reason, which goes into its stage history.

const REASONS = {
  lost: ["Junk / wrong number", "Not interested", "Bought elsewhere", "Lost to co-dealer", "Budget / price", "No response"],
  back: ["Customer asked to wait", "Not ready yet", "Earlier stage was set by mistake", "Reopened: customer came back"],
};

// → "lost" | "back" | null. `statuses` is the company's ordered status list.
function reasonNeeded(statuses, from, to) {
  if (!to || from === to) return null;
  if (to === "Lost") return "lost";
  const list = statuses || [];
  const i = list.indexOf(from);
  const j = list.indexOf(to);
  if (i >= 0 && j >= 0 && j < i) return "back";
  return null;
}

module.exports = { REASONS, reasonNeeded };
