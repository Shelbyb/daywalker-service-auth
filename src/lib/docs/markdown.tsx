import React from "react";
import Link from "next/link";
import { CodeTabs } from "@/components/docs/CodeTabs";

/** Tiny Markdown renderer for the user docs: headings, paragraphs, lists, tables, quotes, fenced code, inline code/bold/links. */

export function headingSlug(text: string): string {
  return text
    .toLowerCase()
    .replace(/`/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function stripInline(text: string): string {
  return text.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[`*]/g, "");
}

type Block =
  | { t: "h"; level: number; text: string }
  | { t: "p"; text: string }
  | { t: "ul"; items: string[] }
  | { t: "ol"; items: string[] }
  | { t: "quote"; text: string }
  | { t: "code"; lang: string; text: string }
  | { t: "tabs"; tabs: { label: string; code: string }[] }
  | { t: "table"; head: string[]; rows: string[][] };

const splitRow = (line: string) =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split(/(?<!\\)\|/)
    .map((c) => c.trim().replace(/\\\|/g, "|"));

export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = line.match(/^```(\w*)(?:[ \t]+(.+?))?\s*$/);
    if (fence) {
      const read = () => {
        const buf: string[] = [];
        i++;
        while (i < lines.length && !lines[i].startsWith("```")) buf.push(lines[i++]);
        i++;
        return buf.join("\n");
      };
      if (!fence[2]) {
        blocks.push({ t: "code", lang: fence[1], text: read() });
        continue;
      }
      // Consecutive fences with a label (```bash curl) form one group of language tabs.
      const tabs = [{ label: fence[2], code: read() }];
      for (;;) {
        let j = i;
        while (j < lines.length && !lines[j].trim()) j++;
        const next = lines[j]?.match(/^```\w*[ \t]+(.+?)\s*$/);
        if (!next) break;
        i = j;
        tabs.push({ label: next[1], code: read() });
      }
      blocks.push({ t: "tabs", tabs });
      continue;
    }
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    if (h) {
      blocks.push({ t: "h", level: h[1].length, text: h[2] });
      i++;
      continue;
    }
    if (line.trim().startsWith("|") && /^\s*\|?\s*:?-+/.test(lines[i + 1] ?? "")) {
      const head = splitRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) rows.push(splitRow(lines[i++]));
      blocks.push({ t: "table", head, rows });
      continue;
    }
    if (line.startsWith(">")) {
      const buf: string[] = [];
      while (i < lines.length && lines[i].startsWith(">")) buf.push(lines[i++].replace(/^>\s?/, ""));
      blocks.push({ t: "quote", text: buf.join(" ") });
      continue;
    }
    const list = line.match(/^(\s*)([-*]|\d+\.)\s+/);
    if (list) {
      const ordered = /\d/.test(list[2]);
      const items: string[] = [];
      while (i < lines.length && /^(\s*)([-*]|\d+\.)\s+/.test(lines[i])) {
        items.push(lines[i++].replace(/^\s*([-*]|\d+\.)\s+/, ""));
      }
      blocks.push({ t: ordered ? "ol" : "ul", items });
      continue;
    }
    const buf: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(```|#{1,3}\s|>|\s*([-*]|\d+\.)\s|\s*\|)/.test(lines[i])
    ) {
      buf.push(lines[i++]);
    }
    blocks.push({ t: "p", text: buf.join(" ") });
  }
  return blocks;
}

/** The page's `#` headings, for the "On this page" list. */
export function markdownSections(source: string): { id: string; title: string }[] {
  return parseMarkdown(source)
    .filter((b): b is Extract<Block, { t: "h" }> => b.t === "h" && b.level === 1)
    .map((b) => ({ id: headingSlug(stripInline(b.text)), title: stripInline(b.text) }));
}

function Inline({ text }: { text: string }) {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g).filter(Boolean);
  return (
    <>
      {parts.map((part, idx) => {
        if (part.startsWith("`")) return <code key={idx}>{part.slice(1, -1)}</code>;
        if (part.startsWith("**")) return <strong key={idx}>{part.slice(2, -2)}</strong>;
        const link = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
        if (link) {
          const [, label, href] = link;
          return /^https?:/.test(href) ? (
            <a key={idx} href={href} target="_blank" rel="noreferrer">
              {label}
            </a>
          ) : (
            <Link key={idx} href={href}>
              {label}
            </Link>
          );
        }
        return <React.Fragment key={idx}>{part}</React.Fragment>;
      })}
    </>
  );
}

export function Markdown({ source }: { source: string }) {
  return (
    <div className="docs-prose">
      {parseMarkdown(source).map((b, idx) => {
        switch (b.t) {
          case "h": {
            const id = headingSlug(stripInline(b.text));
            if (b.level === 1) {
              return (
                <h2 key={idx} id={id}>
                  <Inline text={b.text} />
                </h2>
              );
            }
            return (
              <h3 key={idx} id={id}>
                <Inline text={b.text} />
              </h3>
            );
          }
          case "p":
            return (
              <p key={idx}>
                <Inline text={b.text} />
              </p>
            );
          case "quote":
            return (
              <blockquote key={idx}>
                <Inline text={b.text} />
              </blockquote>
            );
          case "ul":
          case "ol": {
            const Tag = b.t;
            return (
              <Tag key={idx}>
                {b.items.map((it, j) => (
                  <li key={j}>
                    <Inline text={it} />
                  </li>
                ))}
              </Tag>
            );
          }
          case "code":
            return (
              <pre key={idx}>
                <code>{b.text}</code>
              </pre>
            );
          case "tabs":
            return <CodeTabs key={idx} tabs={b.tabs} />;
          case "table":
            return (
              <div key={idx} className="overflow-x-auto">
                <table>
                  <thead>
                    <tr>
                      {b.head.map((c, j) => (
                        <th key={j}>
                          <Inline text={c} />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((r, j) => (
                      <tr key={j}>
                        {r.map((c, k) => (
                          <td key={k}>
                            <Inline text={c} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
        }
      })}
    </div>
  );
}
