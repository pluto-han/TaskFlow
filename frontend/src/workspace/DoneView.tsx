import { useEffect, useState } from "react";
import { Check, History, RotateCcw, Trash2 } from "lucide-react";
import { dagApi, type Batch } from "../api/dag";
import { useAuth } from "../auth/AuthProvider";
import { useWorkspace } from "./store";
import { TaskCheck } from "./TaskCheck";
import { UndoButton } from "./UndoSnackbar";

function summary({ before, after }: Batch["effects"]) {
  const changes = [];
  for (const id of new Set([
    ...Object.keys(before.tasks),
    ...Object.keys(after.tasks),
  ])) {
    const prev = before.tasks[id];
    const next = after.tasks[id];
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

function logTone(text: string): "done" | "deleted" | "default" {
  if (text.startsWith("Completed")) return "done";
  if (text.startsWith("Deleted") || text.startsWith("Dropped"))
    return "deleted";
  return "default";
}

export function DoneView({
  onSelect,
  selectedId = "",
}: {
  onSelect: (id: string) => void;
  selectedId?: string;
}) {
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
      <header className="main-head narrow">
        <div className="head-left">
          <h1 className="main-title">Done &amp; History</h1>
        </div>
      </header>
      <div className="main-scroll">
        <div className="settings-page">
          {(["done", "dropped"] as const).map((status) => {
            const tasks = Object.values(board.tasks).filter(
              (t) => t.status === status,
            );
            return (
              <section key={status}>
                <h2 className="group-title">
                  <span>
                    {status === "done" ? "Completed" : "Dropped"} ({tasks.length})
                  </span>
                </h2>
                {tasks.length > 0 ? (
                  <div className="group">
                    {tasks.map((t) => (
                      <div
                        key={t.id}
                        className={`row task ${status}${selectedId === t.id ? " selected" : ""}`}
                      >
                        <div className="row-inner">
                          <TaskCheck
                            status={status}
                            label={`Reopen ${t.title}`}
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
                          />
                          <button
                            type="button"
                            className="task-main"
                            onClick={() => onSelect(t.id)}
                          >
                            <span className="task-title">
                              #{t.number} {t.title}
                            </span>
                            {taskActors[t.id] && (
                              <span className="task-meta">
                                <span className="m-actor">
                                  by {taskActors[t.id]}
                                </span>
                              </span>
                            )}
                          </button>
                          <button
                            type="button"
                            className="text-btn"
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
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="empty">
                    No {status === "done" ? "completed" : "dropped"} tasks yet.
                  </p>
                )}
              </section>
            );
          })}

          <section>
            <h2 className="group-title">
              <span>Recent activity</span>
            </h2>
            {history === null ? (
              <p className="empty" role="alert">
                Could not load history.
              </p>
            ) : !history ? (
              <p className="empty">Loading…</p>
            ) : !history.length ? (
              <p className="empty">No recent activity.</p>
            ) : (
              <div className="group log-list">
                {history.map((batch) => {
                  const text = summary(batch.effects);
                  const tone = logTone(text);
                  return (
                    <div className="row log-row no-hover" key={batch.seq}>
                      <div className="row-inner">
                        <span
                          className={`log-icon${tone !== "default" ? ` ${tone}` : ""}`}
                          aria-hidden="true"
                        >
                          {batch.undo_of_seq ? (
                            <RotateCcw size={15} />
                          ) : tone === "done" ? (
                            <Check size={15} />
                          ) : tone === "deleted" ? (
                            <Trash2 size={15} />
                          ) : (
                            <History size={15} />
                          )}
                        </span>
                        <div className="log-main">
                          <span className="log-title">{text}</span>
                          <span className="log-sub">
                            <span className="mono">#{batch.seq}</span>
                            <time
                              dateTime={new Date(batch.created_at).toISOString()}
                            >
                              {new Date(batch.created_at).toLocaleString(
                                undefined,
                                { timeZone: board.timezone || "UTC" },
                              )}
                            </time>
                            <span className="m-actor">
                              by {batch.actor || "You"}
                            </span>
                            {!!batch.undo_of_seq && (
                              <span>Undo of #{batch.undo_of_seq}</span>
                            )}
                          </span>
                        </div>
                        <UndoButton seq={batch.seq} className="text-btn" />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
