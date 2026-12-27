import { useEffect, useRef, useState } from "react";
import {
  ReactFlow,
  BaseEdge,
  Handle,
  Position,
  ViewportPortal,
  type Node,
  type NodeProps,
  type EdgeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useWindowWidth } from "./columns";
import { FolderHeader, type FolderProps } from "./FolderListView";
import {
  graphLayout,
  lineage,
  edgeKey,
  type Layout,
  type Dependency,
} from "./graphLayout";
import type { WorkspaceEdge } from "./dag";
import { useWorkspace } from "./store";

const nodeTypes = {
  task: ({
    data,
  }: NodeProps<Node<{ title: string; status: string; across: boolean }>>) => (
    <div className="ws-node" data-status={data.status}>
      <span>{data.title}</span>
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
    <BaseEdge path={String(data?.path)} style={style} />
  ),
};

export function GraphView({ folderId, onSelect, onViewChange }: FolderProps) {
  const { board, view, mutate, lastError, clearError } = useWorkspace();
  const [done, setDone] = useState(false),
    [sub, setSub] = useState(false);
  const [selected, select] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const [remove, setRemove] = useState<WorkspaceEdge>();
  const cycle = useRef<HTMLDialogElement>(null),
    confirm = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const width = useWindowWidth(),
    across = width >= 768;
  const [layout, setLayout] = useState<Layout>();
  const [failed, setFailed] = useState(false);
  const folders = new Set([folderId]);
  if (sub)
    for (const id of folders)
      for (const f of Object.values(board.folders))
        if (!f.archived && f.parent_id === id) folders.add(f.id);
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
  // A selection or a rejected mutation must not reset the viewport.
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
  const focus = link ?? selected;
  const { up, down } = lineage(links, focus);
  const lit = (id: string) => id === focus || up.has(id) || down.has(id);
  const nodes: Node[] = [];
  for (const [id, { x, y, width: w, height: h }] of layout?.at ?? []) {
    if (!ids.has(id)) continue;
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
        title: board.tasks[id].title,
        status: view.summary[id].status,
      },
    });
  }
  const edges = links.flatMap((pair) => {
    const id = edgeKey(pair),
      path = layout?.paths.get(id);
    const [source, target] = pair;
    return path
      ? [
          {
            id,
            source,
            target,
            type: "dependency",
            data: { path },
            style: {
              stroke:
                lit(source) && lit(target)
                  ? "var(--primary)"
                  : "var(--outline)",
              strokeWidth: 2,
            },
          },
        ]
      : [];
  });
  function choose(id: string) {
    if (link === null) {
      select(id);
      onSelect(id);
    } else if (!link || !ids.has(link)) setLink(id);
    else if (link !== id) {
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
      <FolderHeader
        mode="graph"
        folderId={folderId}
        onViewChange={onViewChange}
      />
      <div className="ws-line ws-wrap ws-tools">
        <button aria-pressed={done} onClick={() => setDone(!done)}>
          Show done
        </button>
        <button aria-pressed={sub} onClick={() => setSub(!sub)}>
          Subfolders
        </button>
        <button
          aria-pressed={link !== null}
          onClick={() => setLink(link === null ? "" : null)}
        >
          Link
        </button>
      </div>
      <div className="ws-graph" ref={canvas}>
        {link !== null && (
          <div className="ws-link-hint" role="status">
            {ids.has(link)
              ? 'Select next task after "' + board.tasks[link].title + '"'
              : "Select prerequisite task"}
          </div>
        )}
        {failed ? (
          <p role="alert">Could not lay out the graph.</p>
        ) : (
          layout && (
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              nodesDraggable={false}
              nodesConnectable={false}
              fitView
              deleteKeyCode={null}
              onNodeClick={(_, node) => choose(node.id)}
              onPaneClick={() => select("")}
              onEdgeClick={(_, edge) => {
                setRemove({ before_id: edge.source, after_id: edge.target });
                confirm.current?.showModal();
              }}
            >
              <ViewportPortal>
                {layout.bands.map(({ x, y, width, height }, i) => (
                  <div
                    key={i}
                    className="ws-band"
                    style={{ left: x, top: y, width, height }}
                  />
                ))}
              </ViewportPortal>
            </ReactFlow>
          )
        )}
      </div>
      <dialog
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
        <button
          onClick={() => {
            cycle.current?.close();
            clearError();
          }}
        >
          Close
        </button>
      </dialog>
      <dialog
        ref={confirm}
        aria-label="Remove dependency"
        onKeyDown={(e) => e.stopPropagation()}
      >
        <p>
          Remove dependency between{" "}
          {board.tasks[remove?.before_id ?? ""]?.title} and{" "}
          {board.tasks[remove?.after_id ?? ""]?.title}?
        </p>
        <button onClick={() => confirm.current?.close()}>Cancel</button>
        <button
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
      </dialog>
    </>
  );
}
export default GraphView;
