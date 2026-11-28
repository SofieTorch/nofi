// Citing Zotero's papers in a Typst note (see tests/citations.test.tsx): typing @ lists the
// library's papers, by title, authors or year. Choosing one writes `@key`: the backend gives the
// paper's key, adding its details to the workspace's references.bib (see
// src-tauri/src/citations.rs), and a note without a bibliography gets one at its end, so Typst
// shows the papers cited.

import type { Completion, CompletionContext, CompletionResult, CompletionSource } from "@codemirror/autocomplete";
import { StateEffect } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, WidgetType } from "@codemirror/view";
import * as api from "../api";
import { fileScore } from "../pdf/NotePicker";
import { findPaper, shownLibraries, zoteroPath } from "../explorer/Library";
import { placeInNote } from "./blockHandles";
import { followLinkTarget } from "./noteLinks";

/** Where Typst finds the papers' details: the workspace's file, from any note's folder. */
export const BIBLIOGRAPHY = '#bibliography("/references.bib")';

/** Zotero's library, read once (and again after Zotero changes). */
let papers: Promise<api.ZoteroLibrary | null> | null = null;

/**
 * The papers that can be cited: not PDFs on their own, nor papers hidden in the workspace's
 * Library (as it hides them; what's hidden is read each time, so a change counts straight away).
 */
async function citable() {
  papers ??= api.zoteroLibrary().catch(() => null);
  const [library, hidden] = await Promise.all([papers, api.getHiddenInLibrary().catch(() => [])]);
  const found = new Map<string, api.ZoteroItem>();
  for (const paper of shownLibraries(library?.libraries ?? [], new Set(hidden)).flatMap((l) => l.items))
    if (paper.kind !== "attachment") found.set(paper.id, paper);
  return [...found.values()];
}

/** Zotero changed: its papers are read again for the next @, and the ones cited brought up to date. */
export function zoteroChanged() {
  papers = null;
  api.updateReferences().then(() => shown.forEach((editor) => editor.lookUp(0)), () => {});
}

/**
 * The @ list: Zotero's papers that match what's typed after it, best first. (In a column, its
 * editor has only the column's text: the bibliography isn't added there.)
 */
export const citationSource =
  ({ addBibliography = true } = {}): CompletionSource =>
  (context: CompletionContext): Promise<CompletionResult | null> | null => {
    const typed = context.matchBefore(/@[\p{L}\p{N}_:.-]*$/u);
    if (!typed) return null;
    // (After a letter or digit it's an email address, not a citation.)
    if (/[\p{L}\p{N}_]/u.test(context.state.sliceDoc(typed.from - 1, typed.from))) return null;
    // (A key as it's written, like vaswani2017, is the author and the year.)
    const query = typed.text.slice(1).replace(/(\p{L})(\p{N})/gu, "$1 $2");
    if (!query.trim()) return null;
    return citable().then((all) => {
      const options = all
        .map((paper) => ({
          paper,
          score: fileScore(
            {
              path: paper.id,
              label: paper.title,
              title: paper.title,
              words: `${paper.title} ${paper.authors.join(" ")} ${paper.year ?? ""}`,
              authors: paper.authors,
              year: paper.year,
            },
            query,
          ),
        }))
        .filter((match): match is { paper: api.ZoteroItem; score: number } => match.score !== null)
        .sort((a, b) => a.score - b.score)
        .slice(0, 20)
        .map(({ paper }, i): Completion => ({
          label: paper.title,
          detail: [paper.authors.join(", "), paper.year].filter(Boolean).join(" ") || undefined,
          type: "paper",
          boost: -i,
          apply: (view, _completion, from, to) => cite(view, paper.id, from, to, addBibliography),
        }));
      return options.length ? { from: typed.from + 1, filter: false, options } : null;
    });
  };

