/** Where the project's documentation is read online. */
export const DOCS_BASE_URL = "https://github.com/Franklindot04/eRecall/blob/main";

/** The address of a file in the documentation, with an optional section. */
export function docsUrl(path: string, section?: string): string {
  const file = path.replace(/^\/+/, "");
  return `${DOCS_BASE_URL}/${file}${section ? `#${section}` : ""}`;
}
