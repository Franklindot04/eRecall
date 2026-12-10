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
};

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

async function request<T>(path: string, init?: RequestInit): Promise<T> {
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

  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = detailText(body) ?? `The request failed with status ${response.status}.`;
    throw new ApiError(response.status, message);
  }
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
  return request<MessageExchange>(
    `/conversations/${encodeURIComponent(conversationId)}/messages`,
    { method: "POST", body: JSON.stringify({ content }) },
  );
}
