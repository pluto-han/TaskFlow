import { useEffect, useState } from "react";
import { dagApi, type Batch } from "../api/dag";
import { useAuth } from "../auth/AuthProvider";
import { useWorkspace } from "./store";
import { UndoButton } from "./UndoSnackbar";

function summary({ before, after }: Batch["effects"]) {
  const changes = [];
  for (const id of new Set([
    ...Object.keys(before.tasks),
    ...Object.keys(after.tasks),
  ])) {
    const prev = before.tasks[id],
      next = after.tasks[id];
    const action = !next
      ? "Deleted"
      : !prev
        ? "Created"
        : prev.status === next.status
          ? "Updated"
          : next.status === "done"
            ? "Completed"
            : next.status === "dropped"
              ? "Dropped"
              : "Reopened";
    changes.push(action + ' "' + (next ?? prev).title + '"');
  }
  if (before.edges.length || after.edges.length)
    changes.push("Changed dependencies");
  if (Object.keys(before.folders).length || Object.keys(after.folders).length)
    changes.push("Changed folders");
  if (
    Object.keys(before.next_order).length ||
    Object.keys(after.next_order).length
  )
    changes.push("Reordered tasks");
  if (before.timezone !== after.timezone) changes.push("Changed time zone");
  return changes.join(" · ") || "Workspace updated";
}

export function DoneView({ onSelect }: { onSelect: (id: string) => void }) {
  const { board, seq, mutate, taskActors, syncState } = useWorkspace();
  const { authorize } = useAuth();
  const [history, setHistory] = useState<Batch[] | null>();
  const loading = syncState === "loading";
  useEffect(() => {
    if (loading) return;
    let active = true;
    authorize(() => dagApi.history()).then(
      ({ batches }) => {
        if (active) setHistory(batches);
      },
      () => {
        if (active) setHistory(null);
      },
    );
    return () => {
      active = false;
    };
  }, [authorize, seq, loading]);
  return (
    <>
      <h1 className="main-title">Done &amp; History</h1>
      {(["done", "dropped"] as const).map((status) => {
        const tasks = Object.values(board.tasks).filter(
          (t) => t.status === status,
        );
        return (
          <section key={status}>
            <h2 className="group-title">
              {status === "done" ? "Completed" : "Dropped"} ({tasks.length})
            </h2>
            <div className="ws-card">
              {tasks.map((t) => (
                <div key={t.id} className="ws-task ws-wrap">
                  <button
                    className="sidebar-item"
                    onClick={() => onSelect(t.id)}
                  >
                    #{t.number} {t.title}
                  </button>
                  {taskActors[t.id] && (
                    <span className="badge">by {taskActors[t.id]}</span>
                  )}
                  <button
                    onClick={() =>
                      void mutate(
                        [
                          {
                            type: "update_task",
                            task: { ...t, status: "open" },
                            expected_version: t.version,
                          },
                        ],
                        'Reopened "' + t.title + '"',
                      )
                    }
                  >
                    Reopen
                  </button>
                </div>
              ))}
            </div>
          </section>
        );
      })}
      <h2 className="group-title">Recent activity</h2>
      {history === null ? (
        <p role="alert">Could not load history.</p>
      ) : !history ? (
        <p>Loading…</p>
      ) : !history.length ? (
        <p>No recent activity.</p>
      ) : (
        <div className="ws-card">
          {history.map((batch) => (
            <div className="ws-task ws-line ws-wrap" key={batch.seq}>
              <div className="ws-activity">
                <div className="meta">
                  <span className="task-number">#{batch.seq}</span>
                  <time dateTime={new Date(batch.created_at).toISOString()}>
                    {new Date(batch.created_at).toLocaleString(undefined, {
                      timeZone: board.timezone || "UTC",
                    })}
                  </time>
                  <span className="badge">by {batch.actor || "You"}</span>
                  {!!batch.undo_of_seq && (
                    <span>Undo of #{batch.undo_of_seq}</span>
                  )}
                </div>
                {summary(batch.effects)}
              </div>
              <UndoButton seq={batch.seq} />
            </div>
          ))}
        </div>
      )}
    </>
  );
}
