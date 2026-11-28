// A Jupyter notebook, shown as it was saved, read only: its text cells formatted (as Markdown notes
// are), its code highlighted with its run number (and a button to copy it), and what the code
// gave. HTML outputs are shown in a sandboxed frame where scripts don't run. A heading's arrow
// collapses what's under it, as JupyterLab does, and the link button beside copies a link to it.
// ⌘F finds words in it (as shown: its text, code and printed output). A link's part (a heading, or
// `cell=3`) scrolls to its cell, which lights up for a moment. See tests/notebooks.test.tsx.

import type { Parser } from "@lezer/common";
import { classHighlighter, highlightTree } from "@lezer/highlight";
import { mdiCheck, mdiChevronDown, mdiChevronRight, mdiContentCopy, mdiLinkVariant } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import * as api from "../api";
import { NotePreview } from "../board/cards";
import { parserNamed } from "../editor/codeBlocks";
import { copyAddress } from "../editor/noteLinks";
import { FindBar, matchesIn } from "../ui/FindBar";
import {
  anchorOf,
  type Cell,
  cellOfPart,
  cellParts,
  collapsedView,
  type Notebook,
  type Output,
  type Part,
  partKey,
  plainHeading,
  readNotebook,
  shownText,
} from "./notebook";

const nameOf = (path: string) => path.split("/").pop()!;

