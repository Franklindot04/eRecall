import { describe, expect, it } from "vitest";

import { DOCS_BASE_URL, docsUrl } from "@/lib/docs";

describe("docsUrl", () => {
  it("joins the base address and a file", () => {
    expect(docsUrl("docs/development.md")).toBe(`${DOCS_BASE_URL}/docs/development.md`);
  });

  it("drops a leading slash", () => {
    expect(docsUrl("/frontend/README.md")).toBe(`${DOCS_BASE_URL}/frontend/README.md`);
  });

  it("adds a section", () => {
    expect(docsUrl("docs/development.md", "memory-retrieval")).toBe(
      `${DOCS_BASE_URL}/docs/development.md#memory-retrieval`,
    );
  });
});
