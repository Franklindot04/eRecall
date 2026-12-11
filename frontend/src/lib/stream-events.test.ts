import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ApiError,
  type Message,
  STREAM_CLOSED,
  type StreamEvent,
  isAbortError,
  readEventStream,
  streamMessage,
} from "@/lib/api";

const encoder = new TextEncoder();

function message(id: string, role: Message["role"], content: string): Message {
  return { id, role, content, model_name: null, stopped: false, created_at: "earlier" };
}

function eventText(name: string, data: unknown): string {
  return `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
}

/** A body that sends the given chunks, then ends. */
function bodyOf(chunks: (string | Uint8Array)[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(typeof chunk === "string" ? encoder.encode(chunk) : chunk);
      }
      controller.close();
    },
  });
}

async function readAll(chunks: (string | Uint8Array)[]): Promise<StreamEvent[]> {
  const events: StreamEvent[] = [];
  await readEventStream(bodyOf(chunks), (event) => events.push(event));
  return events;
}

const userMessage = message("1", "user", "Hello");
const reply = message("2", "assistant", "Hi there, café");
const whole =
  eventText("start", { user_message: userMessage }) +
  eventText("memories", { memories: [] }) +
  eventText("delta", { text: "Hi " }) +
  eventText("delta", { text: "there, café" }) +
  eventText("done", { assistant_message: reply });

describe("readEventStream", () => {
  it("reads every event in order", async () => {
    expect(await readAll([whole])).toEqual([
      { type: "start", user_message: userMessage },
      { type: "memories", memories: [] },
      { type: "delta", text: "Hi " },
      { type: "delta", text: "there, café" },
      { type: "done", assistant_message: reply },
    ]);
  });

  it("reads the same events when they are split across chunks", async () => {
    const bytes = encoder.encode(whole);
    // Every split point, including inside the two bytes of "é".
    for (const size of [1, 2, 3, 7, 50]) {
      const chunks: Uint8Array[] = [];
      for (let at = 0; at < bytes.length; at += size) {
        chunks.push(bytes.slice(at, at + size));
      }
      expect(await readAll(chunks)).toEqual(await readAll([whole]));
    }
  });

  it("reads lines that end with a carriage return and a line feed", async () => {
    const events = await readAll([whole.replaceAll("\n", "\r\n")]);

    expect(events.map((event) => event.type)).toEqual([
      "start",
      "memories",
      "delta",
      "delta",
      "done",
    ]);
  });

  it("skips comments, unknown events and data that cannot be read", async () => {
    const events = await readAll([
      ": waiting\n\n",
      eventText("unknown", { text: "x" }),
      "event: delta\ndata: {not json\n\n",
      eventText("delta", { text: "kept" }),
    ]);

    expect(events).toEqual([{ type: "delta", text: "kept" }]);
  });

  it("reads an error event with its flag", async () => {
    const events = await readAll([
      eventText("start", { user_message: userMessage }),
      eventText("delta", { text: "Hi" }),
      eventText("error", { message: "The provider failed.", user_message_kept: true }),
    ]);

    expect(events.at(-1)).toEqual({
      type: "error",
      message: "The provider failed.",
      user_message_kept: true,
    });
  });
});

describe("streamMessage", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("passes on an error event and ends without throwing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          bodyOf([
            eventText("start", { user_message: userMessage }),
            eventText("error", { message: "The provider failed.", user_message_kept: true }),
          ]),
          { headers: { "Content-Type": "text/event-stream" } },
        ),
      ),
    );
    const events: StreamEvent[] = [];

    await streamMessage("c1", "Hello", (event) => events.push(event));

    expect(events.map((event) => event.type)).toEqual(["start", "error"]);
  });

  it("throws the backend's message when the request is refused", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ detail: "Conversation not found." }, { status: 404 })),
    );

    const sent = streamMessage("c1", "Hello", () => {});

    await expect(sent).rejects.toEqual(new ApiError(404, "Conversation not found."));
  });

  it("throws when the stream ends before done or error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(bodyOf([eventText("delta", { text: "Hi" })]))),
    );

    await expect(streamMessage("c1", "Hello", () => {})).rejects.toEqual(
      new ApiError(0, STREAM_CLOSED),
    );
  });

  it("stops reading when aborted, after passing on the pieces so far", async () => {
    // A body that sends two events and then waits, until the request is aborted.
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode(eventText("start", { user_message: userMessage })));
            controller.enqueue(encoder.encode(eventText("delta", { text: "Hi" })));
            init.signal?.addEventListener("abort", () =>
              controller.error(new DOMException("The request was stopped.", "AbortError")),
            );
          },
        });
        return new Response(body);
      }),
    );
    const controller = new AbortController();
    const events: StreamEvent[] = [];

    const sent = streamMessage(
      "c1",
      "Hello",
      (event) => {
        events.push(event);
        if (event.type === "delta") {
          controller.abort();
        }
      },
      controller.signal,
    );

    const caught: unknown = await sent.catch((error: unknown) => error);
    expect(isAbortError(caught)).toBe(true);
    expect(events.map((event) => event.type)).toEqual(["start", "delta"]);
  });

  it("sends the message as JSON to the streaming endpoint", async () => {
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(
      async () => new Response(bodyOf([eventText("done", { assistant_message: reply })])),
    );
    vi.stubGlobal("fetch", fetchMock);

    await streamMessage("c 1", "Hello", () => {});

    const [url, init] = fetchMock.mock.calls[0];
    expect(url.endsWith("/conversations/c%201/messages/stream")).toBe(true);
    expect(init.method).toBe("POST");
    expect(init.body).toBe(JSON.stringify({ content: "Hello" }));
  });
});
