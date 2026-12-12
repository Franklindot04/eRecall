import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, listConversations, streamMessage } from "@/lib/api";
import {
  AUTH_STORAGE_KEY,
  getAuthState,
  resetAuthForTests,
  setNavigateForTests,
  signInWithPassword,
} from "@/lib/auth";
import { type MemoryStorage, stubWindow } from "@/lib/auth-test-helpers";
import { apiUrl } from "@/lib/config";

type Call = [string, RequestInit];

function sentHeaders(fetchMock: ReturnType<typeof vi.fn>): Record<string, string> {
  const [, init] = fetchMock.mock.calls[0] as unknown as Call;
  return (init.headers ?? {}) as Record<string, string>;
}

let storage: MemoryStorage;
let navigate: ReturnType<typeof vi.fn<(path: string) => void>>;

function useAddress(pathname: string, search = "") {
  storage = stubWindow(pathname, search);
  resetAuthForTests();
  navigate = vi.fn<(path: string) => void>();
  setNavigateForTests(navigate);
}

beforeEach(() => {
  useAddress("/");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the token on requests", () => {
  it("sends the account's token", async () => {
    await signInWithPassword("sam@example.com", "long enough");
    const fetchMock = vi.fn(async () => Response.json([]));
    vi.stubGlobal("fetch", fetchMock);

    await listConversations();

    const [url] = fetchMock.mock.calls[0] as unknown as Call;
    expect(url).toBe(`${apiUrl}/conversations`);
    expect(sentHeaders(fetchMock).Authorization).toBe(
      "Bearer fake:fake-sam-example-com:sam@example.com",
    );
  });

  it("sends the guest token on a streamed reply", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ token: "guest-token", expires_at: "2999-01-01T00:00:00Z" })),
    );
    const { continueAsGuest } = await import("@/lib/auth");
    await continueAsGuest();
    const body = 'event: done\ndata: {"assistant_message":{"id":"2"}}\n\n';
    const fetchMock = vi.fn(async () => new Response(body));
    vi.stubGlobal("fetch", fetchMock);

    await streamMessage("c1", "Hello", () => {});

    const headers = sentHeaders(fetchMock);
    expect(headers.Authorization).toBe("Guest guest-token");
    expect(headers.Accept).toBe("text/event-stream");
    expect(headers["Content-Type"]).toBe("application/json");
  });

  it("sends no Authorization header while nobody is signed in", async () => {
    const fetchMock = vi.fn(async () => Response.json([]));
    vi.stubGlobal("fetch", fetchMock);

    await listConversations();

    expect(sentHeaders(fetchMock).Authorization).toBeUndefined();
  });
});

describe("a 401 from the backend", () => {
  it("signs out and opens the sign-in page, remembering the page", async () => {
    useAddress("/memories", "?tab=archived");
    await signInWithPassword("sam@example.com", "long enough");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ detail: "The token has expired." }, { status: 401 })),
    );

    const failure = await listConversations().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ApiError);
    expect((failure as ApiError).status).toBe(401);
    expect((failure as ApiError).message).toBe("The token has expired.");
    expect(getAuthState()).toEqual({ status: "signed-out" });
    expect(storage.getItem(AUTH_STORAGE_KEY)).toBeNull();
    expect(navigate).toHaveBeenCalledWith("/sign-in?next=%2Fmemories%3Ftab%3Darchived");
  });

  it("does the same for a streamed reply", async () => {
    await signInWithPassword("sam@example.com", "long enough");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ detail: "Sign in to continue." }, { status: 401 })),
    );

    await expect(streamMessage("c1", "Hello", () => {})).rejects.toBeInstanceOf(ApiError);

    expect(navigate).toHaveBeenCalledWith("/sign-in");
  });

  it("stays put on the sign-in page", async () => {
    useAddress("/sign-in");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({}, { status: 401 })));

    await expect(listConversations()).rejects.toBeInstanceOf(ApiError);

    expect(navigate).not.toHaveBeenCalled();
  });

  it("leaves other errors alone", async () => {
    await signInWithPassword("sam@example.com", "long enough");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ detail: "Guests can send 20 messages a day." }, { status: 429 })),
    );

    await expect(listConversations()).rejects.toThrow("Guests can send 20 messages a day.");

    expect(getAuthState().status).toBe("user");
    expect(navigate).not.toHaveBeenCalled();
  });
});
