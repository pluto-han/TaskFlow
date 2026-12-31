import { request } from "./client";
import type { BrowserAuth } from "./types";
import type {
  FolderInvitation,
  FolderMember,
  ShareRole,
} from "../workspace/dag";

export type { FolderInvitation, FolderMember, ShareRole };

export interface FolderSharingInfo {
  folder_id: string;
  role: ShareRole;
  members: FolderMember[];
  invitation?: FolderInvitation;
}

export interface CreateInvitationInput {
  role: "editor" | "viewer";
  expires_in_days?: number;
  max_uses?: number;
}

export interface CreateInvitationResult {
  invitation: FolderInvitation;
  invite_url: string;
}

export type InvitationStatus = "valid" | "expired" | "revoked" | "exhausted";

export interface InvitationPreview {
  status: InvitationStatus;
  folder_name: string;
  owner_handle: string;
  owner_name: string;
  role: "editor" | "viewer";
  member_count: number;
  task_count: number;
}

export interface AcceptInvitationResult {
  folder_id: string;
}

export interface AccountHandleResponse {
  handle: string;
}

export const sharingApi = {
  getSharing: (folderId: string, signal?: AbortSignal) =>
    request<FolderSharingInfo>(
      `/v1/folders/${encodeURIComponent(folderId)}/sharing`,
      "GET",
      undefined,
      undefined,
      signal,
    ),

  createInvitation: (
    auth: BrowserAuth,
    folderId: string,
    input: CreateInvitationInput,
  ) =>
    request<CreateInvitationResult>(
      `/v1/folders/${encodeURIComponent(folderId)}/invitations`,
      "POST",
      {
        role: input.role,
        expires_in_days: input.expires_in_days ?? 7,
        ...(input.max_uses !== undefined ? { max_uses: input.max_uses } : {}),
      },
      auth,
    ),

  revokeInvitation: (auth: BrowserAuth, folderId: string) =>
    request<void>(
      `/v1/folders/${encodeURIComponent(folderId)}/invitations`,
      "DELETE",
      undefined,
      auth,
    ),

  updateMemberRole: (
    auth: BrowserAuth,
    folderId: string,
    userId: string,
    role: "editor" | "viewer",
  ) =>
    request<void>(
      `/v1/folders/${encodeURIComponent(folderId)}/members/${encodeURIComponent(userId)}`,
      "PATCH",
      { role },
      auth,
    ),

  removeMember: (auth: BrowserAuth, folderId: string, userId: string) =>
    request<void>(
      `/v1/folders/${encodeURIComponent(folderId)}/members/${encodeURIComponent(userId)}`,
      "DELETE",
      undefined,
      auth,
    ),

  leaveFolder: (auth: BrowserAuth, folderId: string) =>
    request<void>(
      `/v1/folders/${encodeURIComponent(folderId)}/leave`,
      "POST",
      undefined,
      auth,
    ),

  previewInvitation: (token: string, signal?: AbortSignal) =>
    request<InvitationPreview>(
      `/v1/invitations/${encodeURIComponent(token)}`,
      "GET",
      undefined,
      undefined,
      signal,
    ),

  acceptInvitation: (auth: BrowserAuth, token: string) =>
    request<AcceptInvitationResult>(
      `/v1/invitations/${encodeURIComponent(token)}/accept`,
      "POST",
      undefined,
      auth,
    ),

  getHandle: (signal?: AbortSignal) =>
    request<AccountHandleResponse>(
      "/v1/account/handle",
      "GET",
      undefined,
      undefined,
      signal,
    ),

  updateHandle: (auth: BrowserAuth, handle: string) =>
    request<AccountHandleResponse>(
      "/v1/account/handle",
      "PATCH",
      { handle },
      auth,
    ),
};
