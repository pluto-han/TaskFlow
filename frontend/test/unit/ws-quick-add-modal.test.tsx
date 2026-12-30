import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QuickAddModal } from "../../src/workspace/QuickAddModal";
import { WorkspaceProvider } from "../../src/workspace/store";

vi.mock("../../src/auth/AuthProvider", () => ({
  useAuth: () => ({
    authorize: (fn: (auth: { csrf: string }) => unknown) => fn({ csrf: "x" }),
  }),
}));

const fetchMock = vi.fn<typeof fetch>();

function setupModal(onClose = vi.fn()) {
  const board = {
    seq: 1,
    timezone: "UTC",
    folders: {
      "f-front": {
        id: "f-front",
        parent_id: "",
        name: "Frontend & DAG",
        color: "#2563EB",
        icon: "layout-grid",
        description: "",
        sort_mode: "manual",
        sort_key: "a0",
        archived: false,
        hidden_from_next: false,
        version: 1,
      },
    },
    tasks: {},
    edges: [],
    next_order: {},
  };
  let lastOps: unknown[] = [];
  let seq = 1;
  vi.stubGlobal("EventSource", undefined);
  vi.stubGlobal(
    "fetch",
    fetchMock.mockImplementation(async (url, init) => {
      const path = String(url);
      if (path.includes("/v1/snapshot")) return Response.json(board);
      if (path.includes("/v1/mutations")) {
        const body = JSON.parse(String(init?.body ?? "{}"));
        lastOps = body.ops ?? [];
        seq += 1;
        return Response.json({
          id: body.id,
          seq,
          actor: "You",
          created_at: Date.now(),
          undo_of_seq: 0,
          effects: { before: board, after: board },
        });
      }
      return Response.json({});
    }),
  );

  render(
    <WorkspaceProvider>
      <QuickAddModal open onClose={onClose} />
    </WorkspaceProvider>,
  );
  return { onClose, getLastOps: () => lastOps };
}

describe("QuickAddModal", () => {
  beforeEach(() => {
    fetchMock.mockReset();
  });

  it("parses English NLP time range, priority, and folder, and supports Create more", async () => {
    const { onClose, getLastOps } = setupModal();
    const input = await screen.findByLabelText("Task title");

    // Check Create more so modal stays open after submit
    fireEvent.click(screen.getByLabelText("Create more"));
    fireEvent.change(input, {
      target: {
        value:
          "Profile ELK worker memory spikes tomorrow 3pm-4pm !high @Frontend",
      },
    });

    expect(screen.getByLabelText("Parsed properties")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /Add task/i }));

    await waitFor(() => expect(getLastOps()).toHaveLength(1));
    expect(getLastOps()[0]).toMatchObject({
      type: "create_task",
      task: {
        title: "Profile ELK worker memory spikes",
        folder_id: "f-front",
        priority: "high",
        scheduled_start_min: 900,
        scheduled_duration_min: 60,
      },
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(input).toHaveValue("");

    // Uncheck Create more -> submit closes modal
    fireEvent.click(screen.getByLabelText("Create more"));
    fireEvent.change(input, { target: { value: "Write release blog post" } });
    fireEvent.click(screen.getByRole("button", { name: /Add task/i }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("supports custom Folder and Priority popovers and unified Due dialog without native selects", async () => {
    const { getLastOps } = setupModal();
    const input = await screen.findByLabelText("Task title");

    // No native selects or date inputs inside the toolbar
    expect(document.querySelector(".qam-toolbar select")).toBeNull();
    expect(document.querySelector('.qam-toolbar input[type="date"]')).toBeNull();

    // Pick folder from styled popover
    fireEvent.click(screen.getByRole("button", { name: "Task folder" }));
    fireEvent.click(screen.getByRole("option", { name: "Frontend & DAG" }));

    // Pick priority from styled popover
    fireEvent.click(screen.getByRole("button", { name: "Task priority" }));
    fireEvent.click(screen.getByRole("option", { name: "High" }));

    // Submit
    fireEvent.change(input, { target: { value: "Ship quick add redesign" } });
    fireEvent.click(screen.getByRole("button", { name: /Add task/i }));

    await waitFor(() => expect(getLastOps()).toHaveLength(1));
    expect(getLastOps()[0]).toMatchObject({
      type: "create_task",
      task: {
        title: "Ship quick add redesign",
        folder_id: "f-front",
        priority: "high",
      },
    });
  });

  it("shows @ command suggestions first and reveals folders after selecting @folder", async () => {
    setupModal();
    const input = await screen.findByLabelText("Task title");

    fireEvent.change(input, {
      target: { value: "Fix cache @", selectionStart: 11 },
    });

    const listbox = screen.getByRole("listbox", {
      name: "Quick add suggestions",
    });
    expect(listbox).toBeVisible();
    expect(screen.getByRole("option", { name: /@folder/i })).toBeVisible();
    expect(screen.getByRole("option", { name: /@due/i })).toBeVisible();
    expect(screen.getByRole("option", { name: /@priority/i })).toBeVisible();
    expect(
      screen.queryByRole("option", { name: /Frontend & DAG/i }),
    ).toBeNull();

    // Selecting @folder inserts @folder: and opens the folder list
    fireEvent.click(screen.getByRole("option", { name: /@folder/i }));
    expect(input).toHaveValue("Fix cache @folder:");
    expect(
      screen.getByRole("option", { name: /Frontend & DAG/i }),
    ).toBeVisible();

    fireEvent.click(screen.getByRole("option", { name: /Frontend & DAG/i }));
    expect(input).toHaveValue('Fix cache @folder:"Frontend & DAG" ');
    expect(screen.getByLabelText("Parsed properties")).toBeVisible();
  });
});
