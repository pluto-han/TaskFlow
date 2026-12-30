import type {
  ErrorResponse,
  LoginRequest,
  BrowserSession,
  BrowserAuth,
  RegisterRequest,
  User,
} from "./types";

export class ApiError extends Error {
  constructor(
    public code: string,
    public status = 0,
    public requestId?: string,
    public cyclePath?: string[],
  ) {
    super(code);
    this.name = "ApiError";
  }
}

export const REMOTE_SERVER_CONFIG_KEY = "taskflow:remote-server";

export interface RemoteServerConfig {
  origin: string;
  bearerToken: string;
}

export function normalizeServerOrigin(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ApiError("INVALID_REQUEST", 400);
  }
  if (
    (parsed.protocol !== "https:" && parsed.protocol !== "http:") ||
    parsed.pathname !== "/" ||
    parsed.search ||
    parsed.hash
  ) {
    throw new ApiError("INVALID_REQUEST", 400);
  }
  return parsed.origin;
}

export function getRemoteServerConfig(): RemoteServerConfig | null {
  try {
    const raw = window.localStorage.getItem(REMOTE_SERVER_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RemoteServerConfig>;
    if (typeof parsed.origin !== "string" || !parsed.origin) return null;
    return {
      origin: parsed.origin,
      bearerToken:
        typeof parsed.bearerToken === "string" ? parsed.bearerToken : "",
    };
  } catch {
    return null;
  }
}

export function setRemoteServerConfig(config: RemoteServerConfig): void {
  const origin = normalizeServerOrigin(config.origin);
  try {
    window.localStorage.setItem(
      REMOTE_SERVER_CONFIG_KEY,
      JSON.stringify({ origin, bearerToken: config.bearerToken }),
    );
  } catch {
    /* Ignore storage failures. */
  }
}

export function clearRemoteServerConfig(): void {
  try {
    window.localStorage.removeItem(REMOTE_SERVER_CONFIG_KEY);
  } catch {
    /* Ignore storage failures. */
  }
}

// Same-origin requests use `/api` + HttpOnly cookies + CSRF token.
// Cross-origin static web clients use an explicitly configured origin + Bearer token.
export async function request<T>(
  path: string,
  method: string,
  body?: unknown,
  credentials?: BrowserAuth,
  signal?: AbortSignal,
  onResponse?: (response: Response) => void,
): Promise<T> {
  const remote = getRemoteServerConfig();
  const headers = new Headers({ Accept: "application/json" });
  if (body !== undefined) headers.set("Content-Type", "application/json");
  if (remote) {
    if (remote.bearerToken) {
      headers.set("Authorization", `Bearer ${remote.bearerToken}`);
    }
  } else if (credentials && !["GET", "HEAD", "OPTIONS"].includes(method)) {
    headers.set("X-CSRF-Token", credentials.csrfToken);
  }
  const url = remote ? `${remote.origin}${path}` : `/api${path}`;
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: remote ? "omit" : "same-origin",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.any([
        AbortSignal.timeout(10_000),
        ...(signal ? [signal] : []),
      ]),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError(
      error instanceof DOMException && error.name === "TimeoutError"
        ? "TIMEOUT"
        : "NETWORK_ERROR",
    );
  }
  if (!response.ok) {
    let code = "HTTP_ERROR";
    let cyclePath: string[] | undefined;
    try {
      const payload = (await response.json()) as Partial<ErrorResponse> & {
        error?: { cycle_path?: unknown };
      };
      const path = payload.error?.cycle_path;
      if (Array.isArray(path) && path.every((id) => typeof id === "string"))
        cyclePath = path;
      if (typeof payload.error?.code === "string") code = payload.error.code;
    } catch {
      /* Proxy failures may be non-JSON; never display their raw body. */
    }
    throw new ApiError(
      code,
      response.status,
      response.headers.get("X-Request-ID") || undefined,
      cyclePath,
    );
  }
  onResponse?.(response);
  if (response.status === 204 || response.status === 202) return undefined as T;
  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiError("INVALID_RESPONSE");
  }
}

export const api = {
  register: (input: RegisterRequest, signal?: AbortSignal) =>
    request<User>("/auth/register", "POST", input, undefined, signal),
  login: (input: LoginRequest, signal?: AbortSignal) =>
    request<BrowserSession>(
      "/auth/browser/login",
      "POST",
      input,
      undefined,
      signal,
    ),
  session: (signal?: AbortSignal) =>
    request<BrowserSession>(
      "/auth/browser/session",
      "GET",
      undefined,
      undefined,
      signal,
    ),
  logout: (credentials: BrowserAuth, signal?: AbortSignal) =>
    request<void>(
      "/auth/browser/logout",
      "POST",
      undefined,
      credentials,
      signal,
    ),
  remoteRegister: async (
    origin: string,
    input: RegisterRequest,
    signal?: AbortSignal,
  ) => {
    const cleanOrigin = normalizeServerOrigin(origin);
    const res = await fetch(`${cleanOrigin}/auth/register`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(input),
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      signal,
    });
    if (!res.ok) {
      let code = "HTTP_ERROR";
      try {
        const payload = (await res.json()) as Partial<ErrorResponse>;
        if (typeof payload.error?.code === "string") code = payload.error.code;
      } catch {
        /* Ignore non-JSON bodies. */
      }
      throw new ApiError(code, res.status);
    }
    return (await res.json()) as User;
  },
  tokenLogin: async (
    origin: string,
    input: LoginRequest,
    signal?: AbortSignal,
  ) => {
    const cleanOrigin = normalizeServerOrigin(origin);
    const res = await fetch(`${cleanOrigin}/auth/login`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(input),
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      signal,
    });
    if (!res.ok) {
      let code = "HTTP_ERROR";
      try {
        const payload = (await res.json()) as Partial<ErrorResponse>;
        if (typeof payload.error?.code === "string") code = payload.error.code;
      } catch {
        /* Ignore non-JSON bodies. */
      }
      throw new ApiError(code, res.status);
    }
    const payload = (await res.json()) as {
      access_token?: string;
      token?: string;
      expires_at?: string;
      user?: User;
    };
    const token =
      typeof payload.access_token === "string" && payload.access_token
        ? payload.access_token
        : typeof payload.token === "string" && payload.token
          ? payload.token
          : "";
    if (!token) {
      throw new ApiError("INVALID_RESPONSE", res.status);
    }
    return {
      token,
      expires_at: payload.expires_at ?? "",
      user: payload.user,
    };
  },
};

