import { lazy, Suspense } from "react";
import { useWindowWidth } from "./columns";
import {
  FolderHeader,
  FolderListView,
  type FolderProps,
} from "./FolderListView";

const GraphView = lazy(() => import("./GraphView"));

export function FolderSplitView(props: FolderProps) {
  const width = useWindowWidth();

  // Narrow viewports fall back to List so neither pane is cramped.
  if (width < 1024) {
    return <FolderListView {...props} />;
  }

  return (
    <>
      <FolderHeader
        folderId={props.folderId}
        mode="split"
        onViewChange={props.onViewChange}
        onQuickAdd={props.onQuickAdd}
      />
      <div className="split-layout">
        <div className="split-list">
          <FolderListView {...props} embedded />
        </div>
        <div className="split-graph">
          <Suspense
            fallback={
              <p className="empty" role="status">
                Loading graph…
              </p>
            }
          >
            <GraphView {...props} embedded quickAdd={undefined} />
          </Suspense>
        </div>
      </div>
    </>
  );
}
