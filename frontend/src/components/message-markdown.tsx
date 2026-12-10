import Markdown, { type Components, type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";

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
  // Keeps the language class that a fenced code block gets.
  code: ({ className, ...props }) => (
    <code
      {...domProps(props)}
      className={`${className ?? ""} rounded bg-zinc-200 px-1 py-0.5 font-mono text-[0.85em] dark:bg-zinc-800`}
    />
  ),
  pre: (props) => (
    <pre
      className="my-2 overflow-x-auto rounded-md bg-zinc-200 p-3 font-mono text-xs leading-relaxed first:mt-0 last:mb-0 dark:bg-zinc-800 [&>code]:bg-transparent [&>code]:p-0 [&>code]:text-[1em]"
      {...domProps(props)}
    />
  ),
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
