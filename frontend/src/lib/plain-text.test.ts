import { describe, expect, it } from "vitest";

import { markdownToPlainText } from "@/lib/plain-text";

describe("markdownToPlainText", () => {
  it("removes heading, emphasis and code marks", () => {
    expect(markdownToPlainText("# Hello\n\nThis is **bold**, *soft* and `code`.")).toBe(
      "Hello\n\nThis is bold, soft and code.",
    );
  });

  it("keeps the link text and drops the address", () => {
    expect(markdownToPlainText("See [the notes](https://example.com/notes).")).toBe(
      "See the notes.",
    );
  });

  it("keeps image descriptions", () => {
    expect(markdownToPlainText("![A chart](chart.png)")).toBe("A chart");
  });

  it("keeps list markers so lists still read as lists", () => {
    expect(markdownToPlainText("* one\n+ two\n- [x] three\n1. four")).toBe(
      "- one\n- two\n- three\n1. four",
    );
  });

  it("removes quote marks, rules and fences but keeps fenced text", () => {
    expect(markdownToPlainText("> quoted\n\n---\n\n```\nkept\n```")).toBe("quoted\n\n\nkept");
  });

  it("removes strikethrough and escapes", () => {
    expect(markdownToPlainText("~~old~~ new \\*not emphasis\\*")).toBe("old new *not emphasis*");
  });

  it("leaves underscores inside words alone", () => {
    expect(markdownToPlainText("snake_case_name and _soft_")).toBe("snake_case_name and soft");
  });

  it("turns Windows line endings into plain line breaks", () => {
    expect(markdownToPlainText("Dear Sam,\r\n\r\nThanks.\r\n")).toBe("Dear Sam,\n\nThanks.");
  });
});
