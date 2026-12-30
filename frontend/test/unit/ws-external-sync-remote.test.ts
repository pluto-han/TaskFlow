import { describe, expect, it, vi } from "vitest";
import { ExternalSyncConflictError } from "../../src/workspace/storage/externalSync";
import {
  ExternalSyncRemoteError,
  createS3SyncTarget,
  createWebDavSyncTarget,
  signS3Request,
} from "../../src/workspace/storage/externalSyncRemote";

describe("externalSyncRemote", () => {
  it("signs S3 requests with AWS4-HMAC-SHA256 headers", async () => {
    const headers = await signS3Request({
      method: "PUT",
      url: new URL("https://r2.example.com/backups/taskflow/workspace.json"),
      region: "auto",
      accessKeyId: "AKIA_TEST",
      secretAccessKey: "SECRET_TEST",
      body: '{"ok":true}',
      extraHeaders: { "Content-Type": "application/json" },
      now: new Date("2026-12-30T12:00:00.000Z"),
    });
    expect(headers["x-amz-date"]).toBe("20261230T120000Z");
    expect(headers.Authorization).toContain(
      "AWS4-HMAC-SHA256 Credential=AKIA_TEST/20261230/auto/s3/aws4_request",
    );
    expect(headers.Authorization).toContain("SignedHeaders=");
    expect(headers.Authorization).toContain("Signature=");
  });

  it("handles S3 HEAD/PUT/If-Match, maps 412 to conflict, and diagnoses CORS & auth errors", async () => {
    const fetchMock = vi.fn();
    const target = createS3SyncTarget(
      {
        endpoint: "https://r2.example.com",
        bucket: "my-backups",
        objectKey: "taskflow/workspace.json",
        region: "auto",
        accessKeyId: "AKIA_TEST",
        secretAccessKey: "SECRET_TEST",
      },
      fetchMock as unknown as typeof fetch,
    );

    // 404 on HEAD means reachable bucket, no remote file yet
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 404 }));
    await expect(target.testConnection()).resolves.toBeUndefined();

    // PUT with If-Match returning 200 + ETag
    fetchMock.mockResolvedValueOnce(
      new Response(null, { status: 200, headers: { ETag: '"etag-2"' } }),
    );
    const res = await target.writeSnapshot('{"a":1}', '"etag-1"');
    expect(res.etag).toBe('"etag-2"');
    expect(fetchMock.mock.calls[1][1].headers["If-Match"]).toBe('"etag-1"');

    // PUT returning 412 maps to ExternalSyncConflictError
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 412 }));
    await expect(
      target.writeSnapshot('{"a":2}', '"etag-1"'),
    ).rejects.toBeInstanceOf(ExternalSyncConflictError);

    // Network TypeError maps to CORS diagnostic
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(target.testConnection()).rejects.toMatchObject({
      kind: "cors",
    });

    // 403 maps to auth diagnostic
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 403 }));
    await expect(target.testConnection()).rejects.toBeInstanceOf(
      ExternalSyncRemoteError,
    );
  });

  it("supports WebDAV Basic Auth, If-Match 412 conflict, and sibling conflict copy", async () => {
    const fetchMock = vi.fn();
    const target = createWebDavSyncTarget(
      {
        endpoint: "https://dav.example.com/remote.php/dav/files/alice",
        filePath: "TaskFlow/taskflow-backup.json",
        username: "alice",
        password: "secret",
      },
      fetchMock as unknown as typeof fetch,
    );

    fetchMock.mockResolvedValueOnce(
      new Response(null, { status: 200, headers: { ETag: '"dav-1"' } }),
    );
    const meta = await target.readMeta();
    expect(meta?.etag).toBe('"dav-1"');
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe(
      `Basic ${btoa("alice:secret")}`,
    );

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 201 }));
    await target.writeConflictCopy(
      '{"copy":true}',
      "taskflow-backup-conflict.json",
    );
    expect(fetchMock.mock.calls[1][0]).toBe(
      "https://dav.example.com/remote.php/dav/files/alice/TaskFlow/taskflow-backup-conflict.json",
    );

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 412 }));
    await expect(
      target.writeSnapshot('{"x":1}', '"dav-old"'),
    ).rejects.toBeInstanceOf(ExternalSyncConflictError);
  });
});
