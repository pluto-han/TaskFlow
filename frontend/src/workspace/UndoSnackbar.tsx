import { useState } from "react";
import { X } from "lucide-react";
import { errorMessage } from "../api/client";
import { useWorkspace } from "./store";

export function UndoButton({
  seq,
  className,
}: {
  seq: number;
  className?: string;
}) {
  const { undo } = useWorkspace();
  const [pending, setPending] = useState(false);
  return (
    <button
      type="button"
      className={className}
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
  const {
    undoToast,
    dismissUndo,
    revokedToast,
    dismissRevokedToast,
    lastError,
    clearError,
    refreshSnapshot,
  } = useWorkspace();
  if (revokedToast)
    return (
      <div role="status" className="snackbar">
        <span>Access to &quot;{revokedToast.folderName}&quot; was removed.</span>
        <button
          type="button"
          aria-label="Dismiss access notice"
          onClick={dismissRevokedToast}
        >
          <X size={16} />
        </button>
      </div>
    );
  if (lastError?.code === "UNDO_CONFLICT")
    return (
      <div role="alert" className="snackbar">
        <span>
          Cannot undo this change because the workspace has changed. Check the
          latest tasks.
        </span>
        <button
          type="button"
          onClick={async () => {
            const ok = await refreshSnapshot();
            if (ok) {
              dismissUndo();
              clearError();
            }
          }}
        >
          Refresh
        </button>
        <button
          type="button"
          aria-label="Dismiss conflict"
          onClick={() => {
            dismissUndo();
            clearError();
          }}
        >
          <X size={16} />
        </button>
      </div>
    );
  if (lastError && !(suppressCycle && lastError.code === "CYCLE_DETECTED"))
    return (
      <div role="alert" className="snackbar">
        <span>{errorMessage(lastError)}</span>
        <button type="button" aria-label="Dismiss error" onClick={clearError}>
          <X size={16} />
        </button>
      </div>
    );
  if (!undoToast) return null;
  const { actor, label, seq } = undoToast;
  return (
    <div role="status" className="snackbar">
      <span>
        {label}
        {actor && <> · by {actor}</>}
      </span>
      <UndoButton seq={seq} />
      <button type="button" aria-label="Dismiss" onClick={dismissUndo}>
        <X size={16} />
      </button>
    </div>
  );
}
