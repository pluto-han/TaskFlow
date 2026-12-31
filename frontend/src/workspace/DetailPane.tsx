import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useInRouterContext, useNavigate } from "react-router";
import {
  ArrowUpRight,
  Bell,
  Calendar,
  CalendarArrowRight,
  Check,
  ChevronRight,
  CornerLeftUp,
  Ellipsis,
  Flag,
  Folder,
  FolderInput,
  Hourglass,
  Plus,
  Repeat,
  Search,
  Timer,
  Trash2,
  UserPlus,
  X,
  XCircle,
} from "lucide-react";
import { notificationsApi } from "../api/notifications";
import { useAuth } from "../auth/AuthProvider";
import {
  findPath,
  isTaskViewer,
  nextTaskSortKey,
  resolveFolderMembers,
  type TaskPriority,
  type WorkspaceTask,
} from "./dag";
import { CustomDeferPopover } from "./CustomDeferPopover";
import { DateRepeatDialog } from "./DateRepeatDialog";
import { FolderIcon } from "./folderIcons";
import { MemberAvatar } from "./MemberAvatar";
import { buildCompleteTaskPatch, describeRepeatRule } from "./repeat";
import { folderOptions, plusDays, workspaceDate } from "./shortSyntax";
import { useWorkspace } from "./store";
import { TaskCheck } from "./TaskCheck";
import {
  formatDurationShort,
  formatMinuteOfDay,
  hasPlannedDate,
  isScheduled,
} from "./timeGrid";

const Preview = lazy(async () => {
  const [{ default: Markdown }, { default: gfm }] = await Promise.all([
    import("react-markdown"),
    import("remark-gfm"),
  ]);
  return {
    default: ({ text }: { text: string }) => (
      <Markdown skipHtml disallowedElements={["img"]} remarkPlugins={[gfm]}>
        {text}
      </Markdown>
    ),
  };
});

interface Props {
  taskId: string;
  onClose: () => void;
  onSelect: (id: string) => void;
}

function RevealFolderButton({
  folderId,
  taskId,
}: {
  folderId: string;
  taskId: string;
}) {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      className="icon-btn sm"
      aria-label="Reveal in folder"
      title="Reveal in folder"
      onClick={() => navigate(`/folders/${folderId}?task=${taskId}`)}
    >
      <ArrowUpRight size={15} />
    </button>
  );
}

function NotificationSettingsLink() {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      className="d-reminder-link"
      onClick={() => navigate("/workspace/settings?tab=notifications")}
    >
      Settings → Notifications
    </button>
  );
}

export function DetailPane(props: Props) {
  const { board } = useWorkspace();
  const [motion, setMotion] = useState<"" | "from-pred" | "from-succ">("");
  const task = board.tasks[props.taskId];
  if (!task) return null;
  return (
    <Editor
      key={task.id}
      task={task}
      motion={motion}
      onJump={(nextId, dir) => {
        setMotion(dir);
        props.onSelect(nextId);
      }}
      {...props}
    />
  );
}

