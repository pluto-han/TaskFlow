import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QuickAddModal } from "../../src/workspace/QuickAddModal";
import { parseQuickAdd } from "../../src/workspace/shortSyntax";
import { WorkspaceProvider } from "../../src/workspace/store";

vi.mock("../../src/auth/AuthProvider", () => ({
  useAuth: () => ({
    authorize: (fn: (auth: { csrf: string }) => unknown) => fn({ csrf: "x" }),
  }),
}));

const fetchMock = vi.fn<typeof fetch>();

function setupModal(onClose = vi.fn(), onOpenAiOrganize?: () => void) {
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
      <QuickAddModal
        open
        onClose={onClose}
        onOpenAiOrganize={onOpenAiOrganize}
      />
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

  it("recognizes broad English and Chinese natural-language repeat phrases", () => {
    const ctx = { folders: [], today: "2026-12-30" };
    const cases: Array<[string, string, unknown]> = [
      ["Drink water daily", "Drink water", { kind: "daily" }],
      ["Stretch everyday", "Stretch", { kind: "daily" }],
      ["Journal each day", "Journal", { kind: "daily" }],
      ["Water plants every other day", "Water plants", { kind: "daily", interval: 2 }],
      ["Change filter every 3 days", "Change filter", { kind: "daily", interval: 3 }],
      ["Standup weekdays", "Standup", { kind: "weekdays" }],
      ["Standup mon-fri", "Standup", { kind: "weekdays" }],
      ["Review metrics each week", "Review metrics", { kind: "weekly" }],
      ["Sync weekly", "Sync", { kind: "weekly" }],
      ["Retro biweekly", "Retro", { kind: "biweekly" }],
      ["Payroll every other week", "Payroll", { kind: "biweekly" }],
      ["Backup every 2 weeks", "Backup", { kind: "biweekly" }],
      ["Audit every 3 weeks", "Audit", { kind: "weekly", interval: 3 }],
      ["Pay rent monthly", "Pay rent", { kind: "monthly" }],
      ["Invoice end of month", "Invoice", { kind: "end_of_month" }],
      ["Close books eom", "Close books", { kind: "end_of_month" }],
      ["Tax prep quarterly", "Tax prep", { kind: "monthly", interval: 3 }],
      ["Renew domain yearly", "Renew domain", { kind: "monthly", interval: 12 }],
      ["Gym 3x/week", "Gym", { kind: "within_period", period: "week", target_count: 3 }],
      ["Run twice a week", "Run", { kind: "within_period", period: "week", target_count: 2 }],
      ["Deep clean within the month", "Deep clean", { kind: "within_period", period: "month", target_count: 1 }],
      ["吃维生素 每天", "吃维生素", { kind: "daily" }],
      ["健身 每周3次", "健身", { kind: "within_period", period: "week", target_count: 3 }],
      ["复盘 每两周", "复盘", { kind: "biweekly" }],
      ["报销 每月底", "报销", { kind: "end_of_month" }],
    ];

    for (const [raw, expectedTitle, expectedRepeat] of cases) {
      const res = parseQuickAdd(raw, ctx, "en");
      expect(res.title, raw).toBe(expectedTitle);
      expect(res.repeat, raw).toEqual(expectedRepeat);
    }
  });

  it("renders AI Organize entry button next to Repeat and invokes callback", async () => {
    const onOpenAiOrganize = vi.fn();
    setupModal(vi.fn(), onOpenAiOrganize);
    await screen.findByLabelText("Task title");

    const aiBtn = screen.getByRole("button", { name: "AI Organize" });
    expect(aiBtn).toBeVisible();
    fireEvent.click(aiBtn);
    expect(onOpenAiOrganize).toHaveBeenCalledTimes(1);
  });
});