export function NotebookView({ path, goTo, version }: { path: string; goTo?: { part?: string }; version?: number }) {
  const [notebook, setNotebook] = useState<Notebook | null>(null);
  const [problem, setProblem] = useState<string>();
  const box = useRef<HTMLDivElement>(null);
  /** The headings collapsed (their parts' keys). */
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const parts = useMemo(() => notebook?.cells.map(cellParts) ?? [], [notebook]);
  const view = useMemo(() => collapsedView(parts, collapsed), [parts, collapsed]);
  const toggle = (key: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  // Finding (⌘F): every match, by part, and the one shown.
  const [finding, setFinding] = useState<{ query: string; focus: number } | null>(null);
  const [foundAt, setFoundAt] = useState(0);
  const found = useMemo(() => {
    const query = finding?.query ?? "";
    if (!notebook || !query.trim()) return null;
    return parts.flatMap((cellParts, c) =>
      cellParts.flatMap((part, p) => matchesIn(shownText(part, notebook.cells[c]), query).map((_, nth) => ({ cell: c + 1, key: partKey(c + 1, p), nth }))),
    );
  }, [notebook, parts, finding?.query]);
  useEffect(() => setFoundAt(0), [finding?.query]);
  const current = found?.length ? found[((foundAt % found.length) + found.length) % found.length] : null;

  /** What's lit: the words found, and the match shown (its part, and the how-manyth there). */
  const lit = useRef<{ query: string; key: string; nth: number } | null>(null);
  /**
   * The words found, lit by boxes drawn over them (in the page's content, so they scroll with it).
   * (Not the browser's own highlights: Safari leaves old ones painted for a while.)
   */
  const [marks, setMarks] = useState<Mark[]>([]);
  const content = useRef<HTMLDivElement>(null);
  const clearFound = () => setMarks((now) => (now.length ? [] : now));
  /** Lights the words found where they're shown now; returns the match shown's range. */
  const relight = () => {
    const now = lit.current;
    const page = content.current;
    if (!now || !box.current || !page) return void clearFound();
    const element = box.current.querySelector<HTMLElement>(`[data-part="${now.key}"]`);
    const inPart = element ? rangesIn(element, now.query) : [];
    const range = inPart[Math.min(now.nth, inPart.length - 1)];
    const origin = page.getBoundingClientRect();
    const next = rangesIn(page, now.query).flatMap((found) =>
      [...(found.getClientRects?.() ?? [])]
        .filter((r) => r.width > 0 && r.height > 0)
        .map((r) => ({
          left: r.left - origin.left,
          top: r.top - origin.top,
          width: r.width,
          height: r.height,
          text: found.toString(),
          current: !!range && found.compareBoundaryPoints(Range.START_TO_START, range) === 0 && found.startContainer === range.startContainer,
        })),
    );
    setMarks((before) => (JSON.stringify(before) === JSON.stringify(next) ? before : next));
    return range;
  };

  // The match shown: opened if it's in a collapsed part, scrolled to, and lit up with the others in view.
  useEffect(() => {
    lit.current = null;
    clearFound();
    if (!finding || !current) return;
    const by = view.partHiddenBy.get(current.key);
    if (by) return toggle(by);
    lit.current = { query: finding.query, key: current.key, nth: current.nth };
    const frame = requestAnimationFrame(() => {
      const cell = box.current?.querySelector<HTMLElement>(`[data-cell="${current.cell}"]`);
      cell?.scrollIntoView?.({ block: "nearest" });
      // (Once there, the editor has drawn it: the words are lit where they're shown.)
      requestAnimationFrame(() => relight()?.startContainer.parentElement?.scrollIntoView?.({ block: "center" }));
    });
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finding?.query, current?.key, current?.nth, view]);

  // Lit again whenever the page is drawn again (the editor draws lines as they scroll into view, and
  // replaces them): what was lit would otherwise slide onto other words.
  const findOpen = !!finding;
  useEffect(() => {
    const element = box.current;
    if (!findOpen || !element || typeof MutationObserver === "undefined") return;
    let frame = 0;
    const again = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => relight());
    };
    // (Not for the boxes themselves, drawn again.)
    const observer = new MutationObserver((changes) => {
      if (changes.some((change) => !(change.target instanceof Element ? change.target : change.target.parentElement)?.closest("[data-find-layer]"))) again();
    });
    observer.observe(element, { subtree: true, childList: true, characterData: true });
    // (And when its width changes: lines wrap elsewhere.)
    const resized = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(again);
    if (content.current) resized?.observe(content.current);
    return () => {
      observer.disconnect();
      resized?.disconnect();
      cancelAnimationFrame(frame);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [findOpen]);
  const closeFind = () => {
    setFinding(null);
    lit.current = null;
    clearFound();
    box.current?.focus();
  };

  // Opened: it has the focus, so its keys (⌘F) work straight away, as a note's do.
  const shown = !!notebook;
  useEffect(() => {
    if (shown) box.current?.focus({ preventScroll: true });
  }, [shown, path]);

  useEffect(() => {
    let current = true;
    api.readNote(path).then(
      (text) => {
        if (!current) return;
        try {
          setNotebook(readNotebook(text));
          setProblem(undefined);
        } catch (reason) {
          setProblem(reason instanceof Error ? reason.message : String(reason));
        }
      },
      (reason) => current && setProblem(String(reason)),
    );
    return () => {
      current = false;
    };
  }, [path, version]);

  // A link to a part of it: its cell, scrolled to and lit up for a moment.
  useEffect(() => {
    if (!notebook || !goTo?.part) return;
    const cell = cellOfPart(notebook, goTo.part);
    // (In a collapsed part: it's opened first.)
    const by = cell ? collapsedView(parts, collapsed).hiddenBy.get(cell) : undefined;
    if (by) return toggle(by);
    const element = cell ? box.current?.querySelector<HTMLElement>(`[data-cell="${cell}"]`) : null;
    if (!element) return;
    const frame = requestAnimationFrame(() => element.scrollIntoView?.({ block: "start", behavior: "smooth" }));
    element.dataset.flash = "";
    const timer = setTimeout(() => delete element.dataset.flash, 1500);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      delete element.dataset.flash;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notebook, goTo, collapsed]);

  return (
    <div
      className="relative h-full"
      onKeyDown={(event) => {
        // ⌘F (Ctrl+F elsewhere): find in the notebook; Esc closes it.
        if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "f") {
          event.preventDefault();
          const selected = window.getSelection()?.toString().trim();
          setFinding((now) => ({ query: selected && !selected.includes("\n") ? selected : (now?.query ?? ""), focus: (now?.focus ?? 0) + 1 }));
        } else if (event.key === "Escape" && finding) {
          event.preventDefault();
          closeFind();
        }
      }}
    >
      {finding && (
        <div className="absolute top-2 right-4 z-10">
          <FindBar
            query={finding.query}
            onQuery={(query) => setFinding((now) => now && { ...now, query })}
            count={found ? found.length : null}
            current={found?.length ? ((foundAt % found.length) + found.length) % found.length : null}
            onNext={() => setFoundAt((n) => n + 1)}
            onPrevious={() => setFoundAt((n) => n - 1)}
            onClose={closeFind}
            focusSignal={finding.focus}
          />
        </div>
      )}
    <div ref={box} role="document" aria-label={nameOf(path)} tabIndex={-1} className="h-full overflow-y-auto bg-white outline-none">
      {problem ? (
        <p role="alert" className="p-6 text-sm text-red-600">
          Couldn't read {nameOf(path)}: {problem}
        </p>
      ) : (
        notebook && (
          <div ref={content} className="relative mx-auto flex max-w-4xl flex-col gap-3 px-8 py-8">
            {marks.length > 0 && (
              <div data-find-layer aria-hidden className="pointer-events-none absolute inset-0 z-[1]">
                {marks.map((mark, i) => (
                  <div
                    key={i}
                    data-found={mark.text}
                    data-current={mark.current || undefined}
                    className={`absolute rounded-[2px] mix-blend-multiply ${mark.current ? "bg-orange-400/60" : "bg-yellow-300/60"}`}
                    style={{ left: mark.left, top: mark.top, width: mark.width, height: mark.height }}
                  />
                ))}
              </div>
            )}
            {notebook.cells.map((cell, i) =>
              view.hiddenBy.has(i + 1) ? null : (
                <section
                  key={i}
                  data-cell={i + 1}
                  aria-label={`Cell ${i + 1}`}
                  className="notebook-cell rounded-md transition-colors duration-500 data-[flash]:bg-yellow-100/70"
                >
                  {parts[i].map((part, p) => {
                    const key = partKey(i + 1, p);
                    if (view.hidden.has(key)) return null;
                    const hiding = part.kind === "heading" && collapsed.has(key);
                    const count = view.cellsHidden.get(key) ?? 0;
                    return (
                      <div key={p} data-part={key}>
                        <PartView
                          part={part}
                          cell={cell}
                          number={i + 1}
                          language={notebook.language}
                          path={path}
                          collapsed={hiding}
                          onToggle={() => toggle(key)}
                          onCopyLink={() => copyAddress(`${path}#${anchorOf(plainHeading(part.kind === "heading" ? part.text : ""))}`)}
                        />
                        {hiding && count > 0 && (
                          <Prompted>
                            <button
                              data-no-find
                              onClick={() => toggle(key)}
                              className="mt-1 ml-[12px] rounded-md px-2 py-0.5 text-xs text-neutral-500 ring-1 ring-neutral-200 hover:bg-neutral-50"
                            >
                              {count} {count === 1 ? "cell" : "cells"} hidden
                            </button>
                          </Prompted>
                        )}
                      </div>
                    );
                  })}
                </section>
              ),
            )}
          </div>
        )
      )}
    </div>
    </div>
  );
}

