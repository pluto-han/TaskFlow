import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { LayoutTemplate, X } from "lucide-react";
import {
  extractFolderTemplate,
  type TemplateAnchorMode,
  type WorkspaceTemplate,
} from "./dag";
import { useWorkspace } from "./store";

export interface TemplateSaveDialogProps {
  folderId: string | null;
  onClose: () => void;
  onSaved?: (template: WorkspaceTemplate) => void;
}

function formatOffset(offset: number | null | undefined): string {
  if (offset == null) return "—";
  if (offset === 0) return "T+0d";
  return offset > 0 ? `T+${offset}d` : `T${offset}d`;
}

export function TemplateSaveDialog({
  folderId,
  onClose,
  onSaved,
}: TemplateSaveDialogProps) {
  const { board } = useWorkspace();
  const folder = folderId ? board.folders[folderId] : undefined;
  if (!folderId || !folder) return null;
  return (
    <TemplateSaveDialogBody
      key={folderId}
      folderId={folderId}
      initialName={folder.name}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
}

function TemplateSaveDialogBody({
  folderId,
  initialName,
  onClose,
  onSaved,
}: {
  folderId: string;
  initialName: string;
  onClose: () => void;
  onSaved?: (template: WorkspaceTemplate) => void;
}) {
  const { board, saveTemplate } = useWorkspace();
  const ref = useRef<HTMLDialogElement>(null);
  const folder = board.folders[folderId];

  const [name, setName] = useState(initialName);
  const [anchorMode, setAnchorMode] = useState<TemplateAnchorMode>("end");
  const [includeDetails, setIncludeDetails] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!el.open) {
      if (typeof el.showModal === "function") {
        el.showModal();
      } else {
        el.setAttribute("open", "");
      }
    }
    return () => {
      if (el.open) el.close();
    };
  }, []);

  const preview = useMemo(() => {
    if (!folderId || !folder) return null;
    return extractFolderTemplate(board, folderId, {
      id: "preview",
      name: name || folder.name,
      anchorMode,
      includeDetails,
    });
  }, [board, folder, folderId, name, anchorMode, includeDetails]);

  if (!folderId || !folder || !preview) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!folderId || !name.trim() || saving) return;
    setSaving(true);
    try {
      const tpl = extractFolderTemplate(board, folderId, {
        name: name.trim(),
        anchorMode,
        includeDetails,
      });
      const saved = await saveTemplate(tpl);
      onSaved?.(saved);
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog
      ref={ref}
      className="modal tpl-save-dlg"
      aria-label="Save as DAG template"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form onSubmit={handleSubmit}>
        <div className="tpl-head">
          <div className="tpl-title">
            <LayoutTemplate size={16} />
            <span>Save as DAG template</span>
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

        <div className="tpl-body">
          <label className="tpl-field">
            <span>Template name</span>
            <input
              type="text"
              aria-label="Template name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Software Release (vX.Y)"
              required
            />
          </label>

          <label className="tpl-field">
            <span>Schedule dates relative to</span>
            <select
              aria-label="Schedule dates relative to"
              value={anchorMode}
              onChange={(e) =>
                setAnchorMode(e.target.value as TemplateAnchorMode)
              }
            >
              <option value="end">End date (count backward)</option>
              <option value="start">Start date (count forward)</option>
              <option value="none">No dates</option>
            </select>
          </label>

          <div className="tpl-captured">
            <div className="tpl-captured-head">
              <span>Captured tasks</span>
              <span className="tpl-count">
                {preview.tasks.length}{" "}
                {preview.tasks.length === 1 ? "task" : "tasks"}
              </span>
            </div>
            <ul className="tpl-task-list">
              {preview.tasks.map((t) => (
                <li key={t.key} className="tpl-task-item">
                  <span className="tpl-task-name">{t.title}</span>
                  {anchorMode !== "none" && (
                    <span className="tpl-offset">
                      {formatOffset(t.offset_days)}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>

          <label className="tpl-check">
            <input
              type="checkbox"
              checked={includeDetails}
              onChange={(e) => setIncludeDetails(e.target.checked)}
            />
            <span>Include task details</span>
          </label>
        </div>

        <div className="tpl-foot">
          <button type="button" className="text-btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="filled-btn"
            disabled={!name.trim() || preview.tasks.length === 0 || saving}
          >
            Save template
          </button>
        </div>
      </form>
    </dialog>
  );
}
