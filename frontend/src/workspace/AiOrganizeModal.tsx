import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
} from "react";
import {
  Check,
  CheckCircle2,
  ImagePlus,
  Loader2,
  ShieldAlert,
  Sparkles,
  Undo2,
  X,
} from "lucide-react";
import {
  aiApi,
  type AiConfigResponse,
  type AiOrganizeApplyResponse,
  type AiOrganizePreview,
  type AiOrganizeTask,
} from "../api/ai";
import { errorMessage } from "../api/client";
import { useAuth } from "../auth/AuthProvider";
import { generateUUID } from "../lib/uuid";
import { useWorkspace } from "./store";
import "../styles/ws-ai.css";

const MAX_IMAGES = 4;
const MAX_IMAGE_DIM = 1600;
const ACCEPTED_MIMES = new Set(["image/png", "image/jpeg", "image/webp"]);

interface AttachedImage {
  id: string;
  name: string;
  dataUrl: string;
  sizeBytes: number;
  width?: number;
  height?: number;
}

export interface AiOrganizeModalProps {
  open: boolean;
  defaultFolderPath?: string;
  onClose: () => void;
  onApplied: (result: AiOrganizeApplyResponse) => void;
  onOpenSettings?: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatShortDue(iso?: string): string {
  if (!iso) return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return iso;
  const date = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])),
  );
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  })
    .format(date)
    .replace(",", "");
}

function formatDueAndEstimate(task: AiOrganizeTask): string {
  const parts: string[] = [];
  if (task.due) parts.push(formatShortDue(task.due));
  if (typeof task.estimate_min === "number" && task.estimate_min > 0) {
    parts.push(`${task.estimate_min}m`);
  }
  return parts.join(" · ");
}

function priorityPillMeta(
  priority: AiOrganizeTask["priority"],
): { className: string; label: string } | null {
  if (priority === "high") return { className: "danger", label: "High" };
  if (priority === "medium") return { className: "warn", label: "Medium" };
  if (priority === "low") return { className: "low", label: "Low" };
  return null;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Failed to read image file."));
    reader.readAsDataURL(file);
  });
}

async function compressImageFile(file: File): Promise<AttachedImage> {
  const rawUrl = await readFileAsDataUrl(file);
  const id = generateUUID();

  if (typeof Image === "undefined" || typeof document === "undefined") {
    return { id, name: file.name || "screenshot.png", dataUrl: rawUrl, sizeBytes: file.size };
  }

  const probeCanvas = document.createElement("canvas");
  if (!probeCanvas.getContext("2d")) {
    return {
      id,
      name: file.name || "screenshot.png",
      dataUrl: rawUrl,
      sizeBytes: file.size,
    };
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      const timer = window.setTimeout(
        () => reject(new Error("Image decode timeout")),
        2000,
      );
      el.onload = () => {
        window.clearTimeout(timer);
        resolve(el);
      };
      el.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error("Image decode failed"));
      };
      el.src = rawUrl;
    });

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) {
      return { id, name: file.name || "screenshot.png", dataUrl: rawUrl, sizeBytes: file.size };
    }

    const scale = Math.min(1, MAX_IMAGE_DIM / Math.max(srcW, srcH));
    const dstW = Math.max(1, Math.round(srcW * scale));
    const dstH = Math.max(1, Math.round(srcH * scale));

    probeCanvas.width = dstW;
    probeCanvas.height = dstH;
    const ctx = probeCanvas.getContext("2d");
    if (!ctx) {
      return {
        id,
        name: file.name || "screenshot.png",
        dataUrl: rawUrl,
        sizeBytes: file.size,
        width: srcW,
        height: srcH,
      };
    }

    ctx.drawImage(img, 0, 0, dstW, dstH);
    const outMime = file.type === "image/png" && scale === 1 ? "image/png" : "image/jpeg";
    const compressedUrl = probeCanvas.toDataURL(outMime, 0.85);
    const finalUrl =
      compressedUrl.length > 0 && compressedUrl.length < rawUrl.length
        ? compressedUrl
        : rawUrl;
    const approxBytes = Math.round((finalUrl.length * 3) / 4);

    return {
      id,
      name: file.name || "screenshot.png",
      dataUrl: finalUrl,
      sizeBytes: approxBytes,
      width: dstW,
      height: dstH,
    };
  } catch {
    return {
      id,
      name: file.name || "screenshot.png",
      dataUrl: rawUrl,
      sizeBytes: file.size,
    };
  }
}

