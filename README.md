<p align="center">
  <img src="app-icon.svg" width="112" alt="Typei's icon">
</p>

<h1 align="center">Typei</h1>

<p align="center">
  A notes app for writing in Typst and Markdown, reading PDFs, and linking it all together.<br>
  Your notes stay plain files in a folder of your own, and everything works offline.
</p>

<p align="center">
  <a href="https://github.com/SofieTorch/typei/releases/latest"><strong>Download for macOS</strong></a>
  ·
  <a href="#features">Features</a>
  ·
  <a href="#coming-from-obsidian">Coming from Obsidian</a>
  ·
  <a href="#building-from-source">Building from source</a>
</p>

<p align="center"><img src="docs/images/typei.png" alt="Typei with a note and a PDF side by side"></p>

## Why Typei

- **Your files are the notes.** A workspace is just a folder, and notes are `.typ` and `.md` files that other apps can read too. Typei never locks them into a database.
- **Writing in Typst without having to know it by heart.** You see the formatting as you write, and the code only shows around the cursor. Mistakes are explained in plain words, often with a one-click fix, so a note always renders.
- **Made for research.** You can read and highlight PDFs, cite papers from your Zotero library, and link a sentence of a note to a passage of a paper.
- **Local and offline.** It needs no account and sends nothing anywhere. Typst's compiler is built in, so there's nothing else to install.

## Features

### Writing

- **Live preview** for Typst and Markdown: headings, styles, lists, links, maths, tables and figures are drawn in place, as Typst draws them.
- **A format toolbar** on the selected text: bold, italic, highlight and colours, links, font and size, alignment, and turning a block into a heading, list, quote or callout.
- **A `/` menu** for inserting anything, and **autocompletion** for Typst.
- **Tables** you edit as a grid. **Footnotes** and **comments** show in the margins.
- **Checklists**, **columns**, **code blocks**, and **images** you can paste or drag in, then resize.
- **Links** between notes, or to a single heading or paragraph of one: type `[[` to choose.
- **Properties** for each note (a title, authors, tags, dates…), with suggested names and values.
- **A page view** that shows the real pages beside the text; clicking a page jumps to that spot. Page settings (paper, margins, font…) live in a popover, and you can export the note as a PDF.
- **Block handles** to drag paragraphs around, **folding headings**, and **find** within a note.

<!-- Picture: a Typst note mid-edit: the toolbar over a selection, a footnote in the margin, maths drawn inline.
<p align="center"><img src="docs/images/writing.png" alt="Writing a Typst note"></p>
-->

### Reading

- **A PDF reader** with search, highlights in five colours, notes at a spot and marked areas.
- **Notes on a passage:** a note about a highlight is a footnote linking to it, in the PDF's own note. It shows in the PDF's margin, and clicking the link opens the PDF at that passage.
- **Links from a PDF:** words on a page can link to a note or to another PDF.
- **Jupyter notebooks** (`.ipynb`) open as their cells, with the outputs that were saved (nothing is run).

<!-- Picture: a PDF with a few highlights, and its note beside it, with footnotes citing them.
<p align="center"><img src="docs/images/reading.png" alt="Reading and highlighting a paper"></p>
-->

### Zotero

- **Your library in the sidebar,** with its collections and group libraries. Typei only reads it and never changes it, even while Zotero is open.
- **Reading and highlighting** a paper's PDF straight from Zotero. Its highlights are kept in your workspace, so Zotero's folder isn't touched.
- **A note for each paper,** made with Zotero's details (title, authors, year…) as its properties.
- **Citations:** type `@` in a Typst note to find a paper by title, author or year. Typei writes the citation, adds the paper to the workspace's `references.bib`, and gives the note a bibliography. Hovering a citation shows the paper's details, and it can open the PDF.

<!-- Picture: the Library in the sidebar, and a note citing papers with its page view showing the bibliography.
<p align="center"><img src="docs/images/zotero.png" alt="Citing papers from Zotero"></p>
-->

## Download

Get the latest version from the [releases page](https://github.com/SofieTorch/typei/releases/latest). Typei runs on macOS, on Apple Silicon and Intel Macs. It checks for new versions and updates itself.

> [!NOTE]
> Typei isn't signed with an Apple Developer ID yet, so macOS stops it the first time it's opened. If that happens, go to **System Settings › Privacy & Security** and click **Open Anyway** next to Typei's name. You only need to do this once.

## Coming from Obsidian

Choose your vault's folder as the workspace when Typei opens (or after **File › Close Workspace**), and that's it: Typei reads the vault as it is and writes in the same style.

**What carries over:**

- **Wikilinks:** `[[Note]]`, `[[Note#Heading]]`, `[[Note#^block]]` and `[[Note|label]]`, found by name the way Obsidian finds them. Renaming or moving a note updates the links to it.
- **Embeds:** `![[Note]]` shows the note's text in place, and `![[picture.png|300]]` shows the picture.
- **Your link style:** new links are written as `[[wikilinks]]`, unless the vault has *Use [[Wikilinks]]* turned off, in which case they're Markdown links like Obsidian's.
- **Properties:** a note's YAML front matter.

**Not yet:** `#tags`, `%%comments%%`, the attachments folder setting, and embedding PDFs (`![[paper.pdf]]` shows as a link). Plugins aren't supported, and Typei won't try to be Obsidian.

## Building from source

You need:

- [Node.js](https://nodejs.org) (LTS)
- [Rust](https://rustup.rs) (stable), with the WebAssembly target that Typst's parser is built for:

  ```bash
  rustup target add wasm32-unknown-unknown
  ```

- On macOS, Xcode's command-line tools. Xcode 26 is only needed to change the app's icon (`npm run icons`).

Then:

```bash
npm install
npm run tauri dev
```

To build the app itself, run `npm run tauri build`. The app ends up in `src-tauri/target/release/bundle/`.

Typei is built with [Tauri](https://tauri.app), [React](https://react.dev), [CodeMirror](https://codemirror.net), [Typst](https://typst.app) and [pdf.js](https://mozilla.github.io/pdf.js/).

## License

<!-- To be decided. -->
No license has been chosen yet.
