"use client";

import { useId, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";

export interface CodeTab {
  label: string;
  code: string;
}

const KEY = "daywalker-docs-language";
const listeners = new Set<() => void>();

/** Exact label wins; otherwise fall back to the same language family ("Node.js" / "Node.js SDK"). */
const family = (label: string) => label.split(" ")[0]!;

function read(): string {
  try {
    return localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}

function choose(label: string) {
  try {
    localStorage.setItem(KEY, label);
  } catch {
    // Storage can be unavailable; the choice then only lasts until reload.
  }
  listeners.forEach((cb) => cb());
}

/** The same example in several languages. The chosen language is remembered and shared by every group on the page. */
export function CodeTabs({ tabs }: { tabs: CodeTab[] }) {
  const id = useId();
  const preferred = useSyncExternalStore(subscribe, read, () => "");
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const [copied, setCopied] = useState(false);
  const exact = tabs.findIndex((t) => t.label === preferred);
  const found = exact >= 0 ? exact : tabs.findIndex((t) => family(t.label) === family(preferred));
  const active = found < 0 ? 0 : found;

  const onKey = (e: KeyboardEvent, i: number) => {
    const next =
      e.key === "ArrowRight" ? (i + 1) % tabs.length
      : e.key === "ArrowLeft" ? (i - 1 + tabs.length) % tabs.length
      : e.key === "Home" ? 0
      : e.key === "End" ? tabs.length - 1
      : -1;
    if (next < 0) return;
    e.preventDefault();
    choose(tabs[next]!.label);
    refs.current[next]?.focus();
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(tabs[active]!.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable.
    }
  };

  return (
    <div className="docs-tabs my-4 overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
      <div className="flex items-center gap-1 border-b border-slate-800 bg-slate-900 px-2 pt-2">
        <div role="tablist" aria-label="Language" className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
          {tabs.map((t, i) => (
            <button
              key={t.label}
              ref={(el) => {
                refs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`${id}-tab-${i}`}
              aria-selected={i === active}
              aria-controls={`${id}-panel`}
              tabIndex={i === active ? 0 : -1}
              onClick={() => choose(t.label)}
              onKeyDown={(e) => onKey(e, i)}
              className={`shrink-0 rounded-t-md border-b-2 px-3 py-1.5 text-xs font-medium transition ${
                i === active ? "border-indigo-400 bg-slate-950 text-white" : "border-transparent text-slate-400 hover:text-white"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <button type="button" onClick={copy} className="mb-1 shrink-0 rounded px-2 py-1 text-xs text-slate-400 hover:text-white">
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${active}`}>
        <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed" style={{ border: 0, margin: 0, background: "transparent" }}>
          <code>{tabs[active]!.code}</code>
        </pre>
      </div>
    </div>
  );
}
