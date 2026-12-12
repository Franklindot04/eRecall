import { authorizationHeader, handleUnauthorized } from "@/lib/auth";
import { apiUrl } from "@/lib/config";

export type MessageRole = "user" | "assistant";

export type Message = {
  id: string;
  role: MessageRole;
  content: string;
  model_name: string | null;
  /** True for a streamed reply that was stopped before it was finished. */
  stopped: boolean;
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

/** The current user's profile. The name and initials are null while no name is set. */
export type Profile = {
  display_name: string | null;
  initials: string | null;
  /** The account's email; null for guests. */
  email: string | null;
  is_guest: boolean;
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

/** The request headers: the sign-in token, and any others given. */
async function headersWith(extra: Record<string, string>): Promise<Record<string, string>> {
  const authorization = await authorizationHeader();
  return authorization ? { ...extra, Authorization: authorization } : extra;
}

/**
 * Turns a failed response into an ApiError. A 401 also drops the session and
 * sends the user to the sign-in page.
 */
async function failure(response: Response): Promise<ApiError> {
  const body: unknown = await response.json().catch(() => null);
  const message = detailText(body) ?? `The request failed with status ${response.status}.`;
  if (response.status === 401) {
    await handleUnauthorized();
  }
  return new ApiError(response.status, message);
}

async function send(path: string, init?: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}${path}`, {
      ...init,
      cache: "no-store",
      headers: await headersWith(init?.body ? { "Content-Type": "application/json" } : {}),
    });
  } catch {
    throw new ApiError(0, "The backend could not be reached.");
  }
  if (!response.ok) {
    throw await failure(response);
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

/** One event of a streamed reply, in the order the backend sends them. */
export type StreamEvent =
  /** The stored user message. Always first. */
  | { type: "start"; user_message: Message }
  /** The memories sent with the reply. */
  | { type: "memories"; memories: MemoryUsed[] }
  /** The next piece of the reply's text. */
  | { type: "delta"; text: string }
  /** The stored reply. Last when the reply worked. */
  | { type: "done"; assistant_message: Message }
  /** Why the reply failed, and whether the user message was kept. Last when it failed. */
  | { type: "error"; message: string; user_message_kept: boolean };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

// Turns one block of server-sent lines into an event. Comments, unknown
// events and data that cannot be read give null.
function parseEvent(block: string): StreamEvent | null {
  let name = "message";
  const data: string[] = [];
  for (const line of block.split("\n")) {
    if (line.startsWith(":")) {
      continue;
    }
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) {
      value = value.slice(1);
    }
    if (field === "event") {
      name = value;
    } else if (field === "data") {
      data.push(value);
    }
  }
  if (data.length === 0) {
    return null;
  }
  let body: unknown;
  try {
    body = JSON.parse(data.join("\n"));
  } catch {
    return null;
  }
  if (!isRecord(body)) {
    return null;
  }
  switch (name) {
    case "start":
      return isRecord(body.user_message)
        ? { type: "start", user_message: body.user_message as Message }
        : null;
    case "memories":
      return Array.isArray(body.memories)
        ? { type: "memories", memories: body.memories as MemoryUsed[] }
        : null;
    case "delta":
      return typeof body.text === "string" ? { type: "delta", text: body.text } : null;
    case "done":
      return isRecord(body.assistant_message)
        ? { type: "done", assistant_message: body.assistant_message as Message }
        : null;
    case "error":
      return {
        type: "error",
        message: typeof body.message === "string" ? body.message : "The reply failed.",
        user_message_kept: body.user_message_kept === true,
      };
    default:
      return null;
  }
}

/**
 * Reads server-sent events from a response body and calls `onEvent` for each,
 * in order. An event split across chunks, even inside a character, is read
 * once it is whole. Rejects with the stream's error, such as an AbortError.
 */
export async function readEventStream(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: StreamEvent) => void,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      buffer = buffer.replaceAll("\r\n", "\n");
      let end = buffer.indexOf("\n\n");
      while (end !== -1) {
        const event = parseEvent(buffer.slice(0, end));
        buffer = buffer.slice(end + 2);
        if (event !== null) {
          onEvent(event);
        }
        end = buffer.indexOf("\n\n");
      }
      if (done) {
        return;
      }
    }
  } finally {
    reader.releaseLock();
  }
}

/** True for the error a request gives when its AbortController stopped it. */
export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

export const STREAM_CLOSED = "The connection closed before the reply was finished.";

// Posts to a streaming endpoint and passes on its events. A request that fails
// before the stream starts throws ApiError, like any other request. A stream
// that ends without "done" or "error" throws ApiError with STREAM_CLOSED.
async function streamEvents(
  path: string,
  init: RequestInit,
  onEvent: (event: StreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}${path}`, {
      ...init,
      method: "POST",
      cache: "no-store",
      signal,
      headers: await headersWith(
        init.body
          ? { "Content-Type": "application/json", Accept: "text/event-stream" }
          : { Accept: "text/event-stream" },
      ),
    });
  } catch (caught) {
    if (isAbortError(caught)) {
      throw caught;
    }
    throw new ApiError(0, "The backend could not be reached.");
  }
  if (!response.ok) {
    throw await failure(response);
  }
  if (response.body === null) {
    throw new ApiError(0, STREAM_CLOSED);
  }
  let finished = false;
  await readEventStream(response.body, (event) => {
    if (event.type === "done" || event.type === "error") {
      finished = true;
    }
    onEvent(event);
  });
  if (!finished) {
    throw new ApiError(0, STREAM_CLOSED);
  }
}

/** Sends a message and streams its reply. Abort `signal` to stop the reply. */
export function streamMessage(
  conversationId: string,
  content: string,
  onEvent: (event: StreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  return streamEvents(
    `/conversations/${encodeURIComponent(conversationId)}/messages/stream`,
    { body: JSON.stringify({ content }) },
    onEvent,
    signal,
  );
}

/** Streams a reply to the conversation's last message, a user message without one. */
export function streamReply(
  conversationId: string,
  onEvent: (event: StreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  return streamEvents(
    `/conversations/${encodeURIComponent(conversationId)}/reply/stream`,
    {},
    onEvent,
    signal,
  );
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
