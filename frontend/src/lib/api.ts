import { apiUrl } from "@/lib/config";

export type MessageRole = "user" | "assistant";

export type Message = {
  id: string;
  role: MessageRole;
  content: string;
  model_name: string | null;
  created_at: string;
};

export type ConversationSummary = {
  id: string;
  title: string | null;
  created_at: string;
  updated_at: string;
};

export type ConversationDetail = ConversationSummary & {
  messages: Message[];
};

export type MemoryType = "fact" | "preference" | "event" | "goal";

export type MemoryUsed = {
  id: string;
  type: MemoryType;
  content: string;
  applies_to_every_reply: boolean;
};

export type MemoryStatus = "active" | "archived";

export type MemoryFilter = MemoryStatus | "all";

export type Memory = {
  id: string;
  type: MemoryType;
  content: string;
  confidence: number;
  status: MemoryStatus;
  edited: boolean;
  applies_to_every_reply: boolean;
  created_at: string;
  updated_at: string;
  source_message_id: string;
  conversation_id: string;
  conversation_title: string | null;
};

export type MemoryChanges = {
  content?: string;
  type?: MemoryType;
  status?: MemoryStatus;
  applies_to_every_reply?: boolean;
};

export const MEMORY_TYPES: readonly MemoryType[] = ["fact", "preference", "event", "goal"];

export const MAX_MEMORY_LENGTH = 500;

export const EXPORT_FILE_NAME = "erecall-memories.json";

/** The local profile. Both fields are null while no name is set. */
export type Profile = {
  display_name: string | null;
  initials: string | null;
};

export const MAX_NAME_LENGTH = 60;

export type MessageExchange = {
  user_message: Message;
  assistant_message: Message;
  memories_used: MemoryUsed[];
};

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

function detailText(body: unknown): string | null {
  if (typeof body !== "object" || body === null || !("detail" in body)) {
    return null;
  }
  const detail = body.detail;
  if (typeof detail === "string") {
    return detail;
  }
  if (Array.isArray(detail) && detail.length > 0) {
    const first: unknown = detail[0];
    if (typeof first === "object" && first !== null && "msg" in first) {
      return String(first.msg);
    }
  }
  return null;
}

async function send(path: string, init?: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}${path}`, {
      ...init,
      cache: "no-store",
      headers: init?.body ? { "Content-Type": "application/json" } : undefined,
    });
  } catch {
    throw new ApiError(0, "The backend could not be reached.");
  }
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const message = detailText(body) ?? `The request failed with status ${response.status}.`;
    throw new ApiError(response.status, message);
  }
  return response;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await send(path, init);
  const body: unknown = await response.json().catch(() => null);
  return body as T;
}

export async function checkHealth(signal?: AbortSignal): Promise<boolean> {
  try {
    const response = await fetch(`${apiUrl}/health`, { signal, cache: "no-store" });
    if (!response.ok) {
      return false;
    }
    const body: unknown = await response.json();
    return typeof body === "object" && body !== null && "status" in body && body.status === "ok";
  } catch {
    return false;
  }
}

export function getProfile(): Promise<Profile> {
  return request<Profile>("/profile");
}

export function updateProfile(displayName: string): Promise<Profile> {
  return request<Profile>("/profile", {
    method: "PATCH",
    body: JSON.stringify({ display_name: displayName }),
  });
}

export function listConversations(): Promise<ConversationSummary[]> {
  return request<ConversationSummary[]>("/conversations");
}

export function createConversation(title?: string): Promise<ConversationSummary> {
  return request<ConversationSummary>("/conversations", {
    method: "POST",
    body: JSON.stringify(title ? { title } : {}),
  });
}

export function getConversation(id: string): Promise<ConversationDetail> {
  return request<ConversationDetail>(`/conversations/${encodeURIComponent(id)}`);
}

export function sendMessage(conversationId: string, content: string): Promise<MessageExchange> {
  return request<MessageExchange>(`/conversations/${encodeURIComponent(conversationId)}/messages`, {
    method: "POST",
    body: JSON.stringify({ content }),
  });
}

// Asks again for a reply to the conversation's last message, a user message
// whose reply failed. The message is not stored a second time.
export function requestReply(conversationId: string): Promise<MessageExchange> {
  return request<MessageExchange>(`/conversations/${encodeURIComponent(conversationId)}/reply`, {
    method: "POST",
  });
}

export async function deleteConversation(id: string): Promise<void> {
  await send(`/conversations/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function listMemories(status: MemoryFilter): Promise<Memory[]> {
  return request<Memory[]>(`/memories?status=${encodeURIComponent(status)}`);
}

export function updateMemory(id: string, changes: MemoryChanges): Promise<Memory> {
  return request<Memory>(`/memories/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(changes),
  });
}

export async function deleteMemory(id: string): Promise<void> {
  await send(`/memories/${encodeURIComponent(id)}`, { method: "DELETE" });
}

// Returns the export file and the file name the backend gave it.
export async function exportMemories(): Promise<{ blob: Blob; fileName: string }> {
  const response = await send("/memories/export");
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const named = /filename="([^"]+)"/.exec(disposition);
  return { blob: await response.blob(), fileName: named ? named[1] : EXPORT_FILE_NAME };
}
