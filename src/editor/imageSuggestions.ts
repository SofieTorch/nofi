// Images suggested while adding one to a note (see tests/image-suggestions.test.tsx): inside
// `#image("…")` in Typst, or `![](…)` in Markdown, the workspace's images, written from the note's
// folder, with a small preview beside the one picked. "Choose a file…", first, picks one on the
// computer (one from elsewhere is copied into the workspace's `assets` folder, as a pasted image is).

import type { Completion, CompletionContext, CompletionResult, CompletionSource } from "@codemirror/autocomplete";
import type { EditorView } from "@codemirror/view";
import * as api from "../api";
import type { Format } from "./formatting";
import { pictureUrl } from "./images";
import { notePath, relativePath, workspaceImages } from "./noteLinks";

/** Where an image's address is being written: in Typst's `image("`, or Markdown's `![…](`. */
const WRITING = { typst: /\bimage\(\s*"([^"\\]*)$/, markdown: /!\[[^\]]*\]\(([^)\s]*)$/ };

export function imageSource(format: Format): CompletionSource {
  return (context: CompletionContext): CompletionResult | null => {
    const line = context.state.doc.lineAt(context.pos);
    const found = WRITING[format].exec(context.state.sliceDoc(line.from, context.pos));
    if (!found) return null;
    const from = context.pos - found[1].length;
    const typed = found[1].toLowerCase();
    const note = context.state.facet(notePath);
    const after = context.state.sliceDoc(context.pos, line.to);

    const images = workspaceImages()
      .map((path) => ({ path, label: relativePath(note, path) }))
      .filter(({ label }) => label.toLowerCase().includes(typed))
      // (Those nearest the note first.)
      .sort((a, b) => a.label.split("/").length - b.label.split("/").length || a.label.localeCompare(b.label));

    const options: Completion[] = [
      {
        label: "Choose a file…",
        type: "file",
        boost: 99,
        apply: (view, _completion, from, to) => chooseFile(view, format, from, to),
      },
      ...images.map(
        ({ path, label }): Completion => ({
          label,
          type: "image",
          info: () => preview(path),
          apply: (view, _completion, from, to) => write(view, format, label, from, to),
        }),
      ),
    ];
    return { from, to: context.pos + (after.match(format === "typst" ? /^[^"\n]*/ : /^[^)\s]*/)?.[0].length ?? 0), filter: false, options };
  };
}

/** Writes an image's address where it was being typed, closing the code if it isn't; the cursor goes after it. */
function write(view: EditorView, format: Format, address: string, from: number, to: number) {
  const written = format === "markdown" && /\s/.test(address) ? `<${address}>` : address;
  const line = view.state.doc.lineAt(to);
  const after = view.state.sliceDoc(to, line.to);
  const close = format === "typst" ? '")' : ")";
  const closed = after.startsWith(close[0]);
  // (After the code: past its closing, or past the quote if more follows it, like a width.)
  const past = closed ? (after.startsWith(close) ? close.length : 1) : close.length;
  view.dispatch({
    changes: { from, to, insert: closed ? written : written + close },
    selection: { anchor: from + written.length + past },
    userEvent: "input.complete",
  });
}

/** Picks an image on the computer, and writes its path in the workspace (copied in, from elsewhere). */
async function chooseFile(view: EditorView, format: Format, from: number, to: number) {
  const typed = view.state.sliceDoc(from, to);
  try {
    const chosen = await api.pickImage();
    if (!chosen) return;
    const path = await api.importAsset(chosen);
    // (Changed meanwhile: what was typed isn't there anymore, so nothing's written.)
    if (view.state.sliceDoc(from, to) !== typed) return;
    write(view, format, relativePath(view.state.facet(notePath), path), from, to);
  } catch (error) {
    console.error("Couldn't add the image:", error);
  }
}

/** A small preview of an image, beside its suggestion. */
function preview(path: string) {
  const image = document.createElement("img");
  image.alt = "";
  image.style.cssText = "display:block;max-width:160px;max-height:120px;object-fit:contain";
  pictureUrl(path).then((url) => (image.src = url), () => image.remove());
  return image;
}