/** The ranges of the words found, where they're shown in an element (not in run numbers or buttons). */
function rangesIn(element: HTMLElement, query: string): Range[] {
  const nodes: { node: Text; from: number }[] = [];
  let text = "";
  const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => (node.parentElement?.closest("[data-no-find]") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    nodes.push({ node, from: text.length });
    text += node.data;
  }
  const at = (offset: number) => {
    let i = nodes.length - 1;
    while (i > 0 && nodes[i].from > offset) i--;
    return { node: nodes[i].node, offset: offset - nodes[i].from };
  };
  return matchesIn(text, query).flatMap(({ from, to }) => {
    if (!nodes.length) return [];
    const range = element.ownerDocument.createRange();
    const start = at(from);
    const end = at(to - 1);
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset + 1);
    return [range];
  });
}

/** A box drawn over a word found (in the page's content), the match shown apart. */
type Mark = { left: number; top: number; width: number; height: number; text: string; current: boolean };

function PartView({
  part,
  cell,
  number,
  language,
  path,
  collapsed,
  onToggle,
  onCopyLink,
}: {
  part: Part;
  cell: Cell;
  number: number;
  language: string;
  path: string;
  collapsed: boolean;
  onToggle: () => void;
  onCopyLink: () => void;
}) {
  // (Text lines up with the code, as in Jupyter. HTML written in it, like a guide's button bar, is
  // shown as HTML, as Jupyter does.)
  switch (part.kind) {
    case "heading":
      return (
        <Prompted>
          <Heading level={part.level} text={part.text} collapsed={collapsed} onToggle={onToggle} onCopyLink={onCopyLink} />
        </Prompted>
      );
    case "markdown":
      return (
        <Prompted>
          <NotePreview text={part.text} format="markdown" path={path} margin={false} />
        </Prompted>
      );
    case "html":
      return (
        <Prompted>
          {/* (In line with the Markdown's text, which the editor sets in a little.) */}
          <div className="px-[12px]">
            <HtmlOutput html={part.text} />
          </div>
        </Prompted>
      );
    case "raw":
      return (
        <Prompted>
          <pre className="notebook-code">{cell.source}</pre>
        </Prompted>
      );
    case "code":
      if (cell.kind !== "code") return null;
      return (
        <div className="flex flex-col gap-1.5">
          <Prompted run={cell.run}>
            <Code source={cell.source} language={language} />
          </Prompted>
          {cell.outputs.map((output, i) => (
            <Prompted key={i}>
              <OutputView output={output} cell={number} path={path} />
            </Prompted>
          ))}
        </div>
      );
  }
}

