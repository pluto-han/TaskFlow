import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import type { WorkspaceFolder } from "./dag";
import {
  FOLDER_COLORS,
  FOLDER_ICON_LIST,
  FolderIcon,
} from "./folderIcons";

interface FolderStyleDialogProps {
  folder: WorkspaceFolder | null;
  onClose: () => void;
  onSave: (color: string, icon: string) => boolean | void | Promise<boolean | void>;
}

function FolderStyleContent({
  folder,
  onClose,
  onSave,
}: {
  folder: WorkspaceFolder;
  onClose: () => void;
  onSave: (color: string, icon: string) => boolean | void | Promise<boolean | void>;
}) {
  const [color, setColor] = useState(folder.color ?? "");
  const [icon, setIcon] = useState(folder.icon || "folder");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const ok = await onSave(color, icon === "folder" ? "" : icon);
      if (ok === false) {
        setError("Could not save folder style. Please try again.");
        return;
      }
      onClose();
    } catch {
      setError("Could not save folder style. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <h2 id="folder-style-title">Color and icon</h2>
      <div className="fs-preview">
        <span
          className="fs-preview-ic"
          style={color ? { color } : undefined}
          aria-hidden="true"
        >
          <FolderIcon name={icon} size={16} />
        </span>
        <span className="fs-preview-name">{folder.name}</span>
      </div>

      <div className="fs-section">
        <div className="fs-label">Color</div>
        <div
          className="fs-color-grid"
          role="radiogroup"
          aria-label="Folder color"
        >
          {FOLDER_COLORS.map((swatch) => {
            const active = color.toLowerCase() === swatch.id.toLowerCase();
            return (
              <button
                key={swatch.id || "default"}
                type="button"
                role="radio"
                aria-checked={active}
                aria-label={swatch.label}
                title={swatch.label}
                className={`fs-swatch${active ? " on" : ""}${!swatch.id ? " none" : ""}`}
                style={swatch.id ? { background: swatch.id } : undefined}
                onClick={() => setColor(swatch.id)}
              >
                {active && <Check size={12} />}
              </button>
            );
          })}
          <label className="fs-custom-color" title="Custom color">
            <input
              type="color"
              aria-label="Custom color"
              value={/^#[0-9a-f]{6}$/i.test(color) ? color : "#1B7A52"}
              onChange={(e) => setColor(e.target.value.toUpperCase())}
            />
          </label>
        </div>
      </div>

      <div className="fs-section">
        <div className="fs-label">Icon</div>
        <div
          className="fs-icon-grid"
          role="radiogroup"
          aria-label="Folder icon"
        >
          {FOLDER_ICON_LIST.map(({ id, label, Icon }) => {
            const active = icon === id;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={active}
                aria-label={label}
                title={label}
                className={`fs-icon-btn${active ? " on" : ""}`}
                style={active && color ? { color } : undefined}
                onClick={() => setIcon(id)}
              >
                <Icon size={16} />
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <p className="fs-error" role="alert">
          {error}
        </p>
      )}

      <div className="dialog-actions">
        <button type="button" className="text-btn" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="filled-btn"
          disabled={saving}
          onClick={() => void submit()}
        >
          Save
        </button>
      </div>
    </>
  );
}

export function FolderStyleDialog({
  folder,
  onClose,
  onSave,
}: FolderStyleDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (folder) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [folder]);

  return (
    <dialog
      ref={ref}
      className="ws-dialog folder-style-dialog"
      aria-labelledby="folder-style-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {folder && (
        <FolderStyleContent
          key={`${folder.id}:${folder.version}`}
          folder={folder}
          onClose={onClose}
          onSave={onSave}
        />
      )}
    </dialog>
  );
}
