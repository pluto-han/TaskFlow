import {
  ExternalSyncConflictError,
  type ExternalSyncMeta,
  type ExternalSyncTarget,
  type S3TargetConfig,
  type WebDavTargetConfig,
} from "./externalSync";

export type RemoteDiagnosticKind = "cors" | "auth" | "http";

export class ExternalSyncRemoteError extends Error {
  constructor(
    public readonly kind: RemoteDiagnosticKind,
    message: string,
    public readonly hint: string,
    public readonly status = 0,
  ) {
    super(message);
    this.name = "ExternalSyncRemoteError";
  }
}

const CORS_HINT =
  "Add your app origin to the endpoint CORS policy allowing GET, PUT, HEAD and headers Authorization, Content-Type, If-Match (or use Local Sync Folder for zero-CORS sync).";

function classifyNetworkError(err: unknown): ExternalSyncRemoteError {
  if (err instanceof ExternalSyncRemoteError) return err;
  return new ExternalSyncRemoteError(
    "cors",
    "CORS preflight or network request blocked by endpoint",
    CORS_HINT,
  );
}

function classifyHttpError(status: number): ExternalSyncRemoteError {
  if (status === 401 || status === 403) {
    return new ExternalSyncRemoteError(
      "auth",
      `Authentication failed (HTTP ${status})`,
      "Check your access key, secret, or credentials and ensure the target allows read and write access.",
      status,
    );
  }
  return new ExternalSyncRemoteError(
    "http",
    `Endpoint returned HTTP ${status}`,
    "Verify the endpoint URL, bucket, and object path, then try again.",
    status,
  );
}

function encodeRfc3986(segment: string): string {
  return encodeURIComponent(segment).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function encodePath(path: string): string {
  return path
    .split("/")
    .filter((s) => s.length > 0)
    .map(encodeRfc3986)
    .join("/");
}

function siblingPath(fullPath: string, filename: string): string {
  const clean = fullPath.replace(/^\/+/, "");
  const slash = clean.lastIndexOf("/");
  return slash >= 0 ? `${clean.slice(0, slash + 1)}${filename}` : filename;
}

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return toHex(digest);
}

async function hmacSha256(
  key: ArrayBuffer | Uint8Array<ArrayBuffer>,
  message: string,
): Promise<ArrayBuffer> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    key,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return crypto.subtle.sign(
    "HMAC",
    cryptoKey,
    new TextEncoder().encode(message),
  );
}

function formatAmzDates(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, "");
  return { amzDate: iso, dateStamp: iso.slice(0, 8) };
}