/** The sizes of headings, as notes have them (in the editor's 15px). */
const HEADING_SIZES = ["1.75em", "1.4em", "1.2em", "1.05em", "1em", "1em"];

/** A heading's words: `code` as code, the rest without its Markdown. */
function headingWords(text: string) {
  return text.split(/(`[^`]+`)/).map((piece, i) =>
    piece.startsWith("`") && piece.endsWith("`") && piece.length > 1 ? (
      <code key={i} className="rounded bg-neutral-100 px-1 font-mono text-[0.85em]">
        {piece.slice(1, -1)}
      </code>
    ) : (
      piece.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/(\*\*|__|\*|_)(?=\S)([^*_]+?)\1/g, "$2")
    ),
  );
}

/** A text cell's heading, with the arrow after it that collapses what's under it. */
function Heading({
  level,
  text,
  collapsed,
  onToggle,
  onCopyLink,
}: {
  level: number;
  text: string;
  collapsed: boolean;
  onToggle: () => void;
  onCopyLink: () => void;
}) {
  const plain = plainHeading(text);
  return (
    <div className="group flex items-center gap-1 px-[12px] pt-[0.6em] text-[15px] text-neutral-800">
      <div role="heading" aria-level={level} className="min-w-0 leading-[1.3] font-[650]" style={{ fontSize: HEADING_SIZES[level - 1] }}>
        {headingWords(text)}
      </div>
      <button
        aria-label={`${collapsed ? "Expand" : "Collapse"} “${plain}”`}
        aria-expanded={!collapsed}
        title={collapsed ? "Expand" : "Collapse"}
        onClick={onToggle}
        className={`shrink-0 rounded p-0.5 text-neutral-400 transition-opacity hover:bg-neutral-100 hover:text-neutral-700 ${
          collapsed ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
        }`}
      >
        <Icon path={collapsed ? mdiChevronRight : mdiChevronDown} size="18px" />
      </button>
      {/* (A link to it, to paste in a note: `guide.ipynb#Heading`.) */}
      <button
        aria-label={`Copy link to “${plain}”`}
        title="Copy link"
        onClick={onCopyLink}
        className="shrink-0 rounded p-0.5 text-neutral-400 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-neutral-100 hover:text-neutral-700 focus-visible:opacity-100"
      >
        <Icon path={mdiLinkVariant} size="16px" />
      </button>
    </div>
  );
}