function AiOrganizeDialog({
  defaultFolderPath = "",
  onClose,
  onApplied,
  onOpenSettings,
}: Omit<AiOrganizeModalProps, "open">) {
  const { authorize, storageMode } = useAuth();
  const { board } = useWorkspace();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [config, setConfig] = useState<AiConfigResponse | null>(null);
  const [configLoaded, setConfigLoaded] = useState(storageMode === "local");
  const [text, setText] = useState("");
  const [images, setImages] = useState<AttachedImage[]>([]);
  const [preview, setPreview] = useState<AiOrganizePreview | null>(null);
  const [selectedRefs, setSelectedRefs] = useState<Set<string>>(() => new Set());
  const [organizing, setOrganizing] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState("");

  const isLocal = storageMode === "local";

  useEffect(() => {
    const dlg = dialogRef.current;
    if (dlg && !dlg.open) {
      if (typeof dlg.showModal === "function") {
        dlg.showModal();
      } else {
        dlg.setAttribute("open", "");
      }
    }
    queueMicrotask(() => textareaRef.current?.focus());
    return () => {
      if (dlg?.open) dlg.close();
    };
  }, []);

  useEffect(() => {
    if (isLocal) return;
    let active = true;
    aiApi
      .getConfig()
      .then((res) => {
        if (!active) return;
        setConfig(res);
        setConfigLoaded(true);
      })
      .catch(() => {
        if (!active) return;
        setConfigLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [isLocal]);

  const openTaskCount = useMemo(
    () =>
      Object.values(board.tasks).filter((task) => task.status === "open").length,
    [board.tasks],
  );

  const activeModelName = useMemo(() => {
    if (!config?.configured) return "";
    if (images.length > 0 && config.vision_model) return config.vision_model;
    return config.text_model;
  }, [config, images.length]);

  const taskTitleByRef = useMemo(() => {
    const map = new Map<string, string>();
    if (preview) {
      for (const task of preview.tasks) {
        map.set(task.ref, task.title);
      }
    }
    return map;
  }, [preview]);

  async function addFiles(fileList: File[]) {
    const valid = fileList.filter((f) => ACCEPTED_MIMES.has(f.type));
    if (valid.length === 0) {
      if (fileList.length > 0) {
        setError("Only PNG, JPEG, and WebP images are supported.");
      }
      return;
    }
    const remaining = MAX_IMAGES - images.length;
    if (remaining <= 0) {
      setError(`You can attach up to ${MAX_IMAGES} images per request.`);
      return;
    }
    setError("");
    const slice = valid.slice(0, remaining);
    const processed = await Promise.all(slice.map(compressImageFile));
    setImages((prev) => [...prev, ...processed].slice(0, MAX_IMAGES));
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = "";
    if (files.length > 0) {
      void addFiles(files);
    }
  }

  function handlePaste(e: ClipboardEvent) {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (item.kind === "file" && ACCEPTED_MIMES.has(item.type)) {
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      void addFiles(files);
    }
  }

  function handleDrop(e: DragEvent) {
    e.preventDefault();
    const files = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : [];
    if (files.length > 0) {
      void addFiles(files);
    }
  }

  async function handleOrganize() {
    if (organizing || isLocal || !canOrganize) return;
    setOrganizing(true);
    setError("");
    try {
      const result = await authorize((auth) =>
        aiApi.organize(auth, {
          text: text.trim(),
          images: images.map((img) => img.dataUrl),
          folder: defaultFolderPath,
        }),
      );
      setPreview(result);
      setSelectedRefs(new Set(result.tasks.map((task) => task.ref)));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setOrganizing(false);
    }
  }

  async function handleApply() {
    if (!preview || applying) return;
    const chosen = preview.tasks.filter((task) => selectedRefs.has(task.ref));
    if (chosen.length === 0) return;

    setApplying(true);
    setError("");
    try {
      const res = await authorize((auth) =>
        aiApi.apply(auth, {
          request_id: generateUUID(),
          folders: preview.folders,
          tasks: chosen,
        }),
      );
      onApplied(res);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setApplying(false);
    }
  }

  function toggleTask(ref: string) {
    setSelectedRefs((prev) => {
      const next = new Set(prev);
      if (next.has(ref)) {
        next.delete(ref);
      } else {
        next.add(ref);
      }
      return next;
    });
  }

  function handleTextareaKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      void handleOrganize();
    }
  }

  function resolveDepLabel(dep: string): string {
    const localTitle = taskTitleByRef.get(dep);
    if (localTitle) return localTitle;
    const existing = board.tasks[dep];
    if (existing) return existing.title;
    return dep;
  }

  const unconfigured = !isLocal && configLoaded && config !== null && !config.configured;
  const canOrganize =
    !isLocal &&
    !unconfigured &&
    (text.trim().length > 0 || images.length > 0);

  const totalDeps = preview
    ? preview.tasks.reduce(
        (sum, task) => sum + (task.after?.length ?? 0),
        0,
      )
    : 0;
  const selectedCount = preview
    ? preview.tasks.filter((task) => selectedRefs.has(task.ref)).length
    : 0;

  return (
    <dialog
      ref={dialogRef}
      className={`ws-ai-modal${preview ? " preview" : ""}`}
      aria-label={preview ? "Review plan" : "AI Organize"}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onPaste={preview ? undefined : handlePaste}
      onDragOver={preview ? undefined : (e) => e.preventDefault()}
      onDrop={preview ? undefined : handleDrop}
    >
      {!preview ? (
        <div className="ws-ai-modal-shell">
          <div className="ws-ai-modal-head">
            <div className="ws-ai-modal-head-l">
              <Sparkles
                size={16}
                style={{ color: "var(--accent-primary)" }}
                aria-hidden="true"
              />
              <span className="ws-ai-modal-title">AI Organize</span>
              {defaultFolderPath && (
                <span className="ws-ai-pill neutral">{defaultFolderPath}</span>
              )}
            </div>
            <div className="ws-ai-modal-head-r">
              {activeModelName && (
                <span className="ws-ai-pill ok">{activeModelName}</span>
              )}
              <button
                type="button"
                className="ws-ai-inline-action"
                aria-label="Close"
                onClick={onClose}
                style={{ color: "var(--text-muted)" }}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="ws-ai-modal-body">
            {isLocal && (
              <div className="ws-ai-warn-box" role="alert">
                <ShieldAlert size={16} aria-hidden="true" />
                <div>
                  <div className="ws-ai-warn-title">
                    AI Organize requires TaskFlow Server
                  </div>
                  <div className="ws-ai-warn-sub">
                    Local-Only mode stores data in your browser and cannot call
                    server-side AI endpoints.
                  </div>
                </div>
              </div>
            )}

            {unconfigured && (
              <div className="ws-ai-warn-box" role="alert">
                <ShieldAlert size={16} aria-hidden="true" />
                <div>
                  <div className="ws-ai-warn-title">
                    No AI provider configured
                  </div>
                  <div className="ws-ai-warn-sub">
                    Add your API key or local Ollama endpoint in Settings → AI &amp;
                    Models.
                  </div>
                  {onOpenSettings && (
                    <button
                      type="button"
                      className="ws-ai-inline-action"
                      onClick={() => {
                        onClose();
                        onOpenSettings();
                      }}
                      style={{ marginTop: 6 }}
                    >
                      Open AI &amp; Models settings
                    </button>
                  )}
                </div>
              </div>
            )}

            <textarea
              ref={textareaRef}
              className="ws-ai-textarea"
              aria-label="Notes or tasks to organize"
              placeholder="Paste meeting notes, brain dump, or attach a screenshot…"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={handleTextareaKeyDown}
              disabled={organizing || isLocal}
            />

            <div className="ws-ai-label-row">
              <span className="ws-ai-label">Images</span>
              <span className="ws-ai-foot-meta">⌘V or drop</span>
            </div>

            <div className="ws-ai-attach-strip">
              {images.map((img) => (
                <div key={img.id} className="ws-ai-thumb-chip">
                  <img
                    className="ws-ai-thumb-preview"
                    src={img.dataUrl}
                    alt={img.name}
                  />
                  <div className="ws-ai-thumb-meta">
                    <span className="ws-ai-thumb-name">{img.name}</span>
                    <span className="ws-ai-thumb-size">
                      {formatBytes(img.sizeBytes)}
                      {img.width && img.height
                        ? ` · ${img.width}×${img.height}`
                        : ""}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${img.name}`}
                    onClick={() =>
                      setImages((prev) => prev.filter((item) => item.id !== img.id))
                    }
                    style={{ color: "var(--text-muted)" }}
                  >
                    <X size={13} aria-hidden="true" />
                  </button>
                </div>
              ))}

              {images.length < MAX_IMAGES && (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    multiple
                    aria-label="Upload images"
                    onChange={handleFileChange}
                    style={{ display: "none" }}
                  />
                  <button
                    type="button"
                    className="ws-ai-add-img-btn"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={organizing || isLocal}
                  >
                    <ImagePlus size={14} aria-hidden="true" />
                    <span>Add image</span>
                  </button>
                </>
              )}
            </div>

            {error && (
              <div className="ws-ai-warn-box" role="alert">
                <ShieldAlert size={16} aria-hidden="true" />
                <div className="ws-ai-warn-title">{error}</div>
              </div>
            )}
          </div>

          <div className="ws-ai-modal-foot">
            <span className="ws-ai-foot-meta">
              {openTaskCount} {openTaskCount === 1 ? "open task" : "open tasks"}
            </span>
            <div className="ws-ai-footer-right">
              <button
                type="button"
                className="ws-ai-btn"
                onClick={onClose}
                disabled={organizing}
              >
                Cancel
              </button>
              <button
                type="button"
                className="ws-ai-btn primary"
                onClick={() => void handleOrganize()}
                disabled={!canOrganize || organizing}
              >
                {organizing ? (
                  <Loader2 size={13} aria-hidden="true" />
                ) : (
                  <Sparkles size={13} aria-hidden="true" />
                )}
                <span>{organizing ? "Organizing…" : "Organize  ⌘↵"}</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="ws-ai-modal-shell">
          <div className="ws-ai-modal-head">
            <div className="ws-ai-modal-head-l">
              <span className="ws-ai-modal-title">Review plan</span>
              <span className="ws-ai-pill ok">
                {preview.tasks.length}{" "}
                {preview.tasks.length === 1 ? "task" : "tasks"} · {totalDeps}{" "}
                {totalDeps === 1 ? "dep" : "deps"}
              </span>
            </div>
            <div className="ws-ai-modal-head-r">
              <button
                type="button"
                className="ws-ai-inline-action"
                style={{ color: "var(--text-secondary)" }}
                onClick={() => {
                  setPreview(null);
                  setError("");
                }}
                disabled={applying}
              >
                ← Edit input
              </button>
              <button
                type="button"
                className="ws-ai-inline-action"
                aria-label="Close"
                onClick={onClose}
                style={{ color: "var(--text-muted)" }}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="ws-ai-modal-body">
            {preview.warnings.length > 0 && (
              <div className="ws-ai-warn-box" role="status">
                <ShieldAlert size={16} aria-hidden="true" />
                <div>
                  {preview.warnings.map((warn, idx) => (
                    <div key={idx} className="ws-ai-warn-title">
                      {warn}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="ws-ai-plan-list">
              {preview.tasks.map((task) => {
                const checked = selectedRefs.has(task.ref);
                const prio = priorityPillMeta(task.priority);
                const dueMeta = formatDueAndEstimate(task);
                return (
                  <div
                    key={task.ref}
                    className={`ws-ai-plan-row${checked ? "" : " unchecked"}`}
                    onClick={() => toggleTask(task.ref)}
                  >
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      aria-label={`Select ${task.title}`}
                      className={`ws-ai-plan-cb${checked ? " checked" : ""}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleTask(task.ref);
                      }}
                    >
                      {checked && <Check size={12} aria-hidden="true" />}
                    </button>
                    <div className="ws-ai-plan-col">
                      <div className="ws-ai-plan-title">{task.title}</div>
                      <div className="ws-ai-plan-meta">
                        {task.folder && (
                          <span className="ws-ai-pill neutral">
                            {task.folder}
                          </span>
                        )}
                        {prio && (
                          <span className={`ws-ai-pill ${prio.className}`}>
                            {prio.label}
                          </span>
                        )}
                        {dueMeta && (
                          <span className="ws-ai-pill muted">{dueMeta}</span>
                        )}
                        {(task.after ?? []).map((dep) => (
                          <span key={dep} className="ws-ai-pill ok">
                            ↳ after {resolveDepLabel(dep)}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {error && (
              <div className="ws-ai-warn-box" role="alert">
                <ShieldAlert size={16} aria-hidden="true" />
                <div className="ws-ai-warn-title">{error}</div>
              </div>
            )}
          </div>

          <div className="ws-ai-modal-foot">
            <span className="ws-ai-foot-meta">
              {selectedCount} of {preview.tasks.length} selected
            </span>
            <div className="ws-ai-footer-right">
              <button
                type="button"
                className="ws-ai-btn"
                onClick={onClose}
                disabled={applying}
              >
                Cancel
              </button>
              <button
                type="button"
                className="ws-ai-btn primary"
                onClick={() => void handleApply()}
                disabled={selectedCount === 0 || applying}
              >
                {applying ? (
                  <Loader2 size={13} aria-hidden="true" />
                ) : (
                  <Check size={13} aria-hidden="true" />
                )}
                <span>
                  Apply {selectedCount}{" "}
                  {selectedCount === 1 ? "task" : "tasks"}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </dialog>
  );
}

export function AiOrganizeModal(props: AiOrganizeModalProps) {
  if (!props.open) return null;
  return (
    <AiOrganizeDialog
      defaultFolderPath={props.defaultFolderPath}
      onClose={props.onClose}
      onApplied={props.onApplied}
      onOpenSettings={props.onOpenSettings}
    />
  );
}

export interface AiUndoToastProps {
  count: number;
  undoing?: boolean;
  onUndo: () => void;
  onDismiss: () => void;
}

export function AiUndoToast({
  count,
  undoing = false,
  onUndo,
  onDismiss,
}: AiUndoToastProps) {
  return (
    <div className="ws-ai-toast" role="status" aria-live="polite">
      <CheckCircle2
        size={16}
        style={{ color: "var(--accent-primary)" }}
        aria-hidden="true"
      />
      <span className="ws-ai-toast-copy">
        Added {count} {count === 1 ? "task" : "tasks"}
      </span>
      <button
        type="button"
        className="ws-ai-toast-undo"
        disabled={undoing}
        onClick={onUndo}
      >
        <Undo2 size={12} aria-hidden="true" />
        <span>{undoing ? "Undoing…" : "Undo"}</span>
      </button>
      <button
        type="button"
        className="ws-ai-toast-close"
        aria-label="Dismiss"
        onClick={onDismiss}
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}