export async function signS3Request(params: {
  method: string;
  url: URL;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  body: string;
  extraHeaders?: Record<string, string>;
  now?: Date;
}): Promise<Record<string, string>> {
  const { amzDate, dateStamp } = formatAmzDates(params.now ?? new Date());
  const payloadHash = await sha256Hex(params.body);

  const headerMap: Record<string, string> = {
    host: params.url.host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
  };
  for (const [k, v] of Object.entries(params.extraHeaders ?? {})) {
    headerMap[k.toLowerCase()] = v.trim();
  }

  const sortedKeys = Object.keys(headerMap).sort();
  const canonicalHeaders = sortedKeys
    .map((k) => `${k}:${headerMap[k]}\n`)
    .join("");
  const signedHeaders = sortedKeys.join(";");
  const canonicalRequest = [
    params.method.toUpperCase(),
    params.url.pathname || "/",
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const scope = `${dateStamp}/${params.region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    await sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = await hmacSha256(
    new TextEncoder().encode(`AWS4${params.secretAccessKey}`),
    dateStamp,
  );
  const kRegion = await hmacSha256(kDate, params.region);
  const kService = await hmacSha256(kRegion, "s3");
  const kSigning = await hmacSha256(kService, "aws4_request");
  const signature = toHex(await hmacSha256(kSigning, stringToSign));

  const out: Record<string, string> = {
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
    Authorization: `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
  for (const [k, v] of Object.entries(params.extraHeaders ?? {})) {
    out[k] = v;
  }
  return out;
}

function parseRemoteMeta(res: Response): ExternalSyncMeta {
  const etag = res.headers.get("etag") ?? undefined;
  const lastModHeader = res.headers.get("last-modified");
  const parsedMod = lastModHeader ? Date.parse(lastModHeader) : NaN;
  return {
    etag,
    lastModified: Number.isFinite(parsedMod) ? parsedMod : undefined,
  };
}

export function createS3SyncTarget(
  config: S3TargetConfig,
  fetchFn: typeof fetch = fetch,
): ExternalSyncTarget {
  const baseEndpoint = config.endpoint.trim().replace(/\/+$/, "");
  const bucket = config.bucket.trim().replace(/^\/+|\/+$/g, "");
  const objectKey = config.objectKey.trim().replace(/^\/+/, "");
  const region = config.region.trim() || "auto";

  function buildUrl(key: string): URL {
    const encoded = encodePath(`${bucket}/${key}`);
    return new URL(`${baseEndpoint}/${encoded}`);
  }

  async function send(
    method: string,
    key: string,
    body = "",
    extraHeaders?: Record<string, string>,
  ): Promise<Response> {
    const url = buildUrl(key);
    const headers = await signS3Request({
      method,
      url,
      region,
      accessKeyId: config.accessKeyId.trim(),
      secretAccessKey: config.secretAccessKey,
      body,
      extraHeaders,
    });
    try {
      return await fetchFn(url.toString(), {
        method,
        headers,
        body: method === "PUT" ? body : undefined,
        cache: "no-store",
      });
    } catch (err) {
      throw classifyNetworkError(err);
    }
  }

  return {
    kind: "s3",
    displayName: `${bucket}/${objectKey}`,

    async testConnection() {
      const res = await send("HEAD", objectKey);
      if (res.status === 200 || res.status === 404) return;
      throw classifyHttpError(res.status);
    },

    async readMeta() {
      const res = await send("HEAD", objectKey);
      if (res.status === 404) return null;
      if (!res.ok) throw classifyHttpError(res.status);
      return parseRemoteMeta(res);
    },

    async readSnapshot() {
      const res = await send("GET", objectKey);
      if (!res.ok) throw classifyHttpError(res.status);
      return res.text();
    },

    async writeSnapshot(json: string, expectedEtag?: string) {
      const extra: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (expectedEtag) extra["If-Match"] = expectedEtag;
      const res = await send("PUT", objectKey, json, extra);
      if (res.status === 412) throw new ExternalSyncConflictError();
      if (!res.ok) throw classifyHttpError(res.status);
      return { etag: res.headers.get("etag") ?? undefined };
    },

    async writeConflictCopy(json: string, filename: string) {
      const copyKey = siblingPath(objectKey, filename);
      const res = await send("PUT", copyKey, json, {
        "Content-Type": "application/json",
      });
      if (!res.ok) throw classifyHttpError(res.status);
    },
  };
}

export function createWebDavSyncTarget(
  config: WebDavTargetConfig,
  fetchFn: typeof fetch = fetch,
): ExternalSyncTarget {
  const baseEndpoint = config.endpoint.trim().replace(/\/+$/, "");
  const filePath = config.filePath.trim().replace(/^\/+/, "");
  const authHeader =
    config.username || config.password
      ? `Basic ${btoa(`${config.username}:${config.password}`)}`
      : undefined;

  function buildUrl(path: string): string {
    return `${baseEndpoint}/${encodePath(path)}`;
  }

  async function send(
    method: string,
    path: string,
    body?: string,
    extraHeaders?: Record<string, string>,
  ): Promise<Response> {
    const headers: Record<string, string> = { ...extraHeaders };
    if (authHeader) headers.Authorization = authHeader;
    try {
      return await fetchFn(buildUrl(path), {
        method,
        headers,
        body: method === "PUT" ? body : undefined,
        cache: "no-store",
      });
    } catch (err) {
      throw classifyNetworkError(err);
    }
  }

  return {
    kind: "webdav",
    displayName: filePath || "WebDAV",

    async testConnection() {
      const res = await send("HEAD", filePath);
      if (res.status === 200 || res.status === 404) return;
      throw classifyHttpError(res.status);
    },

    async readMeta() {
      const res = await send("HEAD", filePath);
      if (res.status === 404) return null;
      if (!res.ok) throw classifyHttpError(res.status);
      return parseRemoteMeta(res);
    },

    async readSnapshot() {
      const res = await send("GET", filePath);
      if (!res.ok) throw classifyHttpError(res.status);
      return res.text();
    },

    async writeSnapshot(json: string, expectedEtag?: string) {
      const extra: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (expectedEtag) extra["If-Match"] = expectedEtag;
      const res = await send("PUT", filePath, json, extra);
      if (res.status === 412) throw new ExternalSyncConflictError();
      if (!res.ok) throw classifyHttpError(res.status);
      return { etag: res.headers.get("etag") ?? undefined };
    },

    async writeConflictCopy(json: string, filename: string) {
      const copyPath = siblingPath(filePath, filename);
      const res = await send("PUT", copyPath, json, {
        "Content-Type": "application/json",
      });
      if (!res.ok) throw classifyHttpError(res.status);
    },
  };
}