/** A code cell's run number at its left, as Jupyter shows it ("[3]:"), or room for one. */
function Prompted({ run, children }: { run?: number | null; children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <span data-no-find className="w-10 shrink-0 pt-2 text-right font-mono text-[11px] text-neutral-400 select-none">
        {run === undefined ? "" : `[${run ?? " "}]:`}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/** Code, highlighted once its language's parser is there. */
function Code({ source, language }: { source: string; language: string }) {
  const [parser, setParser] = useState<Parser | null>(null);
  useEffect(() => {
    let current = true;
    parserNamed(language).then((found) => current && setParser(found), () => {});
    return () => {
      current = false;
    };
  }, [language]);
  const pieces = useMemo(() => {
    if (!parser) return [source];
    const shown: ReactNode[] = [];
    let at = 0;
    highlightTree(parser.parse(source), classHighlighter, (from, to, classes) => {
      if (from > at) shown.push(source.slice(at, from));
      shown.push(
        <span key={from} className={classes}>
          {source.slice(from, to)}
        </span>,
      );
      at = to;
    });
    shown.push(source.slice(at));
    return shown;
  }, [parser, source]);
  // A button to copy it, when the mouse is over it. (Copied straight away, within the click.)
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <div className="group relative">
      <pre className="notebook-code rounded-md bg-neutral-50 px-3 py-2 pr-9 ring-1 ring-neutral-100">{pieces}</pre>
      <button
        aria-label="Copy code"
        title={copied ? "Copied" : "Copy code"}
        onClick={() => {
          navigator.clipboard?.writeText(source).catch(() => {});
          setCopied(true);
        }}
        className={`absolute top-1.5 right-1.5 rounded p-1 text-neutral-400 transition-opacity hover:bg-neutral-200/70 hover:text-neutral-700 ${
          copied ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
        }`}
      >
        <Icon path={copied ? mdiCheck : mdiContentCopy} size="14px" />
      </button>
    </div>
  );
}

function OutputView({ output, cell, path }: { output: Output; cell: number; path: string }) {
  switch (output.kind) {
    case "text":
      return <pre className={`notebook-output ${output.error ? "rounded-md bg-red-50 px-3 py-2 text-red-800" : "px-3"}`}>{output.text}</pre>;
    case "image":
      return <img src={output.src} alt={`What cell ${cell} drew`} className="max-w-full" />;
    case "markdown":
      return <NotePreview text={output.text} format="markdown" path={path} margin={false} />;
    case "html":
      return <HtmlOutput html={output.html} />;
  }
}

/**
 * HTML a cell gave (like a table), in a frame of its own: sandboxed, so its scripts don't run
 * (it can't reach the app), as tall as what's in it.
 */
function HtmlOutput({ html }: { html: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(40);
  const page = `<!doctype html><html><head><meta charset="utf-8"><style>
/* (flow-root: a floated table, like align="left", still counts in its height.) */
body{margin:0;display:flow-root;font:13px/1.5 -apple-system,system-ui,sans-serif;color:#262626}
a{color:#0b6e99}
img{max-width:100%;vertical-align:middle}
table{border-collapse:collapse;border:none;font-variant-numeric:tabular-nums}
th,td{padding:3px 10px;text-align:right;border:none;border-bottom:1px solid #f0f0f0}
thead th{border-bottom:1px solid #d4d4d4}
tbody tr:nth-child(odd){background:#fafafa}
/* TensorFlow's guides (and Keras', TF Hub's…) start with a bar of buttons, styled as on their site. */
/* (Laid out as a row that wraps, so a narrow pane doesn't cut a button off.) */
table.tfo-notebook-buttons,table.tfo-notebook-buttons tbody{display:block;float:none;margin:4px 0}
table.tfo-notebook-buttons tr{display:flex;flex-wrap:wrap;gap:8px 10px;background:none!important}
table.tfo-notebook-buttons td{display:block;padding:0;border:none;text-align:left}
table.tfo-notebook-buttons a{display:inline-flex;align-items:center;gap:8px;padding:7px 14px;border:1px solid #dadce0;border-radius:4px;color:#1a73e8;font-weight:500;font-size:13.5px;text-decoration:none;white-space:nowrap}
table.tfo-notebook-buttons a:hover{background:#f8f9fa}
table.tfo-notebook-buttons img{width:18px;height:18px}
</style></head><body>${html}</body></html>`;
  // (Scripts can't run in it, so it's measured from here once it's loaded, and again as what's
  // in it changes size, as when its fonts load.)
  const watching = useRef<ResizeObserver | null>(null);
  useEffect(() => () => watching.current?.disconnect(), []);
  const measure = () => {
    const body = frame.current?.contentDocument?.body;
    if (!body) return;
    // Keys pressed in it (after clicking in it) are the notebook's: ⌘F finds, Esc closes the find bar.
    body.ownerDocument.addEventListener("keydown", (event) => {
      const find = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f";
      if (!find && event.key !== "Escape") return;
      event.preventDefault();
      const { key, metaKey, ctrlKey, altKey, shiftKey } = event;
      frame.current?.dispatchEvent(new KeyboardEvent("keydown", { key, metaKey, ctrlKey, altKey, shiftKey, bubbles: true, cancelable: true }));
    });
    // A link in it opens in the browser (not in the frame), as links in notes do.
    body.ownerDocument.addEventListener("click", (event) => {
      const link = (event.target as Element | null)?.closest?.("a[href]");
      if (!link) return;
      event.preventDefault();
      const address = link.getAttribute("href") ?? "";
      if (/^(https?:|mailto:)/i.test(address)) api.openUrl(address).catch(() => {});
    });
    const fit = () => setHeight(Math.min(Math.max(Math.ceil(body.getBoundingClientRect().height) + 4, 20), 800));
    fit();
    watching.current?.disconnect();
    if (typeof ResizeObserver !== "undefined") {
      watching.current = new ResizeObserver(fit);
      watching.current.observe(body);
    }
  };
  return (
    <iframe
      ref={frame}
      title="Output"
      sandbox="allow-same-origin"
      srcDoc={page}
      onLoad={measure}
      className="w-full border-0"
      style={{ height }}
    />
  );
}
