import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from "react";
import { AlertTriangle, Lock, X } from "lucide-react";
import { generateUUID } from "../lib/uuid";
import {
  nextTaskSortKey,
  resolveWorkspacePrefs,
  type WorkspaceTask,
} from "./dag";
import {
  folderOptions,
  parseQuickAdd,
  resolveTimezone,
  workspaceDate,
} from "./shortSyntax";
import { useWorkspace } from "./store";
import { TASK_DRAG_MIME } from "./TaskRow";
import {
  computeDownstreamShifts,
  DEFAULT_END_HOUR,
  detectScheduleInversions,
  formatDurationShort,
  formatHourLabel,
  formatMinuteOfDay,
  getActiveDraggedTaskId,
  isScheduled,
  layoutDayEvents,
  PX_PER_HOUR,
  setActiveDraggedTaskId,
  snapMinutes,
  type DownstreamShift,
} from "./timeGrid";

export interface SchedulePanelProps {
  days: string[];
  selectedId?: string;
  onSelect: (id: string) => void;
  startHour?: number;
  endHour?: number;
  showColumnHeaders?: boolean;
}

function nowMinutesInZone(timezone: string): number {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone || "UTC",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(new Date());
    const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
    const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
    return (h % 24) * 60 + m;
  } catch {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  }
}

function formatColHeader(iso: string, today: string) {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const weekday = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
  }).format(dt);
  return { weekday, day: d, isToday: iso === today };
}

