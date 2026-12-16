"use client";

import { useEffect, useId, useState } from "react";

/**
 * A ```mermaid block drawn as a diagram. Mermaid loads only when a page has one, runs in strict
 * mode (no scripts or clicks in diagrams), and on a syntax error the source is shown instead.
 */
export function Mermaid({ code }: { code: string }) {
  const id = `m${useId().replace(/[^\w]/g, "")}`;
  const [svg, setSvg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const { default: mermaid } = await import("mermaid");
        const dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          theme: dark ? "dark" : "neutral",
          fontFamily: "inherit",
        });
        const { svg } = await mermaid.render(id, code);
        if (live) setSvg(svg);
      } catch {
        document.getElementById(`d${id}`)?.remove();
        if (live) setFailed(true);
      }
    })();
    return () => {
      live = false;
    };
  }, [id, code]);

  if (failed || svg === null) {
    return (
      <figure className="space-y-1">
        <pre className="overflow-x-auto rounded-lg border border-line bg-canvas p-3 font-mono text-xs">
          {code}
        </pre>
        {failed && (
          <figcaption className="text-xs text-signal">
            This diagram has a mistake, so it's shown as text.
          </figcaption>
        )}
      </figure>
    );
  }
  return (
    <div
      role="img"
      aria-label="Diagram"
      className="overflow-x-auto rounded-lg border border-line bg-surface p-3 [&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-w-full"
      // biome-ignore lint/security/noDangerouslySetInnerHtml: mermaid's own SVG, rendered in strict mode
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
