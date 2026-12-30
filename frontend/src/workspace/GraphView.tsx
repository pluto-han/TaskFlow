import { useEffect, useRef, useState } from "react";
import {
  BaseEdge,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  ViewportPortal,
  useReactFlow,
  type EdgeProps,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  Check,
  Clock,
  Link2,
  Maximize2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useWindowWidth } from "./columns";
import type { WorkspaceEdge } from "./dag";
import { formatSmartDate } from "./dateFormat";
import { FolderIcon } from "./folderIcons";
import { FolderHeader, type FolderProps } from "./FolderListView";
import {
  edgeKey,
  graphLayout,
  lineage,
  type Dependency,
  type Layout,
} from "./graphLayout";
import { workspaceDate } from "./shortSyntax";
import { useWorkspace } from "./store";

type TaskNodeData = {
  title: string;
  status: string;
  across: boolean;
  meta: string;
  metaTone?: "overdue" | "today";
  className: string;
};

const nodeTypes = {
  task: ({ data }: NodeProps<Node<TaskNodeData>>) => (
    <div
      className={data.className}
      data-status={data.status}
    >
      <span className="n-title">{data.title}</span>
      {data.meta && (
        <span
          className={`n-meta${data.metaTone ? ` ${data.metaTone}` : ""}`}
        >
          <Clock size={11} />
          <span>{data.meta}</span>
        </span>
      )}
      <Handle
        type="target"
        position={data.across ? Position.Left : Position.Top}
      />
      <Handle
        type="source"
        position={data.across ? Position.Right : Position.Bottom}
      />
    </div>
  ),
};

const edgeTypes = {
  dependency: ({ data, style }: EdgeProps) => (
    <BaseEdge
      path={String(data?.path ?? "")}
      markerEnd={data?.marker ? String(data.marker) : undefined}
      interactionWidth={18}
      style={style}
    />
  ),
};

