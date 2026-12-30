import { afterEach, describe, expect, it, vi } from "vitest";
import {
  api,
  ApiError,
  clearRemoteServerConfig,
  errorMessage,
  setRemoteServerConfig,
} from "../../../src/api/client";

afterEach(() => {
  clearRemoteServerConfig();
  vi.unstubAllGlobals();
});
describe("API transport", () => {
  it("uses only same-origin cookies without exposing login credentials or using browser storage", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ id: "u" })));
    vi.stubGlobal("fetch", fetcher);
    await api.session();
    const [url, options] = fetcher.mock.calls[0];
    expect(url).toBe("/api/auth/browser/session");
    expect(options.headers.has("Authorization")).toBe(false);
    expect(options.credentials).toBe("same-origin");
    expect(options.redirect).toBe("error");
    expect(options.cache).toBe("no-store");
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });
  it("does not send credentials on login and accepts a bodyless logout", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response("{}"))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetcher);
    await api.login({ email: "a@example.com", password: "long password" });
    expect(fetcher.mock.calls[0][1].headers.has("Authorization")).toBe(false);
    expect(fetcher.mock.calls[0][1].headers.has("X-CSRF-Token")).toBe(false);
    await expect(api.logout({ csrfToken: "secret" })).resolves.toBeUndefined();
    expect(fetcher.mock.calls[1][1].headers.get("X-CSRF-Token")).toBe("secret");
    expect(fetcher.mock.calls[1][1].headers.has("Authorization")).toBe(false);
  });
  it("preserves stable error codes without displaying server details", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: { code: "UNAUTHORIZED", message: "secret SQL" },
          }),
          { status: 401, headers: { "X-Request-ID": "request-1" } },
        ),
      ),
    );
    await expect(api.session()).rejects.toMatchObject({
      status: 401,
      code: "UNAUTHORIZED",
      requestId: "request-1",
    });
    expect(errorMessage(new ApiError("INTERNAL_ERROR"))).not.toContain("SQL");
  });
  it("handles proxy HTML, network errors, invalid JSON, and cancellation", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response("<secret>", { status: 502 }))
      .mockRejectedValueOnce(new TypeError("secret-host"))
      .mockResolvedValueOnce(new Response("not JSON"));
    vi.stubGlobal("fetch", fetcher);
    await expect(api.session()).rejects.toMatchObject({
      code: "HTTP_ERROR",
      status: 502,
    });
    await expect(api.session()).rejects.toMatchObject({
      code: "NETWORK_ERROR",
    });
    await expect(api.session()).rejects.toMatchObject({
      code: "INVALID_RESPONSE",
    });
    const controller = new AbortController();
    controller.abort();
    fetcher.mockRejectedValueOnce(new DOMException("aborted", "AbortError"));
    await expect(api.session(controller.signal)).rejects.toMatchObject({
      name: "AbortError",
    });
  });
});

it("accepts bodyless 202 responses without exposing a capability in the URL", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValue(new Response(null, { status: 202 }));
  vi.stubGlobal("fetch", fetcher);
  const { accountApi } = await import("../../../src/api/account");
  await expect(
    accountApi.requestReset("a@example.com"),
  ).resolves.toBeUndefined();
  expect(fetcher.mock.calls[0][0]).toBe("/api/auth/password/reset/request");
  expect(fetcher.mock.calls[0][1].headers.has("X-CSRF-Token")).toBe(false);
});

it("sends cross-origin requests with Authorization Bearer and omits cookies when remote server is configured", async () => {
  setRemoteServerConfig({
    origin: "https://tasks.example.com/",
    bearerToken: "tok_abc123",
  });
  const fetcher = vi
    .fn()
    .mockResolvedValue(new Response(JSON.stringify({ ok: true })));
  vi.stubGlobal("fetch", fetcher);

  const { dagApi } = await import("../../../src/api/dag");
  await dagApi.snapshot();

  const [url, options] = fetcher.mock.calls[0];
  expect(url).toBe("https://tasks.example.com/v1/snapshot");
  expect(options.credentials).toBe("omit");
  expect(options.headers.get("Authorization")).toBe("Bearer tok_abc123");
  expect(options.headers.has("X-CSRF-Token")).toBe(false);
});
