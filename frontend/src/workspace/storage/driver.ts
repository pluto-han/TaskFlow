import type { Batch, Operation } from "../../api/dag";
import type { WorkspaceBoard, WorkspaceTemplate } from "../dag";

export type StorageMode = "local" | "remote";

export interface WorkspaceSnapshot {
  board: WorkspaceBoard;
  seq: number;
}

export interface WorkspaceChangesPage {
  seq: number;
  latest_seq: number;
  batches: Batch[];
  has_more: boolean;
}

export interface WorkspaceStorageDriver {
  readonly mode: StorageMode;
  loadSnapshot(): Promise<WorkspaceSnapshot>;
  loadChanges?(since: number, limit?: number): Promise<WorkspaceChangesPage>;
  applyMutations(id: string, ops: Operation[]): Promise<Batch>;
  undo(seq: number): Promise<Batch>;
  loadHistory(limit?: number): Promise<Batch[]>;
  loadExamplePlan(): Promise<Batch>;
  listTemplates?(): Promise<WorkspaceTemplate[]>;
  saveTemplate?(template: WorkspaceTemplate): Promise<WorkspaceTemplate>;
  deleteTemplate?(id: string): Promise<void>;
  replaceBoard?(board: WorkspaceBoard): Promise<void>;
  getMeta?(): Promise<{ revision: number; device_id: string }>;
  subscribe?(
    onWake: (seq: number) => void,
    onState: (state: "synced" | "reconnecting") => void,
  ): () => void;
}
