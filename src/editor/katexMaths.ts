// Maths in Markdown notes: LaTeX, drawn by KaTeX (see tests/markdown-blocks.test.tsx › Maths).
// Maths over several lines is drawn in place of them here; maths on one line, by livePreview.ts.

import { type EditorState, Prec, type Range as Ranged, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, keymap, WidgetType } from "@codemirror/view";
import katex from "katex";
import "katex/dist/katex.min.css";
import { findFormatting, isBeingEdited, QUOTE } from "./formatting";
import { quoteLook, quotesOf } from "./quotes";

/** The LaTeX in some maths as it's written: without its dollars, nor the marks of a quote it's in. */
function latexIn(source: string) {
  const size = source.startsWith("$$") ? 2 : 1;
  return source
    .slice(size, -size)
    .split("\n")
    .map((line, n) => (n ? line.replace(QUOTE, "") : line))
    .join("\n")
    .trim();
}

/** A formula, in place of its code. */
export class KatexWidget extends WidgetType {
  constructor(
    /** As it's written, with its dollars. */
    readonly source: string,
    readonly display: boolean,
    /** Over several lines: in place of those lines, looking like the quote they're in, if any. */
    readonly lines?: { className: string; style: string },
  ) {
    super();
  }

  eq(other: KatexWidget) {
    return other.source === this.source && other.display === this.display && other.lines?.className === this.lines?.className && other.lines?.style === this.lines?.style;
  }

  toDOM(view: EditorView) {
    const element = document.createElement(this.lines ? "div" : "span");
    element.className = `cm-maths${this.display ? " cm-maths-display" : ""}`;
    try {
      // (Its own `\\href` and the like stay off: KaTeX doesn't trust the code unless told.)
      katex.render(latexIn(this.source), element, { displayMode: this.display, throwOnError: true, strict: false });
    } catch (error) {
      element.replaceChildren(this.source);
      element.title = error instanceof Error ? error.message.replace(/^KaTeX parse error: /, "") : String(error);
      element.classList.add("cm-maths-error");
    }
    if (!this.lines) return element;
    element.style.whiteSpace = "pre-wrap";
    const block = document.createElement("div");
    block.className = `cm-maths-block ${this.lines.className}`;
    block.setAttribute("style", this.lines.style);
    block.append(element);
    // Clicking it goes into its code.
    block.addEventListener("mousedown", (event) => {
      if (event.button !== 0 || view.state.readOnly) return;
      event.preventDefault();
      view.dispatch({ selection: { anchor: view.posAtDOM(block) } });
      view.focus();
    });
    return block;
  }

  // Clicks in the text reach the editor, which moves the cursor into the maths and so shows its code.
  ignoreEvent() {
    return !!this.lines;
  }
}

function findMaths(state: EditorState): DecorationSet {
  const text = state.doc.toString();
  if (!text.includes("$$")) return Decoration.none;
  const spans = findFormatting(text, "markdown");
  const cursors = state.readOnly ? [] : state.selection.ranges;
  const quotes = quotesOf(spans);
  const found: Ranged<Decoration>[] = [];
  for (const span of spans) {
    if (span.kind !== "math") continue;
    const first = state.doc.lineAt(span.from);
    const last = state.doc.lineAt(span.to);
    // (The cursor anywhere on its lines: before a quote's mark, too.)
    if (first.number === last.number || isBeingEdited({ from: first.from, to: last.to }, cursors)) continue;
    // (Only maths with its lines to itself: a drawing can't replace parts of lines.)
    const before = text.slice(first.from, span.from);
    if (before.replace(QUOTE, "").trim() || text.slice(span.to, last.to).trim()) continue;
    const quoted = spans.find((s) => s.kind === "blockquote" && s.from === first.from);
    const look = quoted ? quoteLook(quoted, quotes) : { className: "", style: "" };
    const widget = new KatexWidget(text.slice(span.from, span.to), true, look);
    found.push(Decoration.replace({ widget, block: true }).range(first.from, last.to));
  }
  return Decoration.set(found);
}

const drawnBlocks = StateField.define<DecorationSet>({
  create: findMaths,
  update: (value, transaction) => (transaction.docChanged || transaction.selection ? findMaths(transaction.state) : value),
  provide: (field) => EditorView.decorations.from(field),
});

/**
 * ↓ on the line above a formula goes into its code, at its start, and ↑ on the line below it, at
 * its end: they'd go past it, as it has no lines of its own while it's drawn.
 */
function intoMaths(down: boolean) {
  return (view: EditorView) => {
    const { state } = view;
    const { head, empty } = state.selection.main;
    if (!empty || state.selection.ranges.length > 1) return false;
    const line = state.doc.lineAt(head);
    // (On a wrapped line, from its row next to the formula.)
    const cursor = view.coordsAtPos(head, state.selection.main.assoc < 0 ? -1 : 1);
    const edge = down ? view.coordsAtPos(line.to, -1) : view.coordsAtPos(line.from, 1);
    if (cursor && edge && (down ? edge.top >= cursor.bottom - 1 : edge.bottom <= cursor.top + 1)) return false;
    let target: number | null = null;
    state.field(drawnBlocks).between(Math.max(0, line.from - 1), Math.min(state.doc.length, line.to + 1), (from, to) => {
      // (In a quote, after its mark.)
      if (down && from === line.to + 1) target = from + (QUOTE.exec(state.doc.lineAt(from).text)?.[0].length ?? 0);
      if (!down && to === line.from - 1) target = to;
    });
    if (target === null) return false;
    view.dispatch({ selection: { anchor: target }, scrollIntoView: true, userEvent: "select" });
    return true;
  };
}

/** Maths over several lines, in Markdown notes. */
export function mathsBlocks() {
  return [
    drawnBlocks,
    Prec.high(
      keymap.of([
        { key: "ArrowDown", run: intoMaths(true) },
        { key: "ArrowUp", run: intoMaths(false) },
      ]),
    ),
    EditorView.theme({
      ".cm-maths-block": { cursor: "pointer" },
      // (A long formula scrolls on its own, rather than running out of the note.)
      ".cm-maths-display": { overflowX: "auto", overflowY: "hidden" },
      ".cm-maths .katex-display": { margin: "0" },
      ".cm-maths .katex": { fontSize: "1.1em" },
    }),
  ];
}