function GraphCanvas({
  folderId,
  embedded = false,
  selectedId,
  onSelect,
  onViewChange,
  quickAdd,
  onQuickAdd,
}: FolderProps) {
  const { board, view, mutate, lastError, clearError } = useWorkspace();
  const flow = useReactFlow();
  const [done, setDone] = useState(false);
  const [sub, setSub] = useState(false);
  const [selected, select] = useState(selectedId ?? "");
  const [link, setLink] = useState<string | null>(null);
  const [remove, setRemove] = useState<WorkspaceEdge>();
  const cycle = useRef<HTMLDialogElement>(null);
  const confirm = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const width = useWindowWidth();
  const across = width >= 768;
  const [layout, setLayout] = useState<Layout>();
  const [failed, setFailed] = useState(false);
  const today = workspaceDate(board.timezone);

  const folders = new Set([folderId]);
  if (sub) {
    for (const id of folders) {
      for (const f of Object.values(board.folders)) {
        if (!f.archived && f.parent_id === id) folders.add(f.id);
      }
    }
  }
  const ids = new Set(
    Object.values(board.tasks)
      .filter(
        (t) =>
          folders.has(t.folder_id) &&
          !t.archived &&
          (done || t.status === "open"),
      )
      .map((t) => t.id),
  );
  const links: Dependency[] = board.edges
    .filter((e) => ids.has(e.before_id) && ids.has(e.after_id))
    .map((e) => [e.before_id, e.after_id]);

  // A selection or rejected mutation must not reset the viewport.
  const topology = JSON.stringify([[...ids], links]);
  useEffect(() => {
    let stale = false;
    const [tasks, edges]: [string[], Dependency[]] = JSON.parse(topology);
    graphLayout(
      tasks,
      edges,
      across,
      canvas.current?.clientWidth || width,
    ).then(
      (result) => {
        if (!stale) {
          setLayout(result);
          setFailed(false);
        }
      },
      () => {
        if (!stale) setFailed(true);
      },
    );
    return () => {
      stale = true;
    };
  }, [topology, width, across]);

  const error = lastError?.code === "CYCLE_DETECTED" ? lastError : null;
  const linkRef = useRef(link);
  useEffect(() => {
    linkRef.current = link;
  }, [link]);
  useEffect(() => {
    if (error && !cycle.current?.open) cycle.current?.showModal();
  }, [error]);
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target;
      if (
        (target instanceof HTMLElement &&
          (target.isContentEditable ||
            ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))) ||
        e.defaultPrevented ||
        document.querySelector("dialog[open]")
      )
        return;
      if (e.key === "Escape" && linkRef.current !== null) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setLink(null);
        return;
      }
      if (
        e.key.toLowerCase() === "k" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.shiftKey
      ) {
        e.preventDefault();
        setLink((v) => (v === null ? "" : null));
      }
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const activeSelected = selectedId !== undefined ? selectedId : selected;
  const focus = link !== null ? link : activeSelected;
  const hasFocus = !!focus && ids.has(focus);
  const { up, down } = lineage(links, hasFocus ? focus : "");
  const inLineage = (id: string) =>
    !hasFocus || id === focus || up.has(id) || down.has(id);
  const lit = (id: string) =>
    hasFocus && (id === focus || up.has(id) || down.has(id));
  const litEdge = (source: string, target: string) =>
    hasFocus &&
    ((source === focus && down.has(target)) ||
      (target === focus && up.has(source)) ||
      (up.has(source) && up.has(target)) ||
      (down.has(source) && down.has(target)));

  const nodes: Node<TaskNodeData>[] = [];
  for (const [id, { x, y, width: w, height: h }] of layout?.at ?? []) {
    if (!ids.has(id)) continue;
    const task = board.tasks[id];
    const summary = view.summary[id];
    const status = summary.status;
    let meta = "";
    let metaTone: "overdue" | "today" | undefined;
    if (status === "paused") {
      meta = "Paused";
    } else if (task.due) {
      const smart = formatSmartDate(task.due, today, {
        isOpen: task.status === "open",
      });
      if (smart) {
        meta = smart.label;
        metaTone = smart.tone;
      }
    }

    const nodeClass = [
      "node",
      "ws-node",
      status,
      meta && "has-meta",
      hasFocus && id === focus && "sel",
      hasFocus && !inLineage(id) && "dim",
      link !== null && link === id && "source",
    ]
      .filter(Boolean)
      .join(" ");

    nodes.push({
      id,
      type: "task",
      position: { x, y },
      width: w,
      height: h,
      handles: [
        {
          type: "source",
          position: across ? Position.Right : Position.Bottom,
          x: across ? w : w / 2,
          y: across ? h / 2 : h,
        },
        {
          type: "target",
          position: across ? Position.Left : Position.Top,
          x: across ? 0 : w / 2,
          y: across ? h / 2 : 0,
        },
      ],
      className: lit(id) ? "ws-lit" : undefined,
      data: {
        across,
        title: task.title,
        status,
        meta,
        metaTone,
        className: nodeClass,
      },
    });
  }

  const edges = links.flatMap((pair) => {
    const id = edgeKey(pair);
    const path = layout?.paths.get(id);
    const [source, target] = pair;
    const isHl = litEdge(source, target);
    return path
      ? [
          {
            id,
            source,
            target,
            type: "dependency",
            className: isHl ? "hl" : hasFocus ? "dim" : undefined,
            data: {
              path,
              marker: isHl ? "url(#arrow-hl)" : "url(#arrow)",
            },
          },
        ]
      : [];
  });

  function choose(id: string) {
    if (link === null) {
      select(id);
      onSelect(id);
    } else if (!link || !ids.has(link)) {
      setLink(id);
    } else if (link !== id) {
      void mutate(
        [{ type: "add_dependency", edge: { before_id: link, after_id: id } }],
        "Added dependency",
      ).then((ok) => {
        if (ok) setLink(null);
      });
    }
  }

  return (
    <>
      {!embedded && (
        <FolderHeader
          mode="graph"
          folderId={folderId}
          onViewChange={onViewChange}
          onQuickAdd={onQuickAdd}
        />
      )}
      {!embedded && quickAdd}
      <div className="graph-area">
        <div className="graph-tools">
          <button
            type="button"
            className={`chip${done ? " on" : ""}`}
            aria-pressed={done}
            onClick={() => setDone(!done)}
          >
            {done && <Check size={14} />}
            Show done
          </button>
          <button
            type="button"
            className={`chip${sub ? " on" : ""}`}
            aria-pressed={sub}
            onClick={() => setSub(!sub)}
          >
            {sub && <Check size={14} />}
            Subfolders
          </button>
          <span className="spacer" />
          <button
            type="button"
            className="icon-btn sm"
            aria-label="Zoom out"
            title="Zoom out"
            onClick={() => void flow.zoomOut({ duration: 150 })}
          >
            <ZoomOut size={16} />
          </button>
          <button
            type="button"
            className="icon-btn sm"
            aria-label="Zoom in"
            title="Zoom in"
            onClick={() => void flow.zoomIn({ duration: 150 })}
          >
            <ZoomIn size={16} />
          </button>
          <button
            type="button"
            className="icon-btn sm"
            aria-label="Fit view"
            title="Fit view"
            onClick={() => void flow.fitView({ duration: 200, padding: 0.16 })}
          >
            <Maximize2 size={15} />
          </button>
          <button
            type="button"
            className={`chip${link !== null ? " on" : ""}`}
            aria-pressed={link !== null}
            onClick={() => setLink(link === null ? "" : null)}
          >
            <Link2 size={15} />
            Link
          </button>
        </div>

        <div className="graph-wrap" ref={canvas}>
          {link !== null && (
            <div className="connect-banner" role="status">
              {ids.has(link)
                ? 'Select next task after "' + board.tasks[link].title + '"'
                : "Select prerequisite task"}
            </div>
          )}
          <svg className="graph-defs" aria-hidden="true">
            <defs>
              <marker
                id="arrow"
                viewBox="0 0 10 10"
                refX="7"
                refY="5"
                markerWidth="7"
                markerHeight="7"
                orient="auto-start-reverse"
              >
                <path d="M1 1.5L8 5 1 8.5" />
              </marker>
              <marker
                id="arrow-hl"
                viewBox="0 0 10 10"
                refX="7"
                refY="5"
                markerWidth="7"
                markerHeight="7"
                orient="auto-start-reverse"
              >
                <path d="M1 1.5L8 5 1 8.5" />
              </marker>
            </defs>
          </svg>
          {failed ? (
            <p className="empty" role="alert">
              Could not lay out the graph.
            </p>
          ) : ids.size === 0 ? (
            <p className="empty">
              No tasks in this folder yet. Add tasks above and use Link (K) to
              draw dependencies.
            </p>
          ) : (
            layout && (
              <ReactFlow
                nodes={nodes}
                edges={edges}
                nodeTypes={nodeTypes}
                edgeTypes={edgeTypes}
                nodesDraggable={false}
                nodesConnectable={false}
                onlyRenderVisibleElements
                fitView
                fitViewOptions={{ padding: 0.16 }}
                minZoom={0.35}
                maxZoom={2.2}
                deleteKeyCode={null}
                proOptions={{ hideAttribution: true }}
                onNodeClick={(_, node) => choose(node.id)}
                onPaneClick={() => select("")}
                onEdgeClick={(_, edge) => {
                  setRemove({ before_id: edge.source, after_id: edge.target });
                  confirm.current?.showModal();
                }}
              >
                <ViewportPortal>
                  {layout.bands.map(({ x, y, width, height, tasks }, i) => {
                    const bandFolderIds = new Set(
                      tasks.map((id) => board.tasks[id]?.folder_id ?? ""),
                    );
                    const bandFolderId =
                      bandFolderIds.size === 1
                        ? [...bandFolderIds][0]
                        : folderId;
                    const bandFolder = board.folders[bandFolderId];
                    const bandLabel =
                      bandFolder?.name ?? board.folders[folderId]?.name ?? "";
                    return (
                      <div
                        key={i}
                        className="graph-band"
                        style={{
                          transform: `translate(${x}px, ${y}px)`,
                          width,
                          height,
                        }}
                      >
                        {bandLabel && (
                          <div className="graph-band-label">
                            <span
                              className="graph-band-ic"
                              style={
                                bandFolder?.color
                                  ? { color: bandFolder.color }
                                  : undefined
                              }
                              aria-hidden="true"
                            >
                              <FolderIcon name={bandFolder?.icon} size={13} />
                            </span>
                            <span>{bandLabel}</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </ViewportPortal>
              </ReactFlow>
            )
          )}
          <div className="graph-legend" aria-label="Graph legend">
            <span className="legend-item">
              <span className="legend-dot ready" aria-hidden="true" />
              Ready
            </span>
            <span className="legend-item">
              <span className="legend-dot blocked" aria-hidden="true" />
              Blocked
            </span>
            <span className="legend-item">
              <span className="legend-dot done" aria-hidden="true" />
              Done
            </span>
          </div>
        </div>
      </div>

      <dialog
        className="ws-dialog cycle-dialog"
        aria-label="Dependency cycle"
        ref={cycle}
        onCancel={clearError}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <h2>This dependency would create a cycle</h2>
        <p>
          {error?.cyclePath
            ?.map((id) =>
              board.tasks[id]
                ? "#" + board.tasks[id].number + " " + board.tasks[id].title
                : id,
            )
            .join(" → ")}
        </p>
        <div className="dialog-actions">
          <button
            type="button"
            className="filled-btn"
            autoFocus
            onClick={() => {
              cycle.current?.close();
              clearError();
            }}
          >
            Close
          </button>
        </div>
      </dialog>

      <dialog
        className="ws-dialog"
        ref={confirm}
        aria-label="Remove dependency"
        onKeyDown={(e) => e.stopPropagation()}
      >
        <h2>Remove dependency?</h2>
        <p>
          Remove dependency between{" "}
          {board.tasks[remove?.before_id ?? ""]?.title} and{" "}
          {board.tasks[remove?.after_id ?? ""]?.title}?
        </p>
        <div className="dialog-actions">
          <button
            type="button"
            className="text-btn"
            autoFocus
            onClick={() => confirm.current?.close()}
          >
            Cancel
          </button>
          <button
            type="button"
            className="text-btn danger-text"
            onClick={() => {
              confirm.current?.close();
              if (remove)
                void mutate(
                  [{ type: "remove_dependency", edge: remove }],
                  "Removed dependency",
                );
            }}
          >
            Remove
          </button>
        </div>
      </dialog>
    </>
  );
}

export function GraphView(props: FolderProps) {
  return (
    <ReactFlowProvider>
      <GraphCanvas {...props} />
    </ReactFlowProvider>
  );
}

export default GraphView;
