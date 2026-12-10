// Turns Markdown source into plain text for pasting into an email or a form.
// Headings, emphasis, quotes, links, code marks and fences are removed. List
// items keep a "- " or "1. " marker so they still read as a list.
export function markdownToPlainText(source: string): string {
  // Escaped marks such as \* are set aside first, so they are never read as
  // emphasis, and put back as plain characters at the end.
  const escaped: string[] = [];
  const protectedSource = source.replace(/\\([\\`*_{}[\]()#+\-.!>~|])/g, (_, mark: string) => {
    escaped.push(mark);
    return `\uE000${escaped.length - 1}\uE001`;
  });
  const lines = protectedSource.replace(/\r\n?/g, "\n").split("\n");
  const kept: string[] = [];
  for (const line of lines) {
    // Fence lines go; the code inside them stays.
    if (/^\s*(`{3,}|~{3,})/.test(line)) {
      continue;
    }
    // Horizontal rules go.
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      continue;
    }
    kept.push(
      line
        .replace(/^(\s*)>\s?/, "$1")
        .replace(/^(\s*)#{1,6}\s+/, "$1")
        .replace(/^(\s*)[*+]\s+/, "$1- ")
        .replace(/^(\s*)- \[[ xX]\]\s+/, "$1- "),
    );
  }
  return kept
    .join("\n")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, "$2")
    .replace(/(^|[^\w*])\*(?=\S)([^*\n]*?\S)\*(?!\w)/g, "$1$2")
    .replace(/(^|[^\w])_(?=\S)([^_\n]*?\S)_(?!\w)/g, "$1$2")
    .replace(/~~(?=\S)([\s\S]*?\S)~~/g, "$1")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/\uE000(\d+)\uE001/g, (_, index: string) => escaped[Number(index)])
    .trim();
}
