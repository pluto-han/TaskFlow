import { useState } from "react";
import { errorMessage } from "../api/client";
import { useWorkspace } from "./store";

export function UndoButton({ seq }: { seq: number }) {
  const { undo } = useWorkspace();
  const [pending, setPending] = useState(false);
  return (
    <button
      disabled={pending}
      onClick={async () => {
        setPending(true);
        await undo(seq);
        setPending(false);
      }}
    >
      Undo
    </button>
  );
}
export function UndoSnackbar({
  suppressCycle = false,
}: { suppressCycle?: boolean } = {}) {
  const { undoToast, dismissUndo, lastError, clearError } = useWorkspace();
  if (lastError?.code === "UNDO_CONFLICT")
    return (
      <div role="alert" className="ws-line">
        <span>
          Cannot undo this change because the workspace has changed. Check the
          latest tasks.
        </span>
        <button
          aria-label="Dismiss conflict"
          onClick={() => {
            dismissUndo();
            clearError();
          }}
        >
          ×
        </button>
      </div>
    );
  if (lastError && !(suppressCycle && lastError.code === "CYCLE_DETECTED"))
    return (
      <div role="alert" className="ws-line">
        <span>{errorMessage(lastError)}</span>
        <button aria-label="Dismiss error" onClick={clearError}>
          ×
        </button>
      </div>
    );
  if (!undoToast) return null;
  const { actor, label, seq } = undoToast;
  return (
    <div role="status" className="ws-line">
      <span>
        {label}
        {actor && <> · by {actor}</>}
      </span>
      <UndoButton seq={seq} />
      <button aria-label="Dismiss" onClick={dismissUndo}>
        ×
      </button>
    </div>
  );
}