function Editor({
  task,
  motion,
  onClose,
  onJump,
}: Props & {
  task: WorkspaceTask;
  motion: "" | "from-pred" | "from-succ";
  onJump: (id: string, dir: "from-pred" | "from-succ") => void;
}) {
  const { board, view, mutate, storageMode } = useWorkspace();
  const { authorize } = useAuth();
  const inRouter = useInRouterContext();
  const [editing, setEditing] = useState(false);
  const [remoteChannelConnected, setRemoteChannelConnected] = useState<
    boolean | null
  >(null);
  const hasReminder = task.reminder != null;
  const noReminderChannel =
    hasReminder &&
    (storageMode === "local" || remoteChannelConnected === false);
  useEffect(() => {
    if (!hasReminder || storageMode === "local") return;
    let active = true;
    const ac = new AbortController();
    void Promise.allSettled([
      authorize((auth) => notificationsApi.discord.status(auth, ac.signal)),
      authorize((auth) => notificationsApi.telegram.status(auth, ac.signal)),
    ]).then(([discord, telegram]) => {
      if (!active) return;
      if (
        discord.status === "fulfilled" &&
        telegram.status === "fulfilled" &&
        typeof discord.value?.bound === "boolean" &&
        typeof telegram.value?.bound === "boolean"
      ) {
        setRemoteChannelConnected(
          (discord.value.bound && discord.value.channel_enabled) ||
            (telegram.value.bound && telegram.value.channel_enabled),
        );
      }
    });
    return () => {
      active = false;
      ac.abort();
    };
  }, [hasReminder, storageMode, authorize]);
  const [openMenu, setOpenMenu] = useState<
    | "addChip"
    | "assignee"
    | "priority"
    | "reminder"
    | "schedule"
    | "estimate"
    | "defer"
    | "customDefer"
    | "more"
    | null
  >(null);
  const readOnly = isTaskViewer(board, task);
  const folderMembers = task.folder_id
    ? resolveFolderMembers(board, task.folder_id)
    : [];
  const memberById = new Map(folderMembers.map((m) => [m.user_id, m]));
  const currentAssignees = (task.assignees ?? [])
    .map((uid) => memberById.get(uid))
    .filter((m): m is NonNullable<typeof m> => Boolean(m));

  async function setAssignees(assigneeIds: string[]) {
    if (readOnly) return;
    await mutate(
      [
        {
          type: "set_task_assignees",
          task_id: task.id,
          assignee_ids: assigneeIds,
        },
      ],
      assigneeIds.length ? "Updated assignees" : "Cleared assignees",
    );
  }
  const [schedDateInput, setSchedDateInput] = useState("");
  const [schedIncludeTime, setSchedIncludeTime] = useState(false);
  const [schedTimeInput, setSchedTimeInput] = useState("10:00");
  const [schedDurInput, setSchedDurInput] = useState(60);
  const [estInput, setEstInput] = useState("");
  const [dateModal, setDateModal] = useState<"due" | "start" | null>(null);
  const [repeatModalOpen, setRepeatModalOpen] = useState(false);
  const [dateInput, setDateInput] = useState("");
  const today = workspaceDate(board.timezone);
  const [depPicker, setDepPicker] = useState<"before" | "after" | null>(null);
  const [depQuery, setDepQuery] = useState("");
  const [depFolderId, setDepFolderId] = useState("");
  const [folderPicker, setFolderPicker] = useState(false);

  const deleteDialog = useRef<HTMLDialogElement>(null);
  const dateDialog = useRef<HTMLDialogElement>(null);
  const depDialog = useRef<HTMLDialogElement>(null);
  const folderDialog = useRef<HTMLDialogElement>(null);
  const mdArea = useRef<HTMLTextAreaElement>(null);
  const mdCancelled = useRef(false);

  useEffect(() => {
    if (!openMenu) return;
    function onDocClick(e: MouseEvent) {
      if (!(e.target as Element | null)?.closest("[data-detail-menu]"))
        setOpenMenu(null);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpenMenu(null);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [openMenu]);

  const schedulePopover = (
    <div
      className="menu detail-inline-pop"
      role="dialog"
      aria-label="Edit schedule"
      style={{ top: "100%", left: 0, marginTop: 6 }}
    >
      <div className="dip-presets">
        {(
          [
            ["Today", today],
            ["Tomorrow", plusDays(today, 1)],
            ["Next week", plusDays(today, 7)],
          ] as const
        ).map(([label, iso]) => (
          <button
            key={label}
            type="button"
            className={`chip${schedDateInput === iso ? " on" : ""}`}
            onClick={() => setSchedDateInput(iso)}
          >
            {label}
          </button>
        ))}
      </div>
      <label className="dip-field">
        <span>Date</span>
        <input
          type="date"
          aria-label="Schedule date"
          value={schedDateInput}
          onChange={(e) => setSchedDateInput(e.target.value)}
        />
      </label>
      <label className="dip-check">
        <input
          type="checkbox"
          aria-label="Include time slot"
          checked={schedIncludeTime}
          onChange={(e) => setSchedIncludeTime(e.target.checked)}
        />
        <span>Include time slot</span>
      </label>
      {schedIncludeTime && (
        <>
          <label className="dip-field">
            <span>Start</span>
            <input
              type="time"
              aria-label="Schedule start time"
              value={schedTimeInput}
              onChange={(e) => setSchedTimeInput(e.target.value)}
            />
          </label>
          <label className="dip-field">
            <span>Duration</span>
            <select
              aria-label="Schedule duration"
              value={schedDurInput}
              onChange={(e) => setSchedDurInput(Number(e.target.value))}
            >
              {Array.from(
                new Set([
                  15,
                  30,
                  45,
                  60,
                  90,
                  120,
                  180,
                  ...(schedDurInput > 0 ? [schedDurInput] : []),
                ]),
              )
                .sort((a, b) => a - b)
                .map((m) => (
                  <option key={m} value={m}>
                    {formatDurationShort(m)}
                  </option>
                ))}
            </select>
          </label>
        </>
      )}
      <div className="dip-actions">
        {hasPlannedDate(task) && (
          <button
            type="button"
            className="text-btn danger-text dip-clear"
            onClick={() => {
              setOpenMenu(null);
              void update(
                {
                  scheduled_date: "",
                  scheduled_start_min: null,
                  scheduled_duration_min: null,
                  start_date: "",
                },
                "Unscheduled",
              );
            }}
          >
            Clear
          </button>
        )}
        <button
          type="button"
          className="filled-btn sm dip-save"
          onClick={() => {
            const [hh, mm] = schedTimeInput.split(":").map(Number);
            const startMin =
              (Number.isFinite(hh) ? hh : 10) * 60 +
              (Number.isFinite(mm) ? mm : 0);
            setOpenMenu(null);
            void update(
              {
                scheduled_date: schedDateInput || today,
                scheduled_start_min: schedIncludeTime ? startMin : null,
                scheduled_duration_min: schedIncludeTime
                  ? Math.max(15, schedDurInput)
                  : null,
                start_date: "",
              },
              "Scheduled",
            );
          }}
        >
          Save
        </button>
      </div>
    </div>
  );

  const estimatePopover = (
    <div
      className="menu detail-inline-pop"
      role="dialog"
      aria-label="Edit estimate"
      style={{ top: "100%", left: 0, marginTop: 4 }}
    >
      <div className="dip-presets">
        {[15, 30, 45, 60, 90, 120].map((m) => (
          <button
            key={m}
            type="button"
            className="chip"
            onClick={() => {
              setOpenMenu(null);
              void update({ estimate_min: m }, "Updated estimate");
            }}
          >
            {formatDurationShort(m)}
          </button>
        ))}
      </div>
      <label className="dip-field">
        <span>Minutes</span>
        <input
          type="number"
          min={1}
          max={1440}
          aria-label="Estimate minutes"
          value={estInput}
          onChange={(e) => setEstInput(e.target.value)}
        />
      </label>
      <div className="dip-actions">
        {Boolean(task.estimate_min) && (
          <button
            type="button"
            className="text-btn danger-text"
            onClick={() => {
              setOpenMenu(null);
              void update({ estimate_min: null }, "Cleared estimate");
            }}
          >
            Clear
          </button>
        )}
        <button
          type="button"
          className="filled-btn sm"
          onClick={() => {
            const parsed = Number(estInput);
            if (Number.isFinite(parsed) && parsed > 0) {
              setOpenMenu(null);
              void update(
                { estimate_min: Math.min(1440, Math.round(parsed)) },
                "Updated estimate",
              );
            }
          }}
        >
          Save
        </button>
      </div>
    </div>
  );

  const { id, title, version, status } = task;
  const summary = view.summary[id];
  const { status: state, effective_deadline: deadline, waiting_on } = summary;
  const own = task.due_from || task.due;
  const inherited =
    deadline !==
    (own.length === 10 ? own + (task.due_from ? "T00:00" : "T24:00") : own);

  const parents = board.edges
    .filter((e) => e.after_id === id && board.tasks[e.before_id])
    .map((e) => e.before_id);
  const children = board.edges
    .filter((e) => e.before_id === id && board.tasks[e.after_id])
    .map((e) => e.after_id);
  const open = status === "open";
  const folders = folderOptions(board.folders);
  const currentFolderPath =
    folders.find((f) => f.id === task.folder_id)?.path ?? "Folders";

  function update(patch: Partial<WorkspaceTask>, action = "Updated") {
    return mutate(
      [
        {
          type: "update_task",
          task: { ...task, ...patch },
          expected_version: version,
        },
      ],
      action + ' "' + title + '"',
    );
  }

  function togglePrimary() {
    if (open && task.paused) {
      void update({ paused: false, block_note: "" }, "Resumed");
    } else if (open) {
      const { patch, label } = buildCompleteTaskPatch(
        task,
        today,
        board.prefs?.week_start ?? "monday",
      );
      void mutate(
        [
          {
            type: "update_task",
            task: { ...task, ...patch },
            expected_version: version,
          },
        ],
        label,
      );
    } else {
      void update({ status: "open" }, "Reopened");
    }
  }

  function mutateDependency(
    before_id: string,
    after_id: string,
    add: boolean,
  ) {
    void mutate(
      [
        {
          type: add ? "add_dependency" : "remove_dependency",
          edge: { before_id, after_id },
        },
      ],
      add ? "Added dependency" : "Removed dependency",
    );
  }

  function openDatePicker(kind: "due" | "start") {
    setOpenMenu(null);
    setDateModal(kind);
    setDateInput(kind === "due" ? task.due.slice(0, 10) : task.start_date);
    requestAnimationFrame(() => dateDialog.current?.showModal());
  }

  function saveDate(value: string) {
    if (dateModal === "due") {
      void update({ due: value ? value + task.due.slice(10) : "" });
    } else if (dateModal === "start") {
      void update({ start_date: value });
    }
    dateDialog.current?.close();
    setDateModal(null);
  }

  function openDepPicker(dir: "before" | "after") {
    setDepPicker(dir);
    setDepQuery("");
    setDepFolderId(
      task.folder_id && board.folders[task.folder_id] ? task.folder_id : "",
    );
    requestAnimationFrame(() => depDialog.current?.showModal());
  }

  function openFolderPicker() {
    setOpenMenu(null);
    setFolderPicker(true);
    requestAnimationFrame(() => folderDialog.current?.showModal());
  }

  const dueDay = task.due.slice(0, 10);
  const dueChipClass =
    open && dueDay && dueDay < today
      ? "overdue"
      : open && dueDay === today
        ? "today"
        : "";

  const predLive = parents.some((p) => view.summary[p]?.status === "ready");
  const succLive = state === "ready";

  const depPickerView = depPicker
    ? (() => {
        const folderPathById = new Map(folders.map((f) => [f.id, f.path]));
        const allCandidates = Object.values(board.tasks)
          .filter((t) => {
            if (t.id === id || t.archived) return false;
            if (depPicker === "before" && parents.includes(t.id)) return false;
            if (depPicker === "after" && children.includes(t.id)) return false;
            return true;
          })
          .sort(
            (a, b) =>
              a.sort_key.localeCompare(b.sort_key) ||
              a.title.localeCompare(b.title),
          );

        const isLoop = (candidateId: string) =>
          depPicker === "before"
            ? Boolean(findPath(board.edges, id, candidateId))
            : Boolean(findPath(board.edges, candidateId, id));

        const q = depQuery.trim().toLowerCase();
        if (q) {
          const matches = allCandidates
            .filter((t) => {
              const folderLabel =
                t.folder_id && folderPathById.has(t.folder_id)
                  ? folderPathById.get(t.folder_id)!
                  : "Top level";
              return (
                t.title.toLowerCase().includes(q) ||
                folderLabel.toLowerCase().includes(q)
              );
            })
            .map((t) => ({
              task: t,
              folderLabel:
                t.folder_id && folderPathById.has(t.folder_id)
                  ? folderPathById.get(t.folder_id)!
                  : "Top level",
              makesLoop: isLoop(t.id),
            }));
          return {
            mode: "search" as const,
            heading: "Search results",
            canGoUp: false,
            parentFolderId: "",
            subfolders: [] as {
              id: string;
              name: string;
              color?: string;
              icon?: string;
              count: number;
            }[],
            tasks: matches,
          };
        }

        const activeFolderId =
          depFolderId && board.folders[depFolderId] ? depFolderId : "";

        // Count candidate options per folder subtree so child folders show "N options"
        const subtreeCounts = new Map<string, number>();
        for (const t of allCandidates) {
          let cur =
            t.folder_id && board.folders[t.folder_id] ? t.folder_id : "";
          const seen = new Set<string>();
          while (cur && !seen.has(cur)) {
            seen.add(cur);
            subtreeCounts.set(cur, (subtreeCounts.get(cur) ?? 0) + 1);
            cur = board.folders[cur]?.parent_id ?? "";
          }
        }

        const subfolders = Object.values(board.folders)
          .filter(
            (f) =>
              (f.parent_id || "") === activeFolderId &&
              (subtreeCounts.get(f.id) ?? 0) > 0,
          )
          .sort(
            (a, b) =>
              (a.sort_key ?? "").localeCompare(b.sort_key ?? "") ||
              a.name.localeCompare(b.name),
          )
          .map((f) => ({
            id: f.id,
            name: f.name,
            color: f.color,
            icon: f.icon,
            count: subtreeCounts.get(f.id) ?? 0,
          }));

        const directTasks = allCandidates
          .filter((t) => {
            const fid =
              t.folder_id && board.folders[t.folder_id] ? t.folder_id : "";
            return fid === activeFolderId;
          })
          .map((t) => ({
            task: t,
            folderLabel: "",
            makesLoop: isLoop(t.id),
          }));

        return {
          mode: "browse" as const,
          heading: activeFolderId
            ? board.folders[activeFolderId].name
            : "Top level",
          canGoUp: Boolean(activeFolderId),
          parentFolderId: activeFolderId
            ? (board.folders[activeFolderId]?.parent_id ?? "")
            : "",
          subfolders,
          tasks: directTasks,
        };
      })()
    : null;

  return (
    <section className={`detail${motion ? ` ${motion}` : ""}`}>
      <div className="d-body">
        <header className="d-crumb">
          <div className="d-where">
            <button
              type="button"
              className="d-path"
              aria-label="Move to folder"
              disabled={readOnly}
              onClick={readOnly ? undefined : openFolderPicker}
            >
              <span
                style={
                  board.folders[task.folder_id]?.color
                    ? { color: board.folders[task.folder_id].color }
                    : undefined
                }
                aria-hidden="true"
              >
                <FolderIcon
                  name={board.folders[task.folder_id]?.icon}
                  size={14}
                />
              </span>
              <span>{currentFolderPath}</span>
            </button>
            {inRouter && task.folder_id && (
              <RevealFolderButton folderId={task.folder_id} taskId={id} />
            )}
          </div>
          <button
            type="button"
            className="icon-btn sm"
            aria-label="Close task"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </header>

        {parents.length > 0 && (
          <div
            className={`d-links pred${predLive ? " live" : ""}`}
            role="group"
            aria-label="Prerequisites"
          >
            <p className="d-links-head">
              Prerequisites <span>{parents.length}</span>
            </p>
            {parents.map((p) => {
              const other = board.tasks[p];
              const otherStatus = view.summary[p]?.status ?? "waiting";
              return (
                <div key={p} className={`d-link dep ${otherStatus}`}>
                  <span className="d-link-dot" aria-hidden="true">
                    <span className={`dot ${otherStatus}`} />
                  </span>
                  <button
                    type="button"
                    className="dep-main"
                    onClick={() => onJump(p, "from-pred")}
                  >
                    <span className="dep-title">{other.title}</span>
                  </button>
                  {!readOnly && (
                    <button
                      type="button"
                      className="icon-btn sm"
                      aria-label={"Remove " + other.title}
                      onClick={() => mutateDependency(p, id, false)}
                    >
                      <X size={15} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div
          className={`d-head${children.length > 0 ? " to" : ""}${children.length > 0 && succLive ? " live" : ""}`}
        >
          <TaskCheck
            size="lg"
            status={state}
            label="Toggle completion"
            disabled={readOnly}
            onClick={readOnly ? undefined : togglePrimary}
          />
          <div className="d-title-wrap">
            <textarea
              key={title}
              rows={1}
              className="title-edit"
              aria-label="Title"
              readOnly={readOnly}
              defaultValue={title}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  e.currentTarget.blur();
                }
              }}
              onBlur={(e) => {
                if (readOnly) return;
                const value = e.target.value.trim();
                if (value && value !== title) void update({ title: value });
                else e.target.value = title;
              }}
            />
            <div className="d-status">
              <span className={`pill ${state}`} data-status={state}>
                {state === "paused" ? (
                  <>
                    <Hourglass size={11} aria-hidden="true" /> Blocked
                  </>
                ) : (
                  state
                )}
              </span>
              {waiting_on > 0 && (
                <span>
                  {waiting_on === 1
                    ? "1 prerequisite not done"
                    : `${waiting_on} prerequisites not done`}
                </span>
              )}
              {inherited && deadline && (
                <span>
                  Follow-up{" "}
                  {deadline.replace(/T24:00$/, "").replace("T", " ")}
                </span>
              )}
            </div>
            {task.paused && task.block_note && (
              <div className="d-block-note" role="note">
                <Hourglass size={12} aria-hidden="true" />
                <span>{task.block_note}</span>
              </div>
            )}

            <div className="d-chips" style={{ position: "relative" }}>
              {task.due ? (
                <button
                  type="button"
                  className={`set-chip${dueChipClass ? ` ${dueChipClass}` : ""}`}
                  disabled={readOnly}
                  onClick={() => openDatePicker("due")}
                >
                  <Timer size={14} />
                  <span>{task.due.replace("T", " ")}</span>
                </button>
              ) : (
                open &&
                !readOnly && (
                  <button
                    type="button"
                    className="set-chip ghost"
                    onClick={() => openDatePicker("due")}
                  >
                    <Timer size={14} />
                    <span>Due date</span>
                  </button>
                )
              )}

              {folderMembers.length > 0 && (
                <div style={{ position: "relative" }} data-detail-menu>
                  <button
                    type="button"
                    className={`set-chip${currentAssignees.length === 0 ? " ghost" : ""}`}
                    aria-label="Assignee"
                    aria-haspopup="menu"
                    aria-expanded={openMenu === "assignee"}
                    disabled={readOnly}
                    onClick={() =>
                      setOpenMenu(openMenu === "assignee" ? null : "assignee")
                    }
                  >
                    {currentAssignees.length > 0 ? (
                      <>
                        <MemberAvatar
                          handle={currentAssignees[0].handle}
                          size={16}
                        />
                        <span>
                          @{currentAssignees[0].handle}
                          {currentAssignees.length > 1
                            ? ` +${currentAssignees.length - 1}`
                            : ""}
                        </span>
                      </>
                    ) : (
                      <>
                        <UserPlus size={13} />
                        <span>Assignee</span>
                      </>
                    )}
                  </button>
                  {!readOnly && openMenu === "assignee" && (
                    <div
                      className="menu ws-assignee-menu"
                      role="menu"
                      aria-label="Assign member"
                      style={{ top: "100%", left: 0, marginTop: 4 }}
                    >
                      <button
                        type="button"
                        role="menuitem"
                        className="ws-assignee-option"
                        onClick={() => {
                          setOpenMenu(null);
                          void setAssignees([]);
                        }}
                      >
                        <span>Unassigned</span>
                        {currentAssignees.length === 0 && (
                          <Check size={14} className="check-mark" />
                        )}
                      </button>
                      <div className="menu-line" />
                      {folderMembers.map((member) => {
                        const assigned = (task.assignees ?? []).includes(
                          member.user_id,
                        );
                        return (
                          <button
                            key={member.user_id}
                            type="button"
                            role="menuitem"
                            className="ws-assignee-option"
                            onClick={() => {
                              const prev = task.assignees ?? [];
                              const next = assigned
                                ? prev.filter((uid) => uid !== member.user_id)
                                : [...prev, member.user_id];
                              setOpenMenu(null);
                              void setAssignees(next);
                            }}
                          >
                            <MemberAvatar handle={member.handle} size={20} />
                            <span>@{member.handle}</span>
                            {assigned && (
                              <Check size={14} className="check-mark" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {task.start_date && (
                <button
                  type="button"
                  className="set-chip"
                  onClick={() => openDatePicker("start")}
                >
                  <Hourglass size={14} />
                  <span>Starts {task.start_date}</span>
                </button>
              )}

              {hasPlannedDate(task) && (
                <div style={{ position: "relative" }} data-detail-menu>
                  <button
                    type="button"
                    className="set-chip"
                    aria-label="Edit schedule"
                    aria-haspopup="dialog"
                    aria-expanded={openMenu === "schedule"}
                    onClick={() => {
                      if (openMenu === "schedule") {
                        setOpenMenu(null);
                        return;
                      }
                      const hasSlot = isScheduled(task);
                      const start = task.scheduled_start_min ?? 600;
                      const hh = String(Math.floor(start / 60)).padStart(2, "0");
                      const mm = String(start % 60).padStart(2, "0");
                      setSchedDateInput(task.scheduled_date || today);
                      setSchedIncludeTime(hasSlot);
                      setSchedTimeInput(`${hh}:${mm}`);
                      setSchedDurInput(task.scheduled_duration_min ?? 60);
                      setOpenMenu("schedule");
                    }}
                  >
                    <Calendar size={13} />
                    <span>
                      {task.scheduled_date === today
                        ? "Today"
                        : task.scheduled_date}
                      {isScheduled(task)
                        ? ` ${formatMinuteOfDay(task.scheduled_start_min!)}–${formatMinuteOfDay(
                            task.scheduled_start_min! +
                              task.scheduled_duration_min!,
                          )}`
                        : ""}
                    </span>
                  </button>
                </div>
              )}

              {task.estimate_min ? (
                <div style={{ position: "relative" }} data-detail-menu>
                  <button
                    type="button"
                    className="set-chip"
                    aria-label="Edit estimate"
                    aria-haspopup="dialog"
                    aria-expanded={openMenu === "estimate"}
                    onClick={() => {
                      if (openMenu === "estimate") {
                        setOpenMenu(null);
                        return;
                      }
                      setEstInput(String(task.estimate_min ?? ""));
                      setOpenMenu("estimate");
                    }}
                  >
                    <Hourglass size={13} />
                    <span>{formatDurationShort(task.estimate_min)}</span>
                  </button>
                  {openMenu === "estimate" && estimatePopover}
                </div>
              ) : null}

              {task.priority && (
                <div style={{ position: "relative" }} data-detail-menu>
                  <button
                    type="button"
                    className={`set-chip priority-${task.priority}`}
                    aria-label={`Priority: ${task.priority}`}
                    aria-haspopup="menu"
                    aria-expanded={openMenu === "priority"}
                    onClick={() =>
                      setOpenMenu(openMenu === "priority" ? null : "priority")
                    }
                  >
                    <Flag size={13} />
                    <span>
                      {task.priority === "high"
                        ? "High"
                        : task.priority === "medium"
                          ? "Medium"
                          : "Low"}
                    </span>
                  </button>
                  {openMenu === "priority" && (
                    <div
                      className="menu"
                      role="menu"
                      style={{ top: "100%", left: 0, marginTop: 4 }}
                    >
                      {(
                        [
                          ["high", "High"],
                          ["medium", "Medium"],
                          ["low", "Low"],
                          ["", "Clear priority"],
                        ] as Array<[TaskPriority, string]>
                      ).map(([val, label]) => (
                        <button
                          key={val || "clear"}
                          type="button"
                          role="menuitem"
                          className={`menu-item${!val ? " danger-text" : ""}`}
                          onClick={() => {
                            setOpenMenu(null);
                            void update({ priority: val });
                          }}
                        >
                          <Flag size={14} />
                          {label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {task.repeat && task.repeat.kind !== "none" && (
                <button
                  type="button"
                  className="set-chip"
                  aria-label="Edit repeat"
                  onClick={() => setRepeatModalOpen(true)}
                >
                  <Repeat size={13} />
                  <span>
                    {describeRepeatRule(task.repeat, board.prefs?.week_start)}
                  </span>
                </button>
              )}

              {task.reminder != null && (
                <div style={{ position: "relative" }} data-detail-menu>
                  <button
                    type="button"
                    className="set-chip"
                    aria-label="Edit reminder"
                    aria-haspopup="menu"
                    aria-expanded={openMenu === "reminder"}
                    onClick={() =>
                      setOpenMenu(openMenu === "reminder" ? null : "reminder")
                    }
                  >
                    <Bell size={13} />
                    <span>
                      {task.reminder.lead_minutes === 0
                        ? "At due time"
                        : task.reminder.lead_minutes === 60
                          ? "1h before"
                          : task.reminder.lead_minutes === 1440
                            ? "1d before"
                            : `${task.reminder.lead_minutes ?? 15}m before`}
                    </span>
                  </button>
                  {openMenu === "reminder" && (
                    <div
                      className="menu"
                      role="menu"
                      style={{ top: "100%", left: 0, marginTop: 4 }}
                    >
                      {(
                        [
                          [0, "At due time"],
                          [5, "5 min before"],
                          [15, "15 min before"],
                          [30, "30 min before"],
                          [60, "1 hour before"],
                          [1440, "1 day before"],
                        ] as Array<[number, string]>
                      ).map(([mins, label]) => (
                        <button
                          key={mins}
                          type="button"
                          role="menuitem"
                          className="menu-item"
                          onClick={() => {
                            setOpenMenu(null);
                            void update({
                              reminder: { lead_minutes: mins },
                              ...(task.due ? {} : { due: today }),
                            });
                          }}
                        >
                          <Bell size={14} />
                          {label}
                        </button>
                      ))}
                      <div className="menu-line" />
                      <button
                        type="button"
                        role="menuitem"
                        className="menu-item danger-text"
                        onClick={() => {
                          setOpenMenu(null);
                          void update({ reminder: null });
                        }}
                      >
                        <Bell size={14} />
                        Turn off reminder
                      </button>
                    </div>
                  )}
                </div>
              )}

              {!readOnly && (
                <div style={{ position: "relative" }} data-detail-menu>
                  <button
                    type="button"
                    className="set-chip add"
                    aria-label="Add property"
                    aria-haspopup="menu"
                    aria-expanded={openMenu === "addChip"}
                    onClick={() =>
                      setOpenMenu(openMenu === "addChip" ? null : "addChip")
                    }
                  >
                    <Plus size={15} />
                  </button>
                {openMenu === "addChip" && (
                  <div
                    className="menu"
                    role="menu"
                    style={{ top: "100%", right: 0, marginTop: 4 }}
                  >
                    <button
                      type="button"
                      role="menuitem"
                      className="menu-item"
                      onClick={() => openDatePicker("due")}
                    >
                      <Timer size={15} />
                      {task.due ? "Change due date" : "Due date"}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="menu-item"
                      onClick={() => {
                        const hasSlot = isScheduled(task);
                        const start = task.scheduled_start_min ?? 600;
                        const hh = String(Math.floor(start / 60)).padStart(
                          2,
                          "0",
                        );
                        const mm = String(start % 60).padStart(2, "0");
                        setSchedDateInput(task.scheduled_date || today);
                        setSchedIncludeTime(hasSlot);
                        setSchedTimeInput(`${hh}:${mm}`);
                        setSchedDurInput(
                          task.scheduled_duration_min ??
                            task.estimate_min ??
                            60,
                        );
                        setOpenMenu("schedule");
                      }}
                    >
                      <Calendar size={15} />
                      {hasPlannedDate(task) ? "Change schedule" : "Schedule"}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="menu-item"
                      onClick={() => {
                        setOpenMenu(null);
                        setRepeatModalOpen(true);
                      }}
                    >
                      <Repeat size={15} />
                      {task.repeat && task.repeat.kind !== "none"
                        ? "Change repeat"
                        : "Repeat"}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="menu-item"
                      onClick={() => {
                        if (task.reminder != null) {
                          setOpenMenu("reminder");
                        } else {
                          setOpenMenu(null);
                          void update({
                            reminder: { lead_minutes: 15 },
                            ...(task.due ? {} : { due: today }),
                          });
                        }
                      }}
                    >
                      <Bell size={15} />
                      {task.reminder != null ? "Change reminder" : "Reminder"}
                    </button>
                    <div className="menu-line" />
                    {(
                      [
                        ["high", "Priority: High"],
                        ["medium", "Priority: Medium"],
                        ["low", "Priority: Low"],
                      ] as Array<[TaskPriority, string]>
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        role="menuitem"
                        className="menu-item"
                        onClick={() => {
                          setOpenMenu(null);
                          void update({ priority: val });
                        }}
                      >
                        <Flag size={14} />
                        {label}
                      </button>
                    ))}
                  </div>
                )}
                {!task.estimate_min && openMenu === "estimate" && estimatePopover}
                </div>
              )}
              {!readOnly && openMenu === "schedule" && (
                <div data-detail-menu style={{ position: "static" }}>
                  {schedulePopover}
                </div>
              )}
            </div>
            {hasReminder && noReminderChannel && (
              <p className="d-reminder-hint" role="status">
                <span>No notification channel connected.</span>
                {inRouter ? (
                  <NotificationSettingsLink />
                ) : (
                  <a
                    className="d-reminder-link"
                    href="/workspace/settings?tab=notifications"
                  >
                    Settings → Notifications
                  </a>
                )}
              </p>
            )}
          </div>
        </div>

        {children.length > 0 && (
          <div
            className={`d-links succ${succLive ? " live" : ""}`}
            role="group"
            aria-label="Follow-ups"
          >
            <p className="d-links-head">
              Follow-ups <span>{children.length}</span>
            </p>
            {children.map((c) => {
              const other = board.tasks[c];
              const otherStatus = view.summary[c]?.status ?? "waiting";
              return (
                <div key={c} className={`d-link dep ${otherStatus}`}>
                  <span className="d-link-dot" aria-hidden="true">
                    <span className={`dot ${otherStatus}`} />
                  </span>
                  <button
                    type="button"
                    className="dep-main"
                    onClick={() => onJump(c, "from-succ")}
                  >
                    <span className="dep-title">{other.title}</span>
                  </button>
                  {!readOnly && (
                    <button
                      type="button"
                      className="icon-btn sm"
                      aria-label={"Remove " + other.title}
                      onClick={() => mutateDependency(id, c, false)}
                    >
                      <X size={15} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <section className={`d-notes${editing ? " editing" : ""}`}>
          {!readOnly && editing ? (
            <>
              <textarea
                ref={mdArea}
                key={task.description}
                className="md-edit"
                aria-label="Description"
                autoFocus
                rows={5}
                defaultValue={task.description}
                placeholder="Write notes in Markdown…"
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    mdCancelled.current = true;
                    setEditing(false);
                  } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    e.stopPropagation();
                    const next = e.currentTarget.value;
                    mdCancelled.current = true;
                    if (next !== task.description)
                      void update({ description: next });
                    setEditing(false);
                  }
                }}
                onBlur={(e) => {
                  if (mdCancelled.current) {
                    mdCancelled.current = false;
                    return;
                  }
                  if (e.target.value !== task.description)
                    void update({ description: e.target.value });
                  setEditing(false);
                }}
              />
              <div className="md-tools">
                <span className="md-hint">
                  Markdown · ⌘Enter to save · Esc to cancel
                </span>
                <button
                  type="button"
                  className="text-btn"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    const next = mdArea.current?.value;
                    mdCancelled.current = true;
                    if (next !== undefined && next !== task.description) {
                      void update({ description: next });
                    }
                    setEditing(false);
                  }}
                >
                  Done
                </button>
              </div>
            </>
          ) : task.description ? (
            <div
              className="md"
              role={readOnly ? undefined : "button"}
              tabIndex={readOnly ? undefined : 0}
              aria-label={readOnly ? "Description" : "Edit description"}
              onClick={
                readOnly
                  ? undefined
                  : () => {
                      setOpenMenu(null);
                      mdCancelled.current = false;
                      setEditing(true);
                    }
              }
              onKeyDown={
                readOnly
                  ? undefined
                  : (e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setOpenMenu(null);
                        mdCancelled.current = false;
                        setEditing(true);
                      }
                    }
              }
            >
              <Suspense fallback="Loading…">
                <Preview text={task.description} />
              </Suspense>
            </div>
          ) : !readOnly ? (
            <button
              type="button"
              className="md-add"
              onClick={() => {
                mdCancelled.current = false;
                setEditing(true);
              }}
            >
              Add a description…
            </button>
          ) : null}
        </section>

        {!readOnly && (
          <div className="group adders">
            <button
              type="button"
              className="row add-row"
              onClick={() => openDepPicker("before")}
            >
              <div className="row-inner">
                <Plus size={16} />
                <span>Prerequisite</span>
              </div>
            </button>
            <button
              type="button"
              className="row add-row"
              onClick={() => openDepPicker("after")}
            >
              <div className="row-inner">
                <Plus size={16} />
                <span>Follow-up</span>
              </div>
            </button>
          </div>
        )}
      </div>

      {!readOnly && (
      <footer className="d-bar">
        {open && (
          <div style={{ position: "relative" }} data-detail-menu>
            <button
              type="button"
              className="d-act"
              aria-haspopup="menu"
              aria-expanded={openMenu === "defer"}
              onClick={() =>
                setOpenMenu(openMenu === "defer" ? null : "defer")
              }
            >
              <CalendarArrowRight size={20} />
              <span className="tab-label">Defer</span>
            </button>
            {openMenu === "defer" && (
              <div
                className="menu defer-menu"
                role="menu"
                style={{ bottom: "calc(100% + 6px)", left: 0 }}
              >
                <button
                  type="button"
                  role="menuitem"
                  className="menu-item"
                  onClick={() => {
                    const targetDate = plusDays(today, 1);
                    setOpenMenu(null);
                    void update(
                      isScheduled(task)
                        ? { scheduled_date: targetDate, start_date: "" }
                        : {
                            scheduled_date: targetDate,
                            scheduled_start_min: null,
                            scheduled_duration_min: null,
                            start_date: "",
                          },
                      `Deferred to ${targetDate}`,
                    );
                  }}
                >
                  Tomorrow
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="menu-item"
                  onClick={() => {
                    const targetDate = plusDays(today, 7);
                    setOpenMenu(null);
                    void update(
                      isScheduled(task)
                        ? { scheduled_date: targetDate, start_date: "" }
                        : {
                            scheduled_date: targetDate,
                            scheduled_start_min: null,
                            scheduled_duration_min: null,
                            start_date: "",
                          },
                      `Deferred to ${targetDate}`,
                    );
                  }}
                >
                  Next week
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="menu-item cdp-trigger"
                  onClick={() => setOpenMenu("customDefer")}
                >
                  <span className="cdp-trigger-main">
                    <Hourglass size={15} />
                    <span>Custom…</span>
                  </span>
                  <span className="cdp-trigger-sub">Days or block</span>
                </button>
                {(hasPlannedDate(task) || task.start_date) && (
                  <>
                    <div className="menu-line" />
                    <button
                      type="button"
                      role="menuitem"
                      className="menu-item"
                      onClick={() => {
                        setOpenMenu(null);
                        void update(
                          {
                            scheduled_date: "",
                            scheduled_start_min: null,
                            scheduled_duration_min: null,
                            start_date: "",
                          },
                          "Cleared start date",
                        );
                      }}
                    >
                      Clear start date
                    </button>
                  </>
                )}
              </div>
            )}
            {openMenu === "customDefer" && (
              <CustomDeferPopover
                todayIso={today}
                initialMode={task.paused ? "block" : "days"}
                initialNote={task.block_note ?? ""}
                onDeferDays={(days, targetDate) => {
                  setOpenMenu(null);
                  void update(
                    { start_date: targetDate },
                    `Deferred ${days} ${days === 1 ? "day" : "days"} to ${targetDate}`,
                  );
                }}
                onBlock={(note) => {
                  setOpenMenu(null);
                  void update(
                    {
                      paused: true,
                      block_note: note,
                      blocked_at: Date.now(),
                    },
                    "Task blocked",
                  );
                }}
                onClose={() => setOpenMenu(null)}
              />
            )}
          </div>
        )}

        <button type="button" className="d-act" onClick={openFolderPicker}>
          <FolderInput size={20} />
          <span className="tab-label">Move</span>
        </button>

        <div style={{ position: "relative" }} data-detail-menu>
          <button
            type="button"
            className="d-act"
            aria-haspopup="menu"
            aria-expanded={openMenu === "more"}
            onClick={() => setOpenMenu(openMenu === "more" ? null : "more")}
          >
            <Ellipsis size={20} />
            <span className="tab-label">More</span>
          </button>
          {openMenu === "more" && (
            <div
              className="menu"
              role="menu"
              style={{ bottom: "calc(100% + 6px)", left: 0 }}
            >
              {open && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    className="menu-item"
                    onClick={() => {
                      setOpenMenu(null);
                      const unlockCount = view.summary[task.id]?.unlocks ?? 0;
                      const shortTitle =
                        task.title.length > 26
                          ? `${task.title.slice(0, 26)}…`
                          : task.title;
                      const label =
                        unlockCount > 0
                          ? `Skipped "${shortTitle}" · Unlocked ${unlockCount} ${unlockCount === 1 ? "task" : "tasks"}`
                          : `Skipped "${shortTitle}"`;
                      void update({ status: "dropped" }, label);
                    }}
                  >
                    <XCircle size={15} />
                    Skip task
                  </button>
                  <div className="menu-line" />
                </>
              )}
              <button
                type="button"
                role="menuitem"
                className="menu-item danger-text"
                onClick={() => {
                  setOpenMenu(null);
                  deleteDialog.current?.showModal();
                }}
              >
                <Trash2 size={15} />
                Delete
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          className={state === "ready" ? "filled-btn" : "tonal-btn"}
          onClick={togglePrimary}
        >
          {!open ? "Reopen" : task.paused ? "Resume task" : "Complete"}
        </button>
      </footer>
      )}

      <dialog
        ref={dateDialog}
        className="ws-dialog date-dialog"
        aria-labelledby="date-picker-title"
        onCancel={() => setDateModal(null)}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <h2 id="date-picker-title">
          {dateModal === "start" ? "Start date" : "Due date"}
        </h2>
        {dateModal && (
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              saveDate(dateInput);
            }}
          >
            <div className="quick-days">
              <button
                type="button"
                className="chip"
                onClick={() => saveDate(today)}
              >
                Today
              </button>
              <button
                type="button"
                className="chip"
                onClick={() => saveDate(plusDays(today, 1))}
              >
                Tomorrow
              </button>
              <button
                type="button"
                className="chip"
                onClick={() => saveDate(plusDays(today, 7))}
              >
                Next week
              </button>
            </div>
            <label className="field">
              <span>Date</span>
              <input
                type="date"
                value={dateInput}
                onChange={(e) => setDateInput(e.target.value)}
              />
            </label>
            <div className="dialog-actions">
              <button
                type="button"
                className="text-btn danger-text"
                style={{ marginRight: "auto" }}
                onClick={() => saveDate("")}
              >
                Clear
              </button>
              <button
                type="button"
                className="text-btn"
                onClick={() => {
                  dateDialog.current?.close();
                  setDateModal(null);
                }}
              >
                Cancel
              </button>
              <button type="submit" className="filled-btn">
                Save
              </button>
            </div>
          </form>
        )}
      </dialog>

      <dialog
        ref={folderDialog}
        className="ws-dialog"
        aria-labelledby="move-folder-title"
        onCancel={() => setFolderPicker(false)}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <h2 id="move-folder-title">Move to folder</h2>
        {folderPicker && (
          <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                folderDialog.current?.close();
                setFolderPicker(false);
                if (task.folder_id !== "") {
                  void update({
                    folder_id: "",
                    sort_key: nextTaskSortKey(board.tasks, ""),
                  });
                }
              }}
            >
              <Folder size={15} />
              <span>Folders (Root)</span>
            </button>
            {folders.map((f) => (
              <button
                key={f.id}
                type="button"
                className="menu-item"
                onClick={() => {
                  folderDialog.current?.close();
                  setFolderPicker(false);
                  if (task.folder_id !== f.id) {
                    void update({
                      folder_id: f.id,
                      sort_key: nextTaskSortKey(board.tasks, f.id),
                    });
                  }
                }}
              >
                <Folder size={15} />
                <span>{f.path}</span>
              </button>
            ))}
          </div>
        )}
        <div className="dialog-actions">
          <button
            type="button"
            className="text-btn"
            onClick={() => {
              folderDialog.current?.close();
              setFolderPicker(false);
            }}
          >
            Cancel
          </button>
        </div>
      </dialog>

      <dialog
        ref={depDialog}
        className="ws-dialog dep-picker-dialog"
        aria-labelledby="dep-picker-title"
        onCancel={() => setDepPicker(null)}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <div className="dep-picker-head">
          <h2 id="dep-picker-title">
            {depPicker === "before" ? "Add prerequisite" : "Add follow-up"}
          </h2>
          <button
            type="button"
            className="icon-btn sm"
            aria-label="Close"
            onClick={() => {
              depDialog.current?.close();
              setDepPicker(null);
            }}
          >
            <X size={18} />
          </button>
        </div>
        {depPicker && depPickerView && (
          <>
            <p className="dep-picker-sub">
              {depPicker === "before"
                ? `“${title}” can start once the task picked is done`
                : `The task picked can start once “${title}” is done`}
            </p>
            <div className="picker-search dep-picker-search">
              <Search size={15} />
              <input
                autoFocus
                aria-label="Search tasks"
                placeholder="Search tasks"
                value={depQuery}
                onChange={(e) => setDepQuery(e.target.value)}
              />
            </div>
            <div className="dep-picker-dir-title">{depPickerView.heading}</div>
            <div className="dep-picker-card">
              {depPickerView.canGoUp && (
                <button
                  type="button"
                  className="dep-picker-row dep-picker-up"
                  onClick={() => setDepFolderId(depPickerView.parentFolderId)}
                >
                  <span className="dep-picker-row-icon" aria-hidden="true">
                    <CornerLeftUp size={16} />
                  </span>
                  <span className="dep-picker-row-title">Up</span>
                </button>
              )}
              {depPickerView.subfolders.map((folder) => (
                <button
                  key={folder.id}
                  type="button"
                  className="dep-picker-row dep-picker-folder"
                  onClick={() => setDepFolderId(folder.id)}
                >
                  <span
                    className="dep-picker-row-icon"
                    style={folder.color ? { color: folder.color } : undefined}
                    aria-hidden="true"
                  >
                    <FolderIcon name={folder.icon} size={18} />
                  </span>
                  <span className="dep-picker-row-body">
                    <span className="dep-picker-row-title">{folder.name}</span>
                    <span className="dep-picker-row-meta">
                      {folder.count === 1
                        ? "1 option"
                        : `${folder.count} options`}
                    </span>
                  </span>
                  <ChevronRight
                    size={16}
                    className="dep-picker-chevron"
                    aria-hidden="true"
                  />
                </button>
              ))}
              {depPickerView.tasks.map(({ task: t, folderLabel, makesLoop }) => (
                <button
                  key={t.id}
                  type="button"
                  className="dep-picker-row dep-picker-task"
                  disabled={makesLoop}
                  onClick={() => {
                    depDialog.current?.close();
                    const dir = depPicker;
                    setDepPicker(null);
                    if (dir === "before") mutateDependency(t.id, id, true);
                    else mutateDependency(id, t.id, true);
                  }}
                >
                  <span className="dep-picker-row-icon" aria-hidden="true">
                    <span
                      className={`dep-picker-dot${t.status === "done" ? " done" : ""}`}
                    />
                  </span>
                  <span className="dep-picker-row-body">
                    <span className="dep-picker-row-title">{t.title}</span>
                    {makesLoop ? (
                      <span className="dep-picker-row-meta">
                        Adding it would make a loop
                      </span>
                    ) : folderLabel ? (
                      <span className="dep-picker-row-meta">{folderLabel}</span>
                    ) : null}
                  </span>
                </button>
              ))}
              {!depPickerView.canGoUp &&
                depPickerView.subfolders.length === 0 &&
                depPickerView.tasks.length === 0 && (
                  <p className="dep-picker-empty">No available tasks.</p>
                )}
            </div>
          </>
        )}
      </dialog>

      <dialog
        className="ws-dialog delete-dialog"
        aria-label="Delete task"
        ref={deleteDialog}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <h2>Delete task?</h2>
        <p>Delete “{title}” and its dependencies?</p>
        <div className="dialog-actions">
          <button
            type="button"
            className="text-btn"
            autoFocus
            onClick={() => deleteDialog.current?.close()}
          >
            Cancel
          </button>
          <button
            type="button"
            className="text-btn danger-text"
            onClick={async () => {
              deleteDialog.current?.close();
              if (
                await mutate(
                  [{ type: "delete_task", task: { id } }],
                  'Deleted "' + title + '"',
                )
              )
                onClose();
            }}
          >
            Delete task
          </button>
        </div>
      </dialog>

      <DateRepeatDialog
        open={repeatModalOpen}
        initialDate={task.due.slice(0, 10)}
        initialRule={task.repeat}
        todayIso={today}
        weekStart={board.prefs?.week_start ?? "monday"}
        onSave={({ date, rule }) => {
          setRepeatModalOpen(false);
          void update(
            {
              due: date,
              repeat: rule.kind === "none" ? undefined : rule,
            },
            rule.kind === "none" ? "Cleared repeat" : "Updated repeat",
          );
        }}
        onClose={() => setRepeatModalOpen(false)}
      />
    </section>
  );
}
