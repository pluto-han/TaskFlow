import { describe, expect, it } from "vitest";
import { parseQuickAdd } from "../../src/workspace/shortSyntax";

const FOLDERS = [
  { id: "f-front", name: "Frontend & DAG", path: "TaskFlow v1.0/Frontend & DAG" },
  { id: "f-back", name: "Backend & Sync", path: "TaskFlow v1.0/Backend & Sync" },
];

describe("parseQuickAdd (pluggable English NLP)", () => {
  it("parses date + time range, !high priority, and @Frontend prefix into structured fields", () => {
    const res = parseQuickAdd(
      "Profile ELK worker memory spikes tomorrow 3pm-4pm !high @Frontend",
      { folders: FOLDERS, today: "2026-12-29" },
      "en",
    );
    expect(res.title).toBe("Profile ELK worker memory spikes");
    expect(res.folderId).toBe("f-front");
    expect(res.priority).toBe("high");
    expect(res.scheduledDate).toBe("2026-12-30");
    expect(res.scheduledStartMin).toBe(15 * 60);
    expect(res.scheduledDurationMin).toBe(60);
    expect(res.tokens.map((t) => t.kind)).toEqual(["time", "priority", "folder"]);
  });

  it("parses 24h time range, !med priority, and within week recurrence", () => {
    const res = parseQuickAdd(
      "Review sprint metrics 10:30-12:00 !med within week",
      { folders: FOLDERS, today: "2026-12-29" },
      "en",
    );
    expect(res.title).toBe("Review sprint metrics");
    expect(res.scheduledDate).toBe("2026-12-29");
    expect(res.scheduledStartMin).toBe(630);
    expect(res.scheduledDurationMin).toBe(90);
    expect(res.priority).toBe("medium");
    expect(res.repeat).toEqual({
      kind: "within_period",
      period: "week",
      target_count: 1,
    });
  });

  it("leaves dismissed tokens verbatim in the title", () => {
    const first = parseQuickAdd(
      "Ship !high tomorrow",
      { folders: FOLDERS, today: "2026-12-29" },
    );
    const dismissed = new Set([first.tokens[0].id]);
    const second = parseQuickAdd(
      "Ship !high tomorrow",
      { folders: FOLDERS, today: "2026-12-29", dismissed },
    );
    expect(second.title).toBe("Ship !high");
    expect(second.priority).toBe("");
    expect(second.due).toBe("2026-12-30");
  });
});
