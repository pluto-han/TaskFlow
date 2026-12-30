import { afterEach, describe, expect, it, vi } from "vitest";
import { generateUUID } from "../../src/lib/uuid";

const UUID_V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe("generateUUID", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uses crypto.randomUUID when available", () => {
    const id = generateUUID();
    expect(id).toMatch(UUID_V4_RE);
  });

  it("falls back to crypto.getRandomValues when randomUUID is missing (non-HTTPS IP)", () => {
    vi.stubGlobal("crypto", {
      getRandomValues: (arr: Uint8Array) => {
        for (let i = 0; i < arr.length; i += 1) arr[i] = (i * 17 + 3) & 0xff;
        return arr;
      },
    });
    const id = generateUUID();
    expect(id).toMatch(UUID_V4_RE);
  });

  it("falls back to Math.random when crypto is completely absent", () => {
    vi.stubGlobal("crypto", undefined);
    const id = generateUUID();
    expect(id).toMatch(UUID_V4_RE);
  });
});
