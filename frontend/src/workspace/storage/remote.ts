import { dagApi, openSyncStream } from "../../api/dag";
import type { BrowserAuth } from "../../api/types";
import { resolveWorkspacePrefs } from "../dag";
import type { WorkspaceStorageDriver } from "./driver";

export type Authorizer = <T>(
  operation: (credentials: BrowserAuth) => Promise<T>,
) => Promise<T>;

export function createRemoteServerDriver(
  authorize: Authorizer,
): WorkspaceStorageDriver {
  return {
    mode: "remote",
    async loadSnapshot() {
      const {
        seq,
        folders,
        tasks,
        edges,
        next_order,
        timezone,
        prefs,
        prefs_version,
      } = await authorize(dagApi.snapshot);
      return {
        seq,
        board: {
          folders,
          tasks,
          edges,
          next_order,
          timezone,
          prefs: resolveWorkspacePrefs(prefs),
          prefs_version: prefs_version ?? 0,
        },
      };
    },
    loadChanges(since, limit = 100) {
      return authorize(() => dagApi.changes(since, limit));
    },
    applyMutations(id, ops) {
      return authorize((auth) => dagApi.mutate(auth, id, ops));
    },
    undo(seq) {
      return authorize((auth) => dagApi.undo(auth, seq));
    },
    async loadHistory(limit = 100) {
      const res = await authorize(() => dagApi.history(limit));
      return Array.isArray(res?.batches) ? res.batches : [];
    },
    loadExamplePlan() {
      return authorize(dagApi.examplePlan);
    },
    async listTemplates() {
      const res = await authorize(dagApi.listTemplates);
      return Array.isArray(res?.templates) ? res.templates : [];
    },
    saveTemplate(template) {
      return authorize((auth) => dagApi.saveTemplate(auth, template));
    },
    deleteTemplate(id) {
      return authorize((auth) => dagApi.deleteTemplate(auth, id));
    },
    subscribe(onWake, onState) {
      return openSyncStream(onWake, onState);
    },
  };
}
