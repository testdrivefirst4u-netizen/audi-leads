import { useCallback, useEffect, useRef, useState } from "react";
import Portal from "./Portal";
import { REASONS } from "../lib/stageRules";

// Asks why a lead is marked Lost or moved back a stage (lib/stageRules.js);
// the answer is saved with the move in its stage history. Used by the lead
// window and the Leads board:
//   const [reasonDialog, askReason] = useStageReason();
//   const note = await askReason({ name, from, to, kind }); // null = cancelled
//   ... {reasonDialog}
export function useStageReason() {
  const [ask, setAsk] = useState(null);
  const askReason = useCallback((opts) => new Promise((resolve) => setAsk({ ...opts, resolve })), []);
  const close = (value) => {
    ask?.resolve(value);
    setAsk(null);
  };
  const dialog = ask ? <StageReasonDialog {...ask} onDone={close} /> : null;
  return [dialog, askReason];
}

function StageReasonDialog({ name, from, to, kind, onDone }) {
  const [text, setText] = useState("");
  const inputRef = useRef(null);
  useEffect(() => {
    inputRef.current?.focus();
    // capture phase, so the lead window's own Esc doesn't act underneath
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      onDone(null);
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onDone]);

  const reasons = REASONS[kind] || [];
  const ok = text.trim().length > 0;
  return (
    <Portal>
      <div className="fixed inset-0 z-[150] flex items-center justify-center bg-black/40 p-4" onMouseDown={(e) => e.target === e.currentTarget && onDone(null)}>
        <form
          role="dialog"
          aria-modal="true"
          aria-label="Reason for this stage change"
          className="w-full max-w-[440px] rounded-2xl border border-border bg-card p-5 shadow-dropdown"
          onSubmit={(e) => {
            e.preventDefault();
            if (ok) onDone(text.trim());
          }}
        >
          <h3 className="m-0 text-[15px] font-bold text-ink">{kind === "lost" ? "Why is this lead lost?" : "Why move this lead back?"}</h3>
          <p className="m-0 mt-1 text-[12.5px] text-muted">
            {name || "This lead"}: <strong className="text-ink">{from}</strong> → <strong className="text-ink">{to}</strong>. Saved in its stage history.
          </p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {reasons.map((r) => (
              <button key={r} type="button" className={`btn-sm !text-[12px] ${text === r ? "border-accent text-accent bg-accent/5" : ""}`} onClick={() => setText(r)}>
                {r}
              </button>
            ))}
          </div>
          <textarea
            ref={inputRef}
            rows={2}
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={300}
            placeholder="Pick one above or type the reason"
            className="mt-3 w-full resize-none"
          />
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" className="btn-sm" onClick={() => onDone(null)}>
              Cancel
            </button>
            <button type="submit" className="btn" disabled={!ok}>
              Move to {to}
            </button>
          </div>
        </form>
      </div>
    </Portal>
  );
}
