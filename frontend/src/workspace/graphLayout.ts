// Adapted from NextTodo (MIT License), Copyright (c) 2026 JunieXD.
import type { ElkNode } from "elkjs/lib/elk-api.js";

export type Dependency = [string, string];

type Pending = {
  resolve: (node: ElkNode) => void;
  reject: (err: Error) => void;
};

let workerInstance: Worker | null = null;
let workerDisabled = false;
let nextRequestId = 1;
const pending = new Map<number, Pending & { graph: ElkNode }>();

function getFallbackEngine() {
  if (!fallbackEngine) {
    fallbackEngine = import("elkjs/lib/elk.bundled.js").then(
      ({ default: Bundled }) => new Bundled(),
    );
  }
  return fallbackEngine;
}

function getWorker(): Worker | null {
  if (workerDisabled || typeof Worker === "undefined") return null;
  if (!workerInstance) {
    try {
      workerInstance = new Worker(
        new URL("./graphLayout.worker.ts", import.meta.url),
        { type: "module" },
      );
      workerInstance.onmessage = (
        event: MessageEvent<{
          requestId: number;
          result?: ElkNode;
          error?: string;
        }>,
      ) => {
        const { requestId, result, error } = event.data;
        const entry = pending.get(requestId);
        if (!entry) return;
        pending.delete(requestId);
        if (error) entry.reject(new Error(error));
        else if (result) entry.resolve(result);
        else entry.reject(new Error("Empty ELK worker response"));
      };
      workerInstance.onerror = () => {
        workerDisabled = true;
        workerInstance = null;
        const entries = [...pending.values()];
        pending.clear();
        for (const entry of entries) {
          getFallbackEngine()
            .then((eng) => eng.layout(entry.graph))
            .then(entry.resolve, entry.reject);
        }
      };
    } catch {
      workerDisabled = true;
      return null;
    }
  }
  return workerInstance;
}

let fallbackEngine: Promise<{ layout: (g: ElkNode) => Promise<ElkNode> }> | null =
  null;

async function runElkLayout(graph: ElkNode): Promise<ElkNode> {
  const worker = getWorker();
  if (worker) {
    return new Promise<ElkNode>((resolve, reject) => {
      const requestId = nextRequestId++;
      pending.set(requestId, { resolve, reject, graph });
      worker.postMessage({ requestId, graph });
    });
  }
  return (await getFallbackEngine()).layout(graph);
}
export function lineage(
  edges: Dependency[],
  id: string,
): { up: Set<string>; down: Set<string> } {
  const walk = (from: 0 | 1) => {
    const next = new Map<string, string[]>();
    for (const e of edges)
      next.set(e[from], [...(next.get(e[from]) ?? []), e[1 - from]]);
    const found = new Set<string>();
    const stack = [id];
    while (stack.length) {
      for (const m of next.get(stack.pop()!) ?? []) {
        if (!found.has(m)) {
          found.add(m);
          stack.push(m);
        }
      }
    }
    return found;
  };
  return { up: walk(1), down: walk(0) };
}

/** Tasks linked with each other, directly or through others, and the dependencies between them. */
export interface Chain {
  tasks: string[];
  edges: Dependency[];
}

/** `tasks` as `edges` link them: the chains, in the order of the first of each, their tasks in the order given; and the
 * tasks linked with none of the others. */
function chainsOf(
  tasks: string[],
  edges: Dependency[],
): { chains: Chain[]; loose: string[] } {
  const linked = new Map<string, string[]>(tasks.map((id) => [id, []]));
  for (const [a, b] of edges) {
    linked.get(a)!.push(b);
    linked.get(b)!.push(a);
  }
  const of = new Map<string, Chain>();
  const chains: Chain[] = [];
  for (const first of tasks) {
    if (of.has(first) || !linked.get(first)!.length) continue;
    const chain: Chain = { tasks: [], edges: [] };
    chains.push(chain);
    const todo = [first];
    for (let id = todo.pop(); id; id = todo.pop()) {
      if (of.has(id)) continue;
      of.set(id, chain);
      todo.push(...linked.get(id)!);
    }
  }
  for (const id of tasks) of.get(id)?.tasks.push(id);
  for (const e of edges) of.get(e[0])!.edges.push(e);
  return { chains, loose: tasks.filter((id) => !of.has(id)) };
}

/** The most tasks side by side in one layer, which sets how wide nodes can be on a phone. */
function widest(tasks: string[], edges: Dependency[]): number {
  const after = new Map<string, string[]>(tasks.map((id) => [id, []]));
  const waiting = new Map<string, number>(tasks.map((id) => [id, 0]));
  for (const [a, b] of edges) {
    after.get(a)!.push(b);
    waiting.set(b, waiting.get(b)! + 1);
  }
  // Each layer is of those with nothing left before them once the layers before are taken away.
  let most = 1;
  for (let layer = tasks.filter((id) => !waiting.get(id)); layer.length;) {
    most = Math.max(most, layer.length);
    layer = layer.flatMap((id) =>
      after.get(id)!.filter((b) => {
        waiting.set(b, waiting.get(b)! - 1);
        return !waiting.get(b);
      }),
    );
  }
  return most;
}
export interface Size {
  width: number;
  height: number;
}

export interface Place {
  x: number;
  y: number;
}