export function errorMessage(error: unknown): string {
  if (!(error instanceof ApiError))
    return "We could not complete that just now. Please try again.";
  const messages: Record<string, string> = {
    CYCLE_DETECTED: "This dependency would create a cycle.",
    UNDO_CONFLICT:
      "This change can no longer be undone because the workspace has changed.",
    IDEMPOTENCY_CONFLICT:
      "This request ID has already been used for another change.",
    RESYNC_REQUIRED: "Refresh the workspace to get the latest changes.",
    READ_ONLY_TOKEN:
      "This token only allows reading. Use a token with write access.",
    TOOL_NOT_FOUND: "This tool is unavailable.",
    CONFLICT:
      "The workspace has changed. Check the latest version and try again.",
    INVALID_REQUEST: "Check the request details and try again.",
    CSRF_INVALID:
      "Your session has changed. Refresh your account settings before trying again.",
    AMBIGUOUS_CREDENTIALS:
      "Conflicting sign-in information was sent. Clear this site's cookies and sign in again.",
    RATE_LIMITED: "Too many requests. Please try again in a minute.",
    HTTPS_REQUIRED: "Please use the secure HTTPS address.",
    ORIGIN_NOT_ALLOWED:
      "This address is not allowed. Please use the official site.",
    FORBIDDEN:
      "You do not have permission to do this. Refresh the project to check your access.",
    INVITATION_INVALID:
      "This invitation has expired, has already been used, or belongs to another account. Please contact the project owner.",
    INVALID_INVITEE:
      "Check the account ID. Invite someone who has registered and is not already a member; ownership can only be transferred to a current member.",
    OWNER_REQUIRED:
      "Transfer ownership to a current member before leaving the project.",
    UNAUTHORIZED:
      "The email or password is incorrect, or your session has expired.",
    EMAIL_ALREADY_EXISTS: "An account already uses this email. Please sign in.",
    INVALID_USER: "Check that your email and password meet the requirements.",
    LOGIN_RATE_LIMITED: "Too many attempts. Please try again in a minute.",
    AUTH_BUSY: "Sign-in is busy right now. Please try again shortly.",
    REGISTRATION_BUSY:
      "Account creation is busy right now. Please try again shortly.",
    NETWORK_ERROR:
      "We could not reach the server. Check your connection and try again.",
    PROJECT_NOT_EMPTY:
      "This project still has tasks. Move or delete them before deleting the project.",
    INVALID_RECURRENCE:
      "Check the title, interval (1–365 days), and date. Schedule changes must start on a future date.",
    RECURRENCE_NOT_FOUND:
      "This schedule is no longer available. Please refresh the list.",
    RECURRENCE_CONFLICT:
      "This schedule has changed. Refresh it before editing again.",
    EMAIL_DISABLED:
      "Email delivery is not available on this instance. You can still sign in with your password.",
    EMAIL_RATE_LIMITED:
      "Please wait before requesting another verification email.",
    EMAIL_TOKEN_INVALID:
      "This verification link has expired or has already been used. Request a new email from Account settings.",
    RESET_TOKEN_INVALID:
      "This reset link has expired or is no longer valid. Request a new link to continue.",
    INVALID_RESET_EMAIL: "Enter a valid email address.",
    INVALID_RESET_PASSWORD: "Use 8–128 characters for your new password.",
    CURRENT_PASSWORD_INCORRECT:
      "Your current password is incorrect. Please check it and try again.",
    INVALID_PASSWORD_CHANGE:
      "Check your current password and use 8–128 characters for the new one.",
    CREDENTIALS_CHANGED:
      "Your password has changed. Please sign in again before continuing.",
    SESSION_NOT_FOUND:
      "This session has already ended. Refresh the list to continue.",
    DISCORD_DISABLED: "Discord is not set up yet. Please try again later.",
    INVALID_DISCORD_BINDING:
      "This connection request is not valid. Refresh the status and try again.",
    DISCORD_CODE_RATE_LIMITED:
      "Too many connection codes requested. Please try again in a minute.",
    DISCORD_BINDING_CONFLICT:
      "The connection has changed. Close this dialog and refresh before deciding whether to disconnect.",
    TASK_NOT_FOUND:
      "This task is no longer available. Please refresh the list.",
    PROJECT_NOT_FOUND:
      "This project is no longer available, or you no longer have access. Please refresh your projects.",
    PLAN_DAY_CHANGED:
      "A new day has begun in Amsterdam. Your draft is safe; refresh the planning date before saving.",
    INVALID_QUERY:
      "These filters or this page are no longer valid. Please refresh the list.",
    TASK_CONFLICT:
      "This task has changed. Load the latest version before making further edits.",
    INVALID_TASK: "Please check the task title, priority, and due date.",
    INVALID_PROJECT:
      "Use 1–100 characters for the project name and up to 2,000 for the description.",
    TIMEOUT: "The request took too long. Please try again shortly.",
  };
  return (
    messages[error.code] ||
    "The service is taking a moment. Please try again shortly."
  );
}