/** Writes the paper's key in place of what was typed after the @ (once the backend gives it). */
function cite(view: EditorView, id: string, from: number, to: number, addBibliography: boolean) {
  const typed = view.state.sliceDoc(from - 1, to);
  api.citePaper(id).then(
    (key) => {
      // (Changed meanwhile: what was typed isn't there anymore, so nothing's written.)
      if (view.state.sliceDoc(from - 1, to) !== typed) return;
      const text = view.state.doc.toString();
      const changes = [{ from, to, insert: key }];
      if (addBibliography && !/#bibliography\s*\(/.test(text))
        changes.push({
          from: text.length,
          to: text.length,
          insert: `${text.endsWith("\n") ? "\n" : "\n\n"}${BIBLIOGRAPHY}\n`,
        });
      view.dispatch({
        changes,
        selection: { anchor: from + key.length },
        userEvent: "input.complete",
      });
    },
    (error) => console.error("Couldn't cite the paper:", error),
  );
}

/** A citation as the note's PDF writes it, like "[1]", in place of its `@key`. */
class CitationWidget extends WidgetType {
  constructor(readonly citation: api.ShownCitation) {
    super();
  }
  eq(other: CitationWidget) {
    return JSON.stringify(other.citation) === JSON.stringify(this.citation);
  }
  // (The editor handles its events: a click puts the cursor there, the mouse over it shows its card.)
  ignoreEvent() {
    return false;
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = "cm-citation";
    span.textContent = this.citation.text;
    papersOf.set(span, this.citation.papers);
    return span;
  }
}

/** The papers a citation shown in the note cites, for its card. */
const papersOf = new WeakMap<Element, api.CitedPaper[]>();

/**
 * The card shown when a citation is hovered a moment: its papers' details, and Open for a paper
 * in Zotero with its PDF (as for a reference in a PDF). It stays while the mouse is over it.
 */
let card: HTMLElement | null = null;
let cardFor: Element | null = null;
let showing: ReturnType<typeof setTimeout> | undefined;
let hiding: ReturnType<typeof setTimeout> | undefined;

function hoverCitation(element: Element) {
  clearTimeout(hiding);
  if (cardFor === element) return;
  clearTimeout(showing);
  showing = setTimeout(() => showCard(element), 300);
}

function leaveCitation() {
  clearTimeout(showing);
  clearTimeout(hiding);
  hiding = setTimeout(hideCard, 150);
}

function hideCard() {
  clearTimeout(showing);
  card?.remove();
  card = null;
  cardFor = null;
}

function showCard(element: Element) {
  const papers = papersOf.get(element);
  if (!papers?.length || !element.isConnected) return;
  hideCard();
  cardFor = element;
  card = document.createElement("div");
  card.setAttribute("role", "tooltip");
  card.className =
    "fixed z-50 flex w-80 flex-col gap-2 rounded-lg bg-white p-3 text-xs text-neutral-700 shadow-[0_4px_24px_rgba(0,0,0,0.16)] ring-1 ring-neutral-200";
  card.addEventListener("mouseenter", () => clearTimeout(hiding));
  card.addEventListener("mouseleave", leaveCitation);
  papers.forEach((paper, i) => {
    const row = document.createElement("div");
    row.className = `flex items-end gap-2${i ? " border-t border-neutral-100 pt-2" : ""}`;
    const about = document.createElement("div");
    about.className = "min-w-0 flex-1 select-text";
    const line = (text: string | null | undefined, className: string) => {
      if (!text) return;
      const div = document.createElement("div");
      div.className = className;
      div.textContent = text;
      about.append(div);
    };
    line(paper.title ?? paper.key, "font-medium leading-snug text-neutral-800");
    line([paper.authors.join(", "), paper.year].filter(Boolean).join(" · "), "mt-0.5 text-neutral-500");
    line(paper.publishedIn, "truncate text-neutral-400 italic");
    row.append(about);
    card!.append(row);
    const shown = card;
    if (paper.zotero)
      findPaper(paper.zotero).then((found) => {
        if (!found?.pdf || card !== shown) return;
        const open = document.createElement("button");
        open.textContent = "Open";
        open.className = "shrink-0 rounded-md bg-neutral-800 px-2 py-1 text-white hover:bg-neutral-700";
        open.addEventListener("click", () => {
          hideCard();
          followLinkTarget({ path: zoteroPath(found.id) });
        });
        row.append(open);
      });
  });
  const box = element.getBoundingClientRect();
  card.style.left = `${box.left}px`;
  card.style.top = `${box.bottom + 4}px`;
  document.body.append(card);
}

const found = StateEffect.define<api.ShownCitation[]>();

/** (How long typing pauses before the citations are looked up again.) */
const PAUSE = 250;

/** The editors showing citations, to look them up again when the papers' details change. */
const shown = new Set<{ view: EditorView; lookUp: (delay: number) => void }>();

/**
 * Citations shown as the note's PDF writes them (in its style: "[1]", "(Vaswani et al., 2017)"…),
 * except where the cursor is, where they're shown as written. In a column, they're numbered as in
 * the whole note, which is what's looked up.
 */
export const shownCitations = () => [
  ViewPlugin.fromClass(
    class {
      citations: api.ShownCitation[] = [];
      decorations: DecorationSet = Decoration.none;
      private timer?: ReturnType<typeof setTimeout>;
      private asked = 0;

      constructor(readonly view: EditorView) {
        shown.add(this);
        // (After it's made: a column only says where it is in the note then.)
        this.lookUp(0);
      }

      update(update: ViewUpdate) {
        if (update.docChanged) {
          this.citations = this.citations.flatMap((c) => {
            const from = update.changes.mapPos(c.from, 1);
            const to = update.changes.mapPos(c.to, -1);
            return from < to ? [{ ...c, from, to }] : [];
          });
          this.lookUp(PAUSE);
          // (The note's columns too: a change outside them, like the style, changes theirs.)
          for (const editor of shown) if (editor !== this && placeInNote(editor.view).note === this.view) editor.lookUp(PAUSE);
        }
        const answer = update.transactions.flatMap((t) => t.effects).find((e) => e.is(found));
        if (answer) this.citations = answer.value;
        if (update.docChanged || update.selectionSet || update.focusChanged || answer) this.decorations = this.decorate();
      }

      lookUp(delay: number) {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => {
          const { note, offset } = placeInNote(this.view);
          const text = this.view.state.doc.toString();
          const whole = note.state.doc.toString();
          if (offset === null || whole.slice(offset, offset + text.length) !== text) return;
          const asked = ++this.asked;
          api.shownCitations(whole).then(
            (citations) => {
              // (Changed meanwhile: the next answer is the one shown.)
              if (asked !== this.asked || this.view.state.doc.toString() !== text) return;
              const mine = citations
                .filter((c) => c.from >= offset && c.to <= offset + text.length)
                .map((c) => ({ ...c, from: c.from - offset, to: c.to - offset }));
              this.view.dispatch({ effects: found.of(mine) });
            },
            () => {},
          );
        }, delay);
      }

      decorate() {
        const cursors = this.view.hasFocus ? this.view.state.selection.ranges : [];
        const { doc } = this.view.state;
        return Decoration.set(
          this.citations
            .filter((c) => c.to <= doc.length && !cursors.some((cursor) => cursor.from <= c.to && cursor.to >= c.from))
            .map((c) => Decoration.replace({ widget: new CitationWidget(c) }).range(c.from, c.to)),
          true,
        );
      }

      destroy() {
        if (cardFor && this.view.contentDOM.contains(cardFor)) hideCard();
        clearTimeout(this.timer);
        this.asked = -1;
        shown.delete(this);
      }
    },
    { decorations: (plugin) => plugin.decorations },
  ),
  EditorView.domEventHandlers({
    mouseover(event, view) {
      const citation = event.target instanceof Element ? event.target.closest(".cm-citation") : null;
      if (citation && view.contentDOM.contains(citation)) hoverCitation(citation);
      return false;
    },
    mouseout(event) {
      const from = event.target instanceof Element ? event.target.closest(".cm-citation") : null;
      if (from && !(event.relatedTarget instanceof Node && from.contains(event.relatedTarget))) leaveCitation();
      return false;
    },
    // (Clicking it puts the cursor there, showing it as written: the card's details are of that.)
    mousedown() {
      hideCard();
      return false;
    },
  }),
];