export interface Layout extends Size {
  /** The tasks' top-left corners and sizes. */
  at: Map<string, Place & Size>;
  /** SVG paths of the dependencies, by `before>after`. */
  paths: Map<string, string>;
  /** What is drawn under each chain, to tell it from the next. */
  bands: (Size & Place & { tasks: string[] })[];
}

export const edgeKey = ([a, b]: Dependency) => `${a}>${b}`;

/** Between tasks side by side, and between layers; how far a band goes past its chain, and the bands from each other and
 * from the edges. */
const spacing = (across: boolean) =>
  across
    ? { beside: 16, layers: 64, band: 14, between: 14 }
    : { beside: 12, layers: 44, band: 12, between: 12 };

/** Left to right on desktops, top to bottom on phones, in the width there is, `room`: chains go side by side where there is
 * enough on phones. The tasks `height` high. */
export async function graphLayout(
  tasks: string[],
  edges: Dependency[],
  across: boolean,
  room: number,
): Promise<Layout> {
  const height = 76;
  const { beside, layers, band, between } = spacing(across);
  /** Tasks `n` side by side: on phones for them to fit, or two chains of one, as far as titles stay readable. */
  const sized = (n: number): Size => {
    const each =
      n === 1
        ? (room - 4 * band - 3 * between) / 2
        : (room - 2 * (band + between) - (n - 1) * beside) / n;
    return {
      width: across ? 208 : Math.floor(Math.max(120, Math.min(168, each))),
      height,
    };
  };
  const { chains, loose } = chainsOf(tasks, edges);
  const at: Layout["at"] = new Map();
  const paths: Layout["paths"] = new Map();
  const bands: Layout["bands"] = [];
  const bandHeader = 28;
  const start = between + band;
  let [x, y, right, bottom] = [start, start, 0, 0];
  const laidOut = await Promise.all(
    chains.map((c) =>
      layoutChain(c, sized(widest(c.tasks, c.edges)), across, beside, layers),
    ),
  );
  for (const [idx, chain] of laidOut.entries()) {
    if (bands.length && (across || x + chain.width! + start > room))
      [x, y] = [start, bottom + band + between + band];
    const bodyY = y + bandHeader;
    for (const n of chain.children!)
      at.set(n.id, { x: x + n.x!, y: bodyY + n.y!, width: n.width!, height });
    for (const e of chain.edges!)
      paths.set(e.id, path(e.sections![0], { x, y: bodyY }));
    bands.push({
      x: x - band,
      y: y - band,
      width: chain.width! + 2 * band,
      height: chain.height! + 2 * band + bandHeader,
      tasks: chains[idx].tasks,
    });
    right = Math.max(right, x + chain.width! + band);
    bottom = Math.max(bottom, bodyY + chain.height!);
    x += chain.width! + band + between + band;
  }
  if (loose.length) {
    const top = bands.length ? bottom + band + between + band : start;
    const node = sized(1);
    const [dx, dy] = [node.width + beside, height + beside];
    const columns = Math.max(1, Math.floor((room - 2 * start + beside) / dx));
    loose.forEach((id, i) =>
      at.set(id, {
        x: start + (i % columns) * dx,
        y: top + Math.floor(i / columns) * dy,
        ...node,
      }),
    );
    right = Math.max(
      right,
      start + Math.min(loose.length, columns) * dx - beside + band,
    );
    bottom = top + Math.ceil(loose.length / columns) * dy - beside;
  }
  return {
    width: right + between,
    height: bottom + start,
    at,
    paths,
    bands,
  };
}

async function layoutChain(
  { tasks, edges }: Chain,
  node: Size,
  across: boolean,
  beside: number,
  layers: number,
): Promise<ElkNode> {
  return runElkLayout({
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": across ? "RIGHT" : "DOWN",
      "elk.padding": "[top=0,left=0,bottom=0,right=0]",
      "elk.spacing.nodeNode": String(beside),
      "elk.layered.spacing.nodeNodeBetweenLayers": String(layers),
      // Everything that can be done now goes in the first layer.
      "elk.layered.layering.strategy": "LONGEST_PATH_SOURCE",
      // In a layer as the list has them, as far as no lines cross for it.
      "elk.layered.considerModelOrder.strategy": "PREFER_NODES",
      // Straighter chains and a more compact drawing than the default placement.
      "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
      // Curves that keep clear of the tasks.
      "elk.edgeRouting": "SPLINES",
      "elk.layered.edgeRouting.splines.mode": "CONSERVATIVE",
    },
    children: tasks.map((id) => ({ id, ...node })),
    edges: edges.map((e) => ({
      id: edgeKey(e),
      sources: [e[0]],
      targets: [e[1]],
    })),
  });
}

/** The SVG path of a line ELK laid out, of a chain that is at `by`. A spline comes as cubic Bézier segments: its bend points
 * and end point in threes. */
function path(
  {
    startPoint,
    bendPoints = [],
    endPoint,
  }: { startPoint: Place; bendPoints?: Place[]; endPoint: Place },
  by: Place,
): string {
  const [s, ...p] = [startPoint, ...bendPoints, endPoint].map(
    (q) => `${q.x + by.x} ${q.y + by.y}`,
  );
  let d = `M${s}`;
  for (let i = 0; i < p.length; i += 3) d += ` C${p.slice(i, i + 3).join(" ")}`;
  return d;
}