export function SchedulePanel({
  days,
  selectedId = "",
  onSelect,
  startHour: startHourProp,
  endHour: endHourProp,
  showColumnHeaders = days.length > 1,
}: SchedulePanelProps) {
  const { board, view, mutate } = useWorkspace();
  const prefs = resolveWorkspacePrefs(board.prefs);
  const startHour = startHourProp ?? Math.floor(prefs.work_start_min / 60);
  const endHour =
    endHourProp ??
    Math.max(
      startHour + 1,
      Math.min(
        24,
        Math.max(DEFAULT_END_HOUR, Math.ceil(prefs.work_end_min / 60)),
      ),
    );
  const use12h = prefs.time_format === "12h";
  const snapStep = prefs.snap_minutes;
  const defaultDur = prefs.default_duration_min;
  const timezone = resolveTimezone(board.timezone);
  const today = workspaceDate(timezone);

  const [nowMin, setNowMin] = useState(() => nowMinutesInZone(timezone));
  const [ghost, setGhost] = useState<{
    day: string;
    startMin: number;
    durationMin: number;
    title: string;
  } | null>(null);
  const [resizing, setResizing] = useState<{
    taskId: string;
    durationMin: number;
  } | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [shiftPrompt, setShiftPrompt] = useState<DownstreamShift[] | null>(
    null,
  );
  const [dragSlot, setDragSlot] = useState<{
    day: string;
    anchorMin: number;
    currentMin: number;
  } | null>(null);
  const [createSlot, setCreateSlot] = useState<{
    day: string;
    startMin: number;
    durationMin: number;
  } | null>(null);
  const [createInput, setCreateInput] = useState("");
  const hoverTimer = useRef<number | undefined>(undefined);
  const folders = useMemo(() => folderOptions(board.folders), [board.folders]);

  async function submitDragCreate(e: FormEvent) {
    e.preventDefault();
    if (!createSlot) return;
    const raw = createInput.trim();
    if (!raw) return;
    const parsed = parseQuickAdd(raw, { folders, today }, "en");
    const title = parsed.title.trim() || raw;
    const folderId = parsed.folderId || "";
    const id = generateUUID();
    const ok = await mutate(
      [
        {
          type: "create_task",
          task: {
            id,
            folder_id: folderId,
            title,
            sort_key: nextTaskSortKey(board.tasks, folderId),
            status: "open",
            priority: parsed.priority,
            estimate_min: parsed.estimateMin ?? createSlot.durationMin,
            due: parsed.due,
            scheduled_date: createSlot.day,
            scheduled_start_min: createSlot.startMin,
            scheduled_duration_min: createSlot.durationMin,
          },
        },
      ],
      `Scheduled "${title}"`,
    );
    if (ok) {
      setCreateSlot(null);
      setCreateInput("");
    }
  }

  useEffect(() => {
    const id = window.setInterval(
      () => setNowMin(nowMinutesInZone(timezone)),
      60_000,
    );
    return () => {
      window.clearInterval(id);
      window.clearTimeout(hoverTimer.current);
    };
  }, [timezone]);

  const hours = useMemo(
    () =>
      Array.from({ length: endHour - startHour }, (_, i) => startHour + i),
    [startHour, endHour],
  );
  const totalHeightPx = hours.length * PX_PER_HOUR;

  const inversions = useMemo(() => detectScheduleInversions(board), [board]);

  const dayEvents = useMemo(() => {
    const byDay = new Map<string, WorkspaceTask[]>();
    for (const day of days) byDay.set(day, []);
    for (const task of Object.values(board.tasks)) {
      if (task.archived || !isScheduled(task)) continue;
      const bucket = byDay.get(task.scheduled_date!);
      if (bucket) bucket.push(task);
    }
    return byDay;
  }, [board.tasks, days]);

  async function commitSchedule(
    task: WorkspaceTask,
    date: string,
    startMin: number,
    durationMin: number,
  ) {
    const clampedDur = Math.max(15, Math.min(1440 - startMin, durationMin));
    const ok = await mutate(
      [
        {
          type: "update_task",
          expected_version: task.version,
          task: {
            ...task,
            scheduled_date: date,
            scheduled_start_min: startMin,
            scheduled_duration_min: clampedDur,
          },
        },
      ],
      `Scheduled "${task.title}" at ${formatMinuteOfDay(startMin)}`,
    );
    if (ok) {
      const shifts = computeDownstreamShifts(
        board,
        task.id,
        date,
        startMin,
        clampedDur,
      );
      if (shifts.length > 0) setShiftPrompt(shifts);
    }
  }

  async function applyDownstreamShifts() {
    if (!shiftPrompt?.length) return;
    const ops = shiftPrompt.map(({ task, nextDate, nextStartMin }) => ({
      type: "update_task" as const,
      expected_version: task.version,
      task: {
        ...task,
        scheduled_date: nextDate,
        scheduled_start_min: nextStartMin,
      },
    }));
    setShiftPrompt(null);
    await mutate(ops, "Shifted downstream tasks");
  }

  function pointerToStartMin(
    e: { clientY: number; altKey: boolean },
    colEl: HTMLElement,
  ) {
    const rect = colEl.getBoundingClientRect();
    const cy = Number.isFinite(e.clientY) ? e.clientY : rect.top;
    const y = Math.max(0, cy - rect.top);
    const rawMin = startHour * 60 + (y / PX_PER_HOUR) * 60;
    return snapMinutes(rawMin, e.altKey ? 5 : snapStep);
  }

  const nowTopPx = ((nowMin - startHour * 60) / 60) * PX_PER_HOUR;
  const showNowLine = nowTopPx >= 0 && nowTopPx <= totalHeightPx;

  return (
    <div
      className={`sched-root${days.length > 1 ? " multi-day" : ""}`}
      data-days={days.length}
    >
      <div className="sched-scroll">
        {showColumnHeaders && (
          <div
            className="sched-col-heads"
            style={{ "--cols": days.length } as CSSProperties}
          >
            <div className="sched-gutter-head" aria-hidden="true" />
            {days.map((iso) => {
              const { weekday, day, isToday } = formatColHeader(iso, today);
              const totalMin = (dayEvents.get(iso) ?? []).reduce(
                (acc, t) => acc + (t.scheduled_duration_min ?? t.estimate_min ?? 60),
                0,
              );
              const hrs = Math.floor(totalMin / 60);
              const rem = totalMin % 60;
              const totalLabel =
                totalMin > 0
                  ? hrs > 0
                    ? `${hrs}h ${String(rem).padStart(2, "0")}m`
                    : `${rem}m`
                  : "";
              return (
                <div
                  key={iso}
                  className={`sched-col-head${isToday ? " today" : ""}`}
                >
                  <span className="sched-col-label">
                    <span className="sched-col-dow">{weekday}</span>{" "}
                    <span className="sched-col-num">{day}</span>
                  </span>
                  {totalLabel && (
                    <span className="sched-col-total">{totalLabel}</span>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div
          className="sched-grid"
          style={
            {
              "--cols": days.length,
              height: totalHeightPx,
            } as CSSProperties
          }
        >
          <div className="sched-gutter" aria-hidden="true">
            {hours.map((h, i) => (
              <div
                key={h}
                className="sched-hour-label"
                style={{ top: i * PX_PER_HOUR }}
              >
                {formatHourLabel(h, use12h)}
              </div>
            ))}
          </div>

          {days.map((day) => {
            const tasks = dayEvents.get(day) ?? [];
            const rawEvents = tasks.map((t) => ({
              id: t.id,
              startMin: t.scheduled_start_min!,
              durationMin:
                resizing && resizing.taskId === t.id
                  ? resizing.durationMin
                  : t.scheduled_duration_min!,
            }));
            if (ghost && ghost.day === day) {
              rawEvents.push({
                id: "__ghost__",
                startMin: ghost.startMin,
                durationMin: ghost.durationMin,
              });
            }
            const placed = layoutDayEvents(rawEvents, startHour, PX_PER_HOUR);

            return (
              <div
                key={day}
                className={`sched-day-col${day === today ? " is-today" : ""}`}
                data-day={day}
                onDragOver={(e) => {
                  if (!e.dataTransfer.types.includes(TASK_DRAG_MIME)) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  const startMin = pointerToStartMin(e, e.currentTarget);
                  const dragId = getActiveDraggedTaskId();
                  const dragTask = dragId ? board.tasks[dragId] : undefined;
                  const dragDur = dragTask
                    ? dragTask.scheduled_duration_min ||
                      dragTask.estimate_min ||
                      defaultDur
                    : defaultDur;
                  if (
                    !ghost ||
                    ghost.day !== day ||
                    ghost.startMin !== startMin ||
                    ghost.durationMin !== dragDur
                  ) {
                    setGhost({
                      day,
                      startMin,
                      durationMin: dragDur,
                      title: dragTask?.title || "Drop to schedule",
                    });
                  }
                }}
                onDragLeave={(e) => {
                  if (
                    !e.currentTarget.contains(e.relatedTarget as Node | null)
                  ) {
                    setGhost(null);
                  }
                }}
                onDrop={(e) => {
                  const taskId =
                    e.dataTransfer.getData(TASK_DRAG_MIME) ||
                    getActiveDraggedTaskId() ||
                    "";
                  setActiveDraggedTaskId(null);
                  setGhost(null);
                  if (!taskId) return;
                  const task = board.tasks[taskId];
                  if (!task) return;
                  e.preventDefault();
                  const startMin = pointerToStartMin(e, e.currentTarget);
                  const dur =
                    task.scheduled_duration_min ||
                    task.estimate_min ||
                    defaultDur;
                  void commitSchedule(task, day, startMin, dur);
                }}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  if (
                    (e.target as HTMLElement).closest(
                      ".sched-block, .sched-drag-create-pop",
                    )
                  ) {
                    return;
                  }
                  if (createSlot) {
                    setCreateSlot(null);
                    setCreateInput("");
                    return;
                  }
                  e.currentTarget.setPointerCapture?.(e.pointerId);
                  const startMin = pointerToStartMin(e, e.currentTarget);
                  setDragSlot({
                    day,
                    anchorMin: startMin,
                    currentMin: startMin + snapStep,
                  });
                }}
                onPointerMove={(e) => {
                  if (!dragSlot || dragSlot.day !== day) return;
                  const cur = pointerToStartMin(e, e.currentTarget);
                  setDragSlot((prev) =>
                    prev && prev.day === day ? { ...prev, currentMin: cur } : prev,
                  );
                }}
                onPointerUp={(e) => {
                  if (!dragSlot || dragSlot.day !== day) return;
                  e.currentTarget.releasePointerCapture?.(e.pointerId);
                  const cur = pointerToStartMin(e, e.currentTarget);
                  const startMin = Math.min(dragSlot.anchorMin, cur);
                  const endMin = Math.max(dragSlot.anchorMin, cur);
                  const durationMin = Math.max(
                    snapStep,
                    Math.min(endHour * 60 - startMin, endMin - startMin || defaultDur),
                  );
                  setDragSlot(null);
                  setCreateSlot({ day, startMin, durationMin });
                  setCreateInput("");
                }}
                onPointerCancel={() => {
                  setDragSlot(null);
                }}
              >
                {hours.map((h, i) => (
                  <div
                    key={h}
                    className="sched-hour-line"
                    style={{ top: i * PX_PER_HOUR }}
                  />
                ))}

                {day === today && showNowLine && (
                  <div
                    className="sched-now-line"
                    style={{ top: nowTopPx }}
                    aria-hidden="true"
                  >
                    <span className="sched-now-dot" />
                  </div>
                )}

                {(() => {
                  const activeSel =
                    dragSlot?.day === day
                      ? {
                          startMin: Math.min(dragSlot.anchorMin, dragSlot.currentMin),
                          durationMin: Math.max(
                            snapStep,
                            Math.abs(dragSlot.currentMin - dragSlot.anchorMin),
                          ),
                        }
                      : createSlot?.day === day
                        ? {
                            startMin: createSlot.startMin,
                            durationMin: createSlot.durationMin,
                          }
                        : null;
                  if (!activeSel) return null;
                  const topPx =
                    ((activeSel.startMin - startHour * 60) / 60) * PX_PER_HOUR;
                  const heightPx = Math.max(
                    24,
                    (activeSel.durationMin / 60) * PX_PER_HOUR,
                  );
                  return (
                    <>
                      <div
                        className="sched-drag-select"
                        style={{ top: topPx, height: heightPx }}
                        aria-hidden="true"
                      >
                        <span>
                          {formatMinuteOfDay(activeSel.startMin, use12h)} –{" "}
                          {formatMinuteOfDay(
                            activeSel.startMin + activeSel.durationMin,
                            use12h,
                          )}{" "}
                          ({formatDurationShort(activeSel.durationMin)})
                        </span>
                      </div>
                      {createSlot?.day === day && (
                        <form
                          className="sched-drag-create-pop"
                          role="dialog"
                          aria-label="Quick create scheduled task"
                          style={{ top: topPx + heightPx + 6 }}
                          onSubmit={submitDragCreate}
                          onPointerDown={(e) => e.stopPropagation()}
                        >
                          <div className="sdc-head">
                            <span>
                              {formatMinuteOfDay(createSlot.startMin, use12h)} –{" "}
                              {formatMinuteOfDay(
                                createSlot.startMin + createSlot.durationMin,
                                use12h,
                              )}
                            </span>
                            <button
                              type="button"
                              className="icon-btn sm"
                              aria-label="Cancel quick create"
                              onClick={() => {
                                setCreateSlot(null);
                                setCreateInput("");
                              }}
                            >
                              <X size={13} />
                            </button>
                          </div>
                          <input
                            autoFocus
                            type="text"
                            aria-label="Scheduled task title"
                            placeholder="Task title… (@folder !high)"
                            value={createInput}
                            onChange={(e) => setCreateInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Escape") {
                                e.preventDefault();
                                setCreateSlot(null);
                                setCreateInput("");
                              }
                            }}
                          />
                        </form>
                      )}
                    </>
                  );
                })()}

                {placed.map((p) => {
                  const blockStyle: CSSProperties = {
                    top: p.topPx,
                    height: p.heightPx,
                    left: `calc(${p.leftPct}% + 2.5px)`,
                    width: `calc(${p.widthPct}% - 5px)`,
                  };

                  if (p.id === "__ghost__") {
                    return (
                      <div
                        key="__ghost__"
                        className="sched-ghost"
                        style={blockStyle}
                        aria-hidden="true"
                      >
                        <span>
                          {formatMinuteOfDay(p.startMin, use12h)} –{" "}
                          {formatMinuteOfDay(p.startMin + p.durationMin, use12h)}
                        </span>
                      </div>
                    );
                  }

                  const task = board.tasks[p.id];
                  if (!task) return null;
                  const status = view.summary[p.id]?.status ?? "ready";
                  const invertedPreds = inversions.get(p.id);
                  const isShort = p.durationMin <= 45;
                  const folderColor = board.folders[task.folder_id]?.color;

                  return (
                    <div
                      key={p.id}
                      role="button"
                      tabIndex={0}
                      className={[
                        "sched-block",
                        status,
                        isShort && "short",
                        selectedId === p.id && "selected",
                        invertedPreds?.length && "inverted",
                        p.clipped && "clipped",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      data-clipped={p.clipped ? "true" : undefined}
                      style={{
                        ...blockStyle,
                        ...(folderColor
                          ? ({ "--block-accent": folderColor } as CSSProperties)
                          : {}),
                      }}
                      draggable
                      onDragStart={(e) => {
                        setActiveDraggedTaskId(task.id);
                        e.dataTransfer.setData(TASK_DRAG_MIME, task.id);
                        e.dataTransfer.setData("text/plain", task.title);
                        e.dataTransfer.effectAllowed = "move";
                      }}
                      onDragEnd={() => {
                        setActiveDraggedTaskId(null);
                      }}
                      onClick={() => onSelect(p.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onSelect(p.id);
                        }
                      }}
                      onMouseEnter={() => {
                        window.clearTimeout(hoverTimer.current);
                        hoverTimer.current = window.setTimeout(
                          () => setHoveredId(p.id),
                          250,
                        );
                      }}
                      onMouseLeave={() => {
                        window.clearTimeout(hoverTimer.current);
                        setHoveredId((cur) => (cur === p.id ? null : cur));
                      }}
                    >
                      <div className="sched-block-head">
                        <span className="sched-block-title">{task.title}</span>
                        {status === "waiting" && (
                          <Lock
                            size={11}
                            className="sched-block-ic"
                            aria-label="Waiting on prerequisite"
                          />
                        )}
                        {invertedPreds && invertedPreds.length > 0 && (
                          <AlertTriangle
                            size={11}
                            className="sched-block-warn"
                            aria-label="Scheduled before prerequisite ends"
                          />
                        )}
                      </div>
                      {!isShort && (
                        <span className="sched-block-time">
                          {formatMinuteOfDay(p.startMin, use12h)} –{" "}
                          {formatMinuteOfDay(p.startMin + p.durationMin, use12h)}
                        </span>
                      )}

                      {hoveredId === p.id && (
                        <div className="sched-hover-card" role="tooltip">
                          <strong>{task.title}</strong>
                          <span>
                            {formatMinuteOfDay(p.startMin, use12h)} –{" "}
                            {formatMinuteOfDay(
                              p.startMin + p.durationMin,
                              use12h,
                            )}{" "}
                            ({formatDurationShort(p.durationMin)})
                          </span>
                          {invertedPreds && invertedPreds.length > 0 && (
                            <span className="sched-hover-warn">
                              Scheduled before prerequisite ends
                            </span>
                          )}
                        </div>
                      )}

                      {p.clipped && (
                        <span
                          className="sched-clipped-badge"
                          title="Extends past midnight"
                          aria-label="Extends past midnight"
                        >
                          ↓
                        </span>
                      )}

                      <div
                        className="sched-resize-handle"
                        aria-hidden="true"
                        onClick={(e) => e.stopPropagation()}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          e.preventDefault();
                          const startY = e.clientY;
                          const origDur = p.durationMin;
                          const target = e.currentTarget;
                          target.setPointerCapture(e.pointerId);
                          let latestDur = origDur;

                          const onMove = (ev: PointerEvent) => {
                            const deltaMin =
                              ((ev.clientY - startY) / PX_PER_HOUR) * 60;
                            const step = ev.altKey ? 5 : snapStep;
                            latestDur = Math.max(
                              15,
                              Math.min(
                                1440 - p.startMin,
                                Math.round((origDur + deltaMin) / step) * step,
                              ),
                            );
                            setResizing({
                              taskId: p.id,
                              durationMin: latestDur,
                            });
                          };
                          const onUp = () => {
                            target.removeEventListener("pointermove", onMove);
                            target.removeEventListener("pointerup", onUp);
                            setResizing(null);
                            if (latestDur !== origDur) {
                              void commitSchedule(
                                task,
                                day,
                                p.startMin,
                                latestDur,
                              );
                            }
                          };
                          target.addEventListener("pointermove", onMove);
                          target.addEventListener("pointerup", onUp);
                        }}
                      />
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      {shiftPrompt && shiftPrompt.length > 0 && (
        <div className="sched-shift-banner" role="status">
          <span>
            {shiftPrompt.length === 1
              ? `Now ends after follow-up "${shiftPrompt[0].task.title}" (${shiftPrompt[0].nextDate} ${formatMinuteOfDay(shiftPrompt[0].nextStartMin)})`
              : `Now ends after ${shiftPrompt.length} follow-up tasks (starting with "${shiftPrompt[0].task.title}")`}
          </span>
          <button
            type="button"
            className="text-btn"
            onClick={() => void applyDownstreamShifts()}
          >
            {shiftPrompt.length === 1
              ? "Move follow-up"
              : `Move ${shiftPrompt.length} follow-ups`}
          </button>
          <button
            type="button"
            className="text-btn"
            onClick={() => setShiftPrompt(null)}
          >
            Keep as is
          </button>
        </div>
      )}
    </div>
  );
}
