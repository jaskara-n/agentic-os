import ReactMarkdown, { type Components } from "react-markdown";
import { Mermaid } from "./mermaid";

const components: Components = {
  // ```mermaid blocks become diagrams; everything else stays a code block.
  pre({ children, node }) {
    const code = node?.children[0];
    const lang =
      code?.type === "element" && code.tagName === "code"
        ? String(code.properties.className ?? "")
        : "";
    if (/language-mermaid/.test(lang) && code?.type === "element") {
      const text = code.children.map((c) => (c.type === "text" ? c.value : "")).join("");
      return <Mermaid code={text.trim()} />;
    }
    return <pre>{children}</pre>;
  },
};

/**
 * Agent output, plans and memory: markdown rendered as plain, safe HTML (no raw HTML allowed),
 * with ```mermaid blocks drawn as diagrams.
 */
export function Markdown({ children, className = "" }: { children: string; className?: string }) {
  return (
    <div className={`prose-agent text-[13px] ${className}`}>
      <ReactMarkdown skipHtml components={components}>
        {children}
      </ReactMarkdown>
    </div>
  );
}

/** One line of text where `backticks` become code, for titles. */
export function Inline({ text }: { text: string }) {
  return (
    <>
      {text.split(/(`[^`]+`)/).map((part, i) =>
        part.startsWith("`") && part.endsWith("`") && part.length > 2 ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed string
          <code key={i} className="rounded bg-raised px-1 font-mono text-[0.9em]">
            {part.slice(1, -1)}
          </code>
        ) : (
          part
        ),
      )}
    </>
  );
}
