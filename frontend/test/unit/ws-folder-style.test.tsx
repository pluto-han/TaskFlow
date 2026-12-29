import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Folder, Server } from "lucide-react";
import { expect, it, vi } from "vitest";
import type { WorkspaceFolder } from "../../src/workspace/dag";
import { resolveFolderIcon } from "../../src/workspace/folderIcons";
import { FolderStyleDialog } from "../../src/workspace/FolderStyleDialog";

const sample: WorkspaceFolder = {
  id: "f1",
  parent_id: "",
  name: "Backend & Sync",
  color: "",
  icon: "",
  description: "",
  sort_mode: "manual",
  sort_key: "a0",
  archived: false,
  hidden_from_next: false,
  pinned: false,
  version: 1,
};

it("resolves known icons and falls back to Folder for unknown names", () => {
  expect(resolveFolderIcon("server")).toBe(Server);
  expect(resolveFolderIcon("non-existent-icon")).toBe(Folder);
  expect(resolveFolderIcon("")).toBe(Folder);
});

it("previews and saves selected folder color and icon", async () => {
  const onSave = vi.fn().mockResolvedValue(true);
  const onClose = vi.fn();
  render(
    <FolderStyleDialog folder={sample} onSave={onSave} onClose={onClose} />,
  );
  fireEvent.click(screen.getByRole("radio", { name: "Moss" }));
  fireEvent.click(screen.getByRole("radio", { name: "Server" }));
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(onSave).toHaveBeenCalledWith("#1B7A52", "server"),
  );
  expect(onClose).toHaveBeenCalledOnce();
});

it("keeps dialog open with an error alert when save fails", async () => {
  const onSave = vi.fn().mockResolvedValue(false);
  const onClose = vi.fn();
  render(
    <FolderStyleDialog folder={sample} onSave={onSave} onClose={onClose} />,
  );
  fireEvent.click(screen.getByRole("radio", { name: "Moss" }));
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /Could not save folder style/i,
  );
  expect(onClose).not.toHaveBeenCalled();
});
