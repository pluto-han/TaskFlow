import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowDown, LayoutTemplate, Search, Trash2, X } from "lucide-react";
import {
  addDaysIso,
  BUILT_IN_TEMPLATES,
  instantiateTemplateOps,
  type WorkspaceTemplate,
} from "./dag";
import { formatShortDate } from "./repeat";
import { workspaceDate } from "./shortSyntax";
import { useWorkspace } from "./store";

export interface TemplateGalleryDialogProps {
  open: boolean;
  onClose: () => void;
  onInstantiated?: (folderId: string) => void;
}

export function TemplateGalleryDialog({
  open,
  onClose,
  onInstantiated,
}: TemplateGalleryDialogProps) {
  const { board, mutate, listTemplates, deleteTemplate } = useWorkspace();
  const ref = useRef<HTMLDialogElement>(null);
  const today = workspaceDate(board.timezone);

  const [customTemplates, setCustomTemplates] = useState<WorkspaceTemplate[]>(
    [],
  );
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string>(BUILT_IN_TEMPLATES[0].id);
  const [folderNameDraft, setFolderNameDraft] = useState<{
    id: string;
    value: string;
  } | null>(null);
  const [targetDate, setTargetDate] = useState(addDaysIso(today, 14));
  const [creating, setCreating] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      void listTemplates().then((list) => {
        setCustomTemplates(list);
        if (list.length > 0) setSelectedId(list[0].id);
      });
      if (ref.current && !ref.current.open) {
        if (typeof ref.current.showModal === "function") {
          ref.current.showModal();
        } else {
          ref.current.setAttribute("open", "");
        }
      }
    } else if (ref.current?.open) {
      ref.current.close();
    }
  }, [open, listTemplates]);

  const allTemplates = useMemo(
    () => [...customTemplates, ...BUILT_IN_TEMPLATES],
    [customTemplates],
  );

  const filter = query.trim().toLowerCase();
  const filteredCustom = customTemplates.filter((t) =>
    !filter ? true : t.name.toLowerCase().includes(filter),
  );
  const filteredBuiltIn = BUILT_IN_TEMPLATES.filter((t) =>
    !filter ? true : t.name.toLowerCase().includes(filter),
  );

  const selected =
    allTemplates.find((t) => t.id === selectedId) ??
    filteredCustom[0] ??
    filteredBuiltIn[0] ??
    null;

  const folderName =
    selected && folderNameDraft?.id === selected.id
      ? folderNameDraft.value
      : selected
        ? selected.name.replace(/\s*\(vX\.Y\)$/i, " v1.2")
        : "";

  if (!open) return null;

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!selected || !folderName.trim() || creating) return;
    setCreating(true);
    try {
      const { folderId, ops } = instantiateTemplateOps(selected, {
        folderName: folderName.trim(),
        targetDate: selected.anchor_mode === "none" ? undefined : targetDate,
        existingFolders: board.folders,
      });
      const ok = await mutate(
        ops,
        `Created "${folderName.trim()}" from template (${selected.tasks.length} ${selected.tasks.length === 1 ? "task" : "tasks"})`,
      );
      if (ok) {
        onClose();
        onInstantiated?.(folderId);
      }
    } finally {
      setCreating(false);
    }
  }

  async function handleDeleteCustom(tpl: WorkspaceTemplate) {
    await deleteTemplate(tpl.id);
    setConfirmDeleteId(null);
    const next = customTemplates.filter((c) => c.id !== tpl.id);
    setCustomTemplates(next);
    if (selectedId === tpl.id) {
      setSelectedId(next[0]?.id ?? BUILT_IN_TEMPLATES[0].id);
    }
  }

  return (
    <dialog
      ref={ref}
      className="modal tpl-gallery-dlg"
      aria-label="New project from DAG template"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="tpl-head">
        <div className="tpl-title">
          <LayoutTemplate size={16} />
          <span>New project from DAG template</span>
        </div>
        <button
          type="button"
          className="icon-btn sm"
          aria-label="Close"
          onClick={onClose}
        >
          <X size={15} />
        </button>
      </div>

      <div className="tpl-gal-body">
        <aside className="tpl-gal-list">
          <div className="picker-search">
            <Search size={14} aria-hidden="true" />
            <input
              type="text"
              aria-label="Filter templates"
              placeholder="Search templates…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          {filteredCustom.length > 0 && (
            <div className="tpl-gal-group">
              <div className="tpl-gal-group-label">My templates</div>
              {filteredCustom.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`tpl-gal-item${selected?.id === t.id ? " active" : ""}`}
                  onClick={() => setSelectedId(t.id)}
                >
                  <span className="tpl-gal-item-name">{t.name}</span>
                  <span className="tpl-gal-item-meta">
                    {t.tasks.length} {t.tasks.length === 1 ? "task" : "tasks"}
                  </span>
                </button>
              ))}
            </div>
          )}

          <div className="tpl-gal-group">
            <div className="tpl-gal-group-label">Starter blueprints</div>
            {filteredBuiltIn.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`tpl-gal-item${selected?.id === t.id ? " active" : ""}`}
                onClick={() => setSelectedId(t.id)}
              >
                <span className="tpl-gal-item-name">{t.name}</span>
                <span className="tpl-gal-item-meta">
                  {t.tasks.length} {t.tasks.length === 1 ? "task" : "tasks"}
                </span>
              </button>
            ))}
          </div>
        </aside>

        {selected && (
          <form className="tpl-gal-preview" onSubmit={handleCreate}>
            <div className="tpl-gal-prev-head">
              <div>
                <h3 className="tpl-gal-prev-title">{selected.name}</h3>
                <span className="tpl-gal-prev-sub">
                  {selected.tasks.length}{" "}
                  {selected.tasks.length === 1 ? "task" : "tasks"}
                </span>
              </div>
              {!selected.built_in &&
                (confirmDeleteId === selected.id ? (
                  <div style={{ display: "inline-flex", gap: 6 }}>
                    <button
                      type="button"
                      className="text-btn"
                      onClick={() => setConfirmDeleteId(null)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="text-btn danger-text"
                      onClick={() => void handleDeleteCustom(selected)}
                    >
                      Confirm delete
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="icon-btn sm danger-text"
                    aria-label={`Delete template ${selected.name}`}
                    onClick={() => setConfirmDeleteId(selected.id)}
                  >
                    <Trash2 size={14} />
                  </button>
                ))}
            </div>

            <div className="tpl-mini-dag" aria-label="Template DAG preview">
              {selected.tasks.map((node, idx) => {
                const nextNode = selected.tasks[idx + 1];
                const hasEdgeToNext =
                  Boolean(nextNode) &&
                  selected.edges.some(
                    (e) =>
                      e.before_key === node.key && e.after_key === nextNode.key,
                  );
                const concreteDate =
                  selected.anchor_mode !== "none" &&
                  targetDate &&
                  node.offset_days != null
                    ? formatShortDate(addDaysIso(targetDate, node.offset_days))
                    : "";
                return (
                  <div key={node.key} className="tpl-dag-step">
                    <div className="tpl-dag-node">
                      <span className="tpl-dag-node-title">{node.title}</span>
                      {concreteDate && (
                        <span className="tpl-dag-node-date">{concreteDate}</span>
                      )}
                    </div>
                    {hasEdgeToNext && (
                      <ArrowDown
                        size={13}
                        className="tpl-dag-arrow"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                );
              })}
            </div>

            <div className="tpl-gal-inputs">
              <label className="tpl-field">
                <span>New folder name</span>
                <input
                  type="text"
                  aria-label="New folder name"
                  value={folderName}
                  onChange={(e) =>
                    setFolderNameDraft(
                      selected
                        ? { id: selected.id, value: e.target.value }
                        : null,
                    )
                  }
                  required
                />
              </label>

              {selected.anchor_mode !== "none" && (
                <label className="tpl-field">
                  <span>Target date</span>
                  <input
                    type="date"
                    aria-label="Target date"
                    value={targetDate}
                    onChange={(e) => setTargetDate(e.target.value)}
                  />
                </label>
              )}
            </div>

            <div className="tpl-foot">
              <button type="button" className="text-btn" onClick={onClose}>
                Cancel
              </button>
              <button
                type="submit"
                className="filled-btn"
                disabled={!folderName.trim() || creating}
              >
                Create {selected.tasks.length}{" "}
                {selected.tasks.length === 1 ? "task" : "tasks"}
              </button>
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}
