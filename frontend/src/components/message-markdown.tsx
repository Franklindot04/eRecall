"use client";

import Markdown, { type Components, type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";

import { CopyButton } from "@/components/copy-button";
import { markdownToPlainText } from "@/lib/plain-text";

type TreeNode = NonNullable<ExtraProps["node"]>;

type FencedBlock = {
  language: string | null;
  meta: string | null;
  source: string;
};

// Reads a fenced block from the Markdown tree: the language and the rest of the
// info string, and the source text exactly as it was written.
function fencedBlock(pre: TreeNode | undefined): FencedBlock | null {
  const code = pre?.children.find(
    (child): child is TreeNode => child.type === "element" && child.tagName === "code",
  );
  if (!code) {
    return null;
  }
  const classes = code.properties.className;
  const languageClass = Array.isArray(classes)
    ? classes.map(String).find((name) => name.startsWith("language-"))
    : undefined;
  const meta = code.data && "meta" in code.data ? code.data.meta : null;
  const text = code.children.map((child) => (child.type === "text" ? child.value : "")).join("");
  return {
    language: languageClass ? languageClass.slice("language-".length) : null,
    meta: typeof meta === "string" && meta.trim() ? meta.trim() : null,
    // The Markdown parser adds one line break after the last line of a block.
    source: text.endsWith("\n") ? text.slice(0, -1) : text,
  };
}

function DraftCard({ source, isMarkdown }: { source: string; isMarkdown: boolean }) {
  return (
    <div className="group my-2 rounded-md border border-zinc-300 bg-white p-3 first:mt-0 last:mb-0 dark:border-zinc-700 dark:bg-zinc-950">
      <div className="mb-2 flex min-h-6 items-center justify-between gap-2">
        <span className="text-xs font-medium text-zinc-500">Draft</span>
        <CopyButton
          label="Copy draft"
          text={isMarkdown ? source : markdownToPlainText(source)}
        />
      </div>
      <MessageMarkdown content={source} />
    </div>
  );
}

function CodeBlock({ source, language }: { source: string; language: string | null }) {
  return (
    <div className="group my-2 overflow-hidden rounded-md bg-zinc-200 first:mt-0 last:mb-0 dark:bg-zinc-800">
      <div className="flex min-h-7 items-center justify-between gap-2 border-b border-zinc-300 px-3 py-1 dark:border-zinc-700">
        <span className="font-mono text-xs text-zinc-600 dark:text-zinc-400">
          {language ?? ""}
        </span>
        <CopyButton label="Copy code" text={source} />
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed">
        <code className={language ? `language-${language}` : undefined}>{source}</code>
      </pre>
    </div>
  );
}

// A fenced block with the info string "draft" or "draft markdown" is a draft
// card; any other fenced block is code.
function FencedBlockView({ node }: ExtraProps) {
  const block = fencedBlock(node);
  if (block === null) {
    return null;
  }
  if (block.language === "draft" && (block.meta === null || block.meta === "markdown")) {
    return <DraftCard source={block.source} isMarkdown={block.meta === "markdown"} />;
  }
  return <CodeBlock source={block.source} language={block.language} />;
}

// Drops the syntax tree node that react-markdown passes to each component, so it
// does not end up as an attribute in the page.
function domProps<P extends ExtraProps>(props: P): Omit<P, "node"> {
  const rest = { ...props };
  delete rest.node;
  return rest;
}

// Raw HTML in a reply is never rendered, and react-markdown's default URL check
// drops unsafe link and image addresses.
const components: Components = {
  h1: (props) => (
    <h1 className="mt-3 mb-2 text-lg font-semibold first:mt-0" {...domProps(props)} />
  ),
  h2: (props) => (
    <h2 className="mt-3 mb-2 text-base font-semibold first:mt-0" {...domProps(props)} />
  ),
  h3: (props) => <h3 className="mt-3 mb-1 font-semibold first:mt-0" {...domProps(props)} />,
  h4: (props) => <h4 className="mt-2 mb-1 font-medium first:mt-0" {...domProps(props)} />,
  h5: (props) => <h5 className="mt-2 mb-1 font-medium first:mt-0" {...domProps(props)} />,
  h6: (props) => (
    <h6
      className="mt-2 mb-1 font-medium text-zinc-600 first:mt-0 dark:text-zinc-400"
      {...domProps(props)}
    />
  ),
  p: (props) => <p className="my-2 first:mt-0 last:mb-0" {...domProps(props)} />,
  a: (props) => (
    <a
      {...domProps(props)}
      target="_blank"
      rel="noopener noreferrer"
      className="text-blue-700 underline underline-offset-2 hover:text-blue-900 dark:text-blue-400 dark:hover:text-blue-300"
    />
  ),
  ul: (props) => (
    <ul className="my-2 list-disc space-y-1 pl-5 first:mt-0 last:mb-0" {...domProps(props)} />
  ),
  ol: (props) => (
    <ol className="my-2 list-decimal space-y-1 pl-5 first:mt-0 last:mb-0" {...domProps(props)} />
  ),
  blockquote: (props) => (
    <blockquote
      className="my-2 border-l-4 border-zinc-300 pl-3 text-zinc-600 first:mt-0 last:mb-0 dark:border-zinc-700 dark:text-zinc-400"
      {...domProps(props)}
    />
  ),
  // Only inline code reaches this: fenced blocks are drawn by FencedBlockView.
  code: (props) => (
    <code
      {...domProps(props)}
      className="rounded bg-zinc-200 px-1 py-0.5 font-mono text-[0.85em] dark:bg-zinc-800"
    />
  ),
  pre: ({ node }) => <FencedBlockView node={node} />,
  table: (props) => (
    <div className="my-2 overflow-x-auto first:mt-0 last:mb-0">
      <table className="border-collapse text-left" {...domProps(props)} />
    </div>
  ),
  th: (props) => (
    <th
      className="border border-zinc-300 bg-zinc-200 px-2 py-1 font-semibold dark:border-zinc-700 dark:bg-zinc-800"
      {...domProps(props)}
    />
  ),
  td: (props) => (
    <td className="border border-zinc-300 px-2 py-1 dark:border-zinc-700" {...domProps(props)} />
  ),
  hr: (props) => (
    <hr className="my-3 border-zinc-300 dark:border-zinc-700" {...domProps(props)} />
  ),
};

export function MessageMarkdown({ content }: { content: string }) {
  return (
    <div className="break-words">
      <Markdown remarkPlugins={[remarkGfm]} components={components}>
        {content}
      </Markdown>
    </div>
  );
}
