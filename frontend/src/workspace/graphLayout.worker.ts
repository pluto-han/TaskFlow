import ELK, { type ElkNode } from "elkjs/lib/elk.bundled.js";

const elk = new ELK();

interface LayoutRequest {
  requestId: number;
  graph: ElkNode;
}

self.onmessage = async (event: MessageEvent<LayoutRequest>) => {
  const { requestId, graph } = event.data;
  try {
    const result = await elk.layout(graph);
    self.postMessage({ requestId, result });
  } catch (err) {
    self.postMessage({
      requestId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
