// Jupyter notebooks (.ipynb), kept beside notes: many guides and docs come as notebooks. They're
// shown as they were saved, read only (nothing runs, nothing is edited): their text cells
// formatted, their code, and what it gave (printed text, pictures, tables, errors). HTML outputs
// are shown in a sandboxed frame where scripts don't run.
// Notes link to them like to any file: [[guide.ipynb# lists the notebook's headings (and, as words
// are typed, the cells that have them); a link goes to a heading (`guide.ipynb#Batching`, as
// Jupyter writes it) or a cell (`guide.ipynb#cell=2`), and following it opens the notebook there.

import { EditorView } from "@codemirror/view";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../src/api";
import App from "../src/App";
import { cellParts, markdownParts, readNotebook } from "../src/notebook/notebook";
import { file, folder, setUpFakeBackend } from "./support/fake-backend";

vi.mock("../src/api");
vi.mock("../src/workspace/pdf");

export const GUIDE = JSON.stringify({
  cells: [
    { cell_type: "markdown", metadata: {}, source: ["# Loading data\n", "Use `tf.data` to **load** it."] },
    {
      cell_type: "code",
      execution_count: 1,
      metadata: {},
      source: ["import tensorflow as tf\n", "print('ready')"],
      outputs: [{ output_type: "stream", name: "stdout", text: ["ready\n"] }],
    },
    { cell_type: "markdown", metadata: {}, source: "## Batching" },
    {
      cell_type: "code",
      execution_count: 2,
      metadata: {},
      source: "df.head()",
      outputs: [
        {
          output_type: "execute_result",
          execution_count: 2,
          metadata: {},
          data: { "text/html": ["<table><tr><td>42</td></tr></table>", "<script>alert(1)</script>"], "text/plain": ["   a\n0  42"] },
        },
      ],
    },
    {
      cell_type: "code",
      execution_count: 3,
      metadata: {},
      source: "plot()",
      outputs: [{ output_type: "display_data", metadata: {}, data: { "image/png": "iVBORw0KGgo=\n", "text/plain": ["<Figure>"] } }],
    },
    {
      cell_type: "code",
      execution_count: 4,
      metadata: {},
      source: "1/0",
      outputs: [{ output_type: "error", ename: "ZeroDivisionError", evalue: "division by zero", traceback: ["\u001b[0;31mZeroDivisionError\u001b[0m: division by zero"] }],
    },
  ],
  metadata: { kernelspec: { language: "python", name: "python3" }, language_info: { name: "python" } },
  nbformat: 4,
  nbformat_minor: 5,
});

let notes: Record<string, string>;

beforeEach(() => {
  setUpFakeBackend();
  vi.mocked(api.getLastWorkspace).mockResolvedValue({ name: "Research", path: "/Research" });
  notes = { "Ideas.typ": "", "Guides/guide.ipynb": GUIDE };
  vi.mocked(api.listFiles).mockImplementation(async () => [
    folder("Guides", [file("Guides/guide.ipynb")]),
    ...Object.keys(notes)
      .filter((path) => !path.includes("/"))
      .map(file),
  ]);
  vi.mocked(api.readNote).mockImplementation(async (path) => {
    if (!(path in notes)) throw new Error("This note doesn't exist anymore.");
    return notes[path];
  });
  vi.mocked(api.saveNote).mockImplementation(async (path, text) => void (notes[path] = text));
  Element.prototype.scrollIntoView = vi.fn();
});

async function openNotebook() {
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: "Guides" }));
  await userEvent.click(await screen.findByRole("button", { name: "guide.ipynb" }));
  const notebook = await screen.findByRole("document", { name: "guide.ipynb" });
  // (Code is highlighted, in pieces: it's found in the notebook's text.)
  await vi.waitFor(() => expect(notebook.textContent).toContain("import tensorflow as tf"));
  return notebook;
}

async function openNote(path = "Ideas.typ") {
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: path }));
  const editor = await screen.findByRole("textbox", { name: path });
  const view = EditorView.findFromDOM(editor.closest<HTMLElement>(".cm-editor")!)!;
  act(() => {
    view.focus();
    view.dispatch({ selection: { anchor: view.state.doc.length } });
  });
  return { editor, view };
}

const text = (view: EditorView) => view.state.doc.toString();
const offered = async () =>
  within(await screen.findByRole("listbox"))
    .getAllByRole("option")
    .map((option) => option.querySelector(".cm-completionLabel")?.textContent);
const choose = async (label: string) => {
  const option = within(await screen.findByRole("listbox"))
    .getAllByRole("option")
    .find((o) => o.querySelector(".cm-completionLabel")?.textContent === label)!;
  await userEvent.click(option);
};

describe("Opening a Jupyter notebook", () => {
  it("shows it as it was saved: its text formatted, its code, and what the code printed", async () => {
    const notebook = await openNotebook();

    expect(within(notebook).getByText("Loading data")).toBeInTheDocument();
    expect(within(notebook).getByText("load")).toBeInTheDocument();
    expect(notebook.textContent).toContain("print('ready')");
    expect(within(notebook).getByText("ready")).toBeInTheDocument();
  });

  it("is read only: nothing in it can be edited", async () => {
    const notebook = await openNotebook();

    expect(notebook.querySelector('[contenteditable="true"]')).toBeNull();
    expect(within(notebook).queryByRole("button", { name: /run/i })).not.toBeInTheDocument();
  });

  it("each code cell shows its run number, as Jupyter does", async () => {
    const notebook = await openNotebook();

    expect(within(notebook).getByText("[1]:")).toBeInTheDocument();
    expect(within(notebook).getByText("[4]:")).toBeInTheDocument();
  });

  it("a picture the code made is shown", async () => {
    const notebook = await openNotebook();

    expect(within(notebook).getByRole("img")).toHaveAttribute("src", "data:image/png;base64,iVBORw0KGgo=");
  });

  it("an HTML output, like a table, is shown in a sandboxed frame where its scripts don't run", async () => {
    const notebook = await openNotebook();

    const frame = notebook.querySelector("iframe")!;
    expect(frame.getAttribute("srcdoc")).toContain("<table><tr><td>42</td></tr></table>");
    expect(frame).toHaveAttribute("sandbox");
    expect(frame.getAttribute("sandbox")).not.toContain("allow-scripts");
  });

  it("an error shows its message, without the terminal's colour codes", async () => {
    const notebook = await openNotebook();

    expect(within(notebook).getByText(/ZeroDivisionError: division by zero/)).toBeInTheDocument();
    expect(notebook.textContent).not.toContain("[0;31m");
  });

  it("a notebook that can't be read says so", async () => {
    notes["Guides/guide.ipynb"] = "{ not json";
    render(<App />);
    await userEvent.click(await screen.findByRole("button", { name: "Guides" }));
    await userEvent.click(await screen.findByRole("button", { name: "guide.ipynb" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn't read/i);
  });
});

describe("Linking to a notebook", () => {
  it("[[ lists notebooks, and choosing one links to it", async () => {
    const { view } = await openNote();

    await userEvent.keyboard("[[[[guide");
    await choose("guide.ipynb");

    expect(text(view)).toBe('#link("Guides/guide.ipynb")[guide]');
  });

  it("# after it lists its headings; choosing one links there, as Jupyter writes it", async () => {
    const { view } = await openNote();

    await userEvent.keyboard("[[[[Guides/guide.ipynb#");

    await vi.waitFor(async () => expect(await offered()).toEqual(["Loading data", "Batching"]));
    await choose("Batching");
    expect(text(view)).toBe('#link("Guides/guide.ipynb#Batching")[guide]');
  });

  it("words typed after # find the cells that have them", async () => {
    const { view } = await openNote();

    await userEvent.keyboard("[[[[Guides/guide.ipynb#tensorflow");

    await vi.waitFor(async () => expect(await offered()).toContain("Cell 2: import tensorflow as tf"));
    await choose("Cell 2: import tensorflow as tf");
    expect(text(view)).toBe('#link("Guides/guide.ipynb#cell=2")[guide]');
  });

  it.each([
    ["a heading", "Guides/guide.ipynb#Batching", "Batching"],
    ["a cell", "Guides/guide.ipynb#cell=4", "df.head()"],
  ])("following a link to %s opens the notebook there", async (_kind, address, shown) => {
    notes["Ideas.typ"] = `See #link("${address}")[the guide].`;
    const { editor } = await openNote();

    act(() => EditorView.findFromDOM(editor.closest<HTMLElement>(".cm-editor")!)!.contentDOM.blur());
    fireEvent.mouseDown(within(editor).getByText("the guide").closest<HTMLElement>(".cm-link")!, { button: 0 });

    const notebook = await screen.findByRole("document", { name: "guide.ipynb" });
    await vi.waitFor(() => {
      const shownAt = notebook.querySelector<HTMLElement>("[data-flash]");
      expect(shownAt).not.toBeNull();
      expect(shownAt!.textContent).toContain(shown);
      expect(shownAt!.scrollIntoView).toHaveBeenCalled();
    });
  });
});

describe("Searching the workspace (⌘⇧F)", () => {
  it("finds words in notebooks, by cell; clicking one opens the notebook at that cell", async () => {
    render(<App />);
    await screen.findByRole("button", { name: "Ideas.typ" });
    fireEvent.keyDown(window, { key: "F", ctrlKey: true, shiftKey: true });
    const field = await screen.findByRole("searchbox", { name: "Search the workspace" });
    await userEvent.clear(field);
    await userEvent.type(field, "tensorflow");
    const results = await screen.findByRole("region", { name: "Search results" });
    const guide = await within(results).findByRole("group", { name: "guide.ipynb" });

    await userEvent.click(within(guide).getByRole("button", { name: /^cell 2/ }));

    const notebook = await screen.findByRole("document", { name: "guide.ipynb" });
    await vi.waitFor(() => expect(notebook.querySelector("[data-flash]")?.textContent).toContain("import tensorflow"));
  });

  it("what the code printed is found too", async () => {
    render(<App />);
    await screen.findByRole("button", { name: "Ideas.typ" });
    fireEvent.keyDown(window, { key: "F", ctrlKey: true, shiftKey: true });
    const field = await screen.findByRole("searchbox", { name: "Search the workspace" });
    await userEvent.clear(field);
    await userEvent.type(field, "division by zero");
    const results = await screen.findByRole("region", { name: "Search results" });

    const guide = await within(results).findByRole("group", { name: "guide.ipynb" });
    expect(within(guide).getByRole("button", { name: /^cell 6/ })).toBeInTheDocument();
  });
});

describe("HTML written in a text cell", () => {
  // (Like the button bars at the top of TensorFlow's guides: Jupyter shows the HTML, not its tags.)
  const BUTTONS = `<table class="tfo-notebook-buttons" align="left">
  <td>
    <a target="_blank" href="https://www.tensorflow.org/guide/data"><img src="https://www.tensorflow.org/images/tf_logo_32px.png" />View on TensorFlow.org</a>
  </td>
</table>`;

  it("is shown as HTML, in a sandboxed frame, and the cell's Markdown around it as Markdown", async () => {
    notes["Guides/guide.ipynb"] = JSON.stringify({
      cells: [
        { cell_type: "markdown", metadata: {}, source: `# tf.data\n\n${BUTTONS}\n\nThe \`tf.data\` API enables **pipelines**.` },
        { cell_type: "code", execution_count: 1, metadata: {}, source: "import tensorflow as tf", outputs: [] },
      ],
      metadata: {},
      nbformat: 4,
      nbformat_minor: 5,
    });
    const notebook = await openNotebook();

    const frame = notebook.querySelector("iframe")!;
    expect(frame.getAttribute("srcdoc")).toContain('<table class="tfo-notebook-buttons"');
    expect(frame.getAttribute("sandbox")).not.toContain("allow-scripts");
    expect(within(notebook).getByText("pipelines")).toBeInTheDocument();
    // (The tags aren't shown as text.)
    const outsideFrames = [...notebook.querySelectorAll(".cm-content")].map((e) => e.textContent).join(" ");
    expect(outsideFrames).not.toContain("<td>");
  });
});

describe("A text cell's parts", () => {
  it("an HTML block (from a line starting with a tag, to a blank line) is apart from the Markdown", () => {
    expect(markdownParts("# Title\n\n<table>\n  <td>x</td>\n</table>\n\nSome *text* with <b>inline</b> tags.")).toEqual([
      { kind: "markdown", text: "# Title" },
      { kind: "html", text: "<table>\n  <td>x</td>\n</table>" },
      { kind: "markdown", text: "Some *text* with <b>inline</b> tags." },
    ]);
  });

  it("HTML in a code block stays code", () => {
    expect(markdownParts("```html\n<div>\n\n</div>\n```")).toEqual([{ kind: "markdown", text: "```html\n<div>\n\n</div>\n```" }]);
  });

  it("a paragraph's lines are shown joined, as Jupyter does (a line break in Markdown is a space)", () => {
    const source = "Code for processing data\nsamples can get messy.\n\nYou can find them here: [Image\nDatasets](https://pytorch.org/vision/datasets.html).";

    expect(cellParts({ kind: "markdown", source })).toEqual([
      { kind: "markdown", text: "Code for processing data samples can get messy.\n\nYou can find them here: [Image Datasets](https://pytorch.org/vision/datasets.html)." },
    ]);
  });

  it("lists, quotes, tables, code and lines ending in a break keep their lines", () => {
    const source = "- one\n- two\n  continued\n  - nested\n\n> quote\n> more\n\n| a |\n|---|\n\n```\nx\ny\n```\nA break  \nnext\nline";

    expect(cellParts({ kind: "markdown", source })).toEqual([
      { kind: "markdown", text: "- one\n- two continued\n  - nested\n\n> quote\n> more\n\n| a |\n|---|\n\n```\nx\ny\n```\nA break  \nnext line" },
    ]);
  });

  it("a comment is left out", () => {
    expect(markdownParts("<!-- a note -->\n\nText.")).toEqual([{ kind: "markdown", text: "Text." }]);
  });
});

describe("Reading a notebook", () => {
  it("each code cell has a button to copy its code", async () => {
    const copied: string[] = [];
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text: string) => void copied.push(text) } });
    const notebook = await openNotebook();

    await userEvent.click(within(notebook).getAllByRole("button", { name: "Copy code" })[0]);

    expect(copied).toEqual(["import tensorflow as tf\nprint('ready')"]);
  });

  it("a heading's arrow, after it, collapses what's under it, up to the next heading as big", async () => {
    const notebook = await openNotebook();

    await userEvent.click(within(notebook).getByRole("button", { name: "Collapse “Batching”" }));

    expect(notebook.textContent).not.toContain("df.head()");
    expect(notebook.textContent).not.toContain("division by zero");
    expect(notebook.textContent).toContain("print('ready')");
    expect(within(notebook).getByRole("button", { name: "Expand “Batching”" })).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(within(notebook).getByRole("button", { name: "3 cells hidden" }));
    expect(notebook.textContent).toContain("df.head()");
  });

  it("collapsing a bigger heading hides the smaller ones under it, and the rest of its cell", async () => {
    const notebook = await openNotebook();

    await userEvent.click(within(notebook).getByRole("button", { name: "Collapse “Loading data”" }));

    expect(within(notebook).getByRole("heading", { name: "Loading data" })).toBeInTheDocument();
    expect(within(notebook).queryByRole("heading", { name: "Batching" })).not.toBeInTheDocument();
    expect(notebook.textContent).not.toContain("to load it");
    expect(within(notebook).getByRole("button", { name: "5 cells hidden" })).toBeInTheDocument();
  });
});

describe("Pictures in text cells", () => {
  it.each([
    ["from the web", "![naive](https://www.tensorflow.org/guide/images/data_performance/naive.svg)", "https://www.tensorflow.org/guide/images/data_performance/naive.svg"],
    ["attached to the cell", "![chart](attachment:chart.png)", "data:image/png;base64,iVBORw0KGgo="],
    ["first thing in its cell (as in TensorFlow's guides)", "FIRST![Data execution time plot - prefetching method](https://www.tensorflow.org/guide/images/data_performance/prefetched.svg)", "https://www.tensorflow.org/guide/images/data_performance/prefetched.svg"],
  ])("a picture %s is shown", async (_kind, written, src) => {
    notes["Guides/guide.ipynb"] = JSON.stringify({
      cells: [
        { cell_type: "markdown", metadata: {}, source: written.startsWith("FIRST") ? `${written.slice(5)}\n\nNow, as the plot shows.` : `Under the hood:\n\n${written}\n\nThe plot shows it.`, attachments: { "chart.png": { "image/png": "iVBORw0KGgo=" } } },
        { cell_type: "code", execution_count: 1, metadata: {}, source: "import tensorflow as tf", outputs: [] },
      ],
      metadata: {},
      nbformat: 4,
      nbformat_minor: 5,
    });
    const notebook = await openNotebook();

    await vi.waitFor(() => expect(notebook.querySelector(".cm-image img")).toHaveAttribute("src", src));
    expect(notebook.textContent).not.toContain("Image not found");
  });
});

describe("Finding in a notebook (⌘F)", () => {
  async function find(query: string) {
    const notebook = await openNotebook();
    await userEvent.click(notebook);
    await userEvent.keyboard("{Control>}f{/Control}");
    const bar = await screen.findByRole("search", { name: "Find" });
    await userEvent.type(within(bar).getByRole("searchbox", { name: "Find" }), query);
    return { notebook, bar };
  }

  it("⌘F opens the find bar; it finds words in the text, the code and what the code printed", async () => {
    const { bar } = await find("ready");

    expect(await within(bar).findByText("1 of 2")).toBeInTheDocument();
    await userEvent.keyboard("{Enter}");
    expect(await within(bar).findByText("2 of 2")).toBeInTheDocument();
  });

  it("going to a match scrolls to it", async () => {
    const { notebook, bar } = await find("division by zero");

    await within(bar).findByText("1 of 1");
    await vi.waitFor(() => expect(notebook.querySelector('[data-cell="6"]')!.scrollIntoView).toHaveBeenCalled());
  });

  it("a match under a collapsed heading opens it", async () => {
    const notebook = await openNotebook();
    await userEvent.click(within(notebook).getByRole("button", { name: "Collapse “Batching”" }));
    await userEvent.click(notebook);
    await userEvent.keyboard("{Control>}f{/Control}");
    const bar = await screen.findByRole("search", { name: "Find" });

    await userEvent.type(within(bar).getByRole("searchbox", { name: "Find" }), "df.head");

    expect(await within(bar).findByText("1 of 1")).toBeInTheDocument();
    await vi.waitFor(() => expect(notebook.textContent).toContain("df.head()"));
  });

  it("works straight after opening the notebook, without clicking in it first", async () => {
    await openNotebook();

    await userEvent.keyboard("{Control>}f{/Control}");

    expect(await screen.findByRole("search", { name: "Find" })).toBeInTheDocument();
  });

  it("works after clicking in an HTML output too (like a table)", async () => {
    const notebook = await openNotebook();
    const frame = notebook.querySelector("iframe")!;
    fireEvent.load(frame);

    fireEvent.keyDown(frame.contentDocument!.body, { key: "f", ctrlKey: true });

    expect(await screen.findByRole("search", { name: "Find" })).toBeInTheDocument();
  });

  describe("what's lit", () => {
    // (The test browser doesn't lay text out: each word found is somewhere.)
    const original = Range.prototype.getClientRects;
    beforeEach(() => {
      Range.prototype.getClientRects = () => [{ left: 10, top: 20, width: 30, height: 14, right: 40, bottom: 34 }] as unknown as DOMRectList;
    });
    afterEach(() => {
      Range.prototype.getClientRects = original;
    });
    const lit = (notebook: HTMLElement) => [...notebook.querySelectorAll<HTMLElement>("[data-found]")].map((mark) => mark.dataset.found);

    it("only the words found are lit, the one shown apart", async () => {
      const { notebook, bar } = await find("ready");
      await within(bar).findByText("1 of 2");

      await vi.waitFor(() => expect(lit(notebook)).toEqual(["ready", "ready"]));
      expect(notebook.querySelectorAll("[data-found][data-current]")).toHaveLength(1);
    });

    it("typing more lights only what's found now (none of what was found before stays)", async () => {
      const { notebook, bar } = await find("t");
      await vi.waitFor(() => expect(lit(notebook).length).toBeGreaterThan(2));

      await userEvent.type(within(bar).getByRole("searchbox", { name: "Find" }), "ensorflow");

      await vi.waitFor(() => expect(lit(notebook)).toEqual(["tensorflow"]));
    });

    it("still only the words found after the page is drawn again (as while scrolling)", async () => {
      const { notebook, bar } = await find("ready");
      await within(bar).findByText("1 of 2");
      await vi.waitFor(() => expect(lit(notebook)).toEqual(["ready", "ready"]));

      // (Text drawn again before what was lit, as the editor does.)
      const printed = [...notebook.querySelectorAll("pre")].find((pre) => pre.textContent === "ready\n")!;
      printed.firstChild!.textContent = "all ready\n";

      await vi.waitFor(() => expect(lit(notebook)).toEqual(["ready", "ready"]));
    });

    it("Escape takes it all away at once", async () => {
      const { notebook, bar } = await find("ready");
      await within(bar).findByText("1 of 2");
      await vi.waitFor(() => expect(lit(notebook)).toHaveLength(2));

      await userEvent.keyboard("{Escape}");

      expect(lit(notebook)).toEqual([]);
    });
  });

  it("Escape closes it", async () => {
    await find("ready");

    await userEvent.keyboard("{Escape}");

    expect(screen.queryByRole("search", { name: "Find" })).not.toBeInTheDocument();
  });
});

describe("Copying a link to a heading", () => {
  it("the link button after a heading copies a link to it, to paste in a note", async () => {
    const copied: string[] = [];
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text: string) => void copied.push(text) } });
    const notebook = await openNotebook();

    await userEvent.click(within(notebook).getByRole("button", { name: "Copy link to “Batching”" }));

    await vi.waitFor(() => expect(copied).toEqual(["Guides/guide.ipynb#Batching"]));
    expect(await screen.findByRole("status")).toHaveTextContent("Link copied");
  });
});

describe("What code printed", () => {
  const printed = (...outputs: object[]) =>
    readNotebook(
      JSON.stringify({ cells: [{ cell_type: "code", execution_count: 1, metadata: {}, source: "load()", outputs }], metadata: {}, nbformat: 4, nbformat_minor: 5 }),
    ).cells[0];
  const stream = (text: string, name = "stdout") => ({ output_type: "stream", name, text });

  it("a progress bar redrawn with backspaces shows as it ended, as in Jupyter", () => {
    const cell = printed(
      stream("Downloading data from https://example.com/train.gz\n"),
      stream(" 8192/29515 [==>.......] - ETA: 0s"),
      stream("\b".repeat(34) + "29515/29515 [==========] - 0s 0us/step\n"),
    );

    expect(cell.kind === "code" && cell.outputs).toEqual([
      { kind: "text", text: "Downloading data from https://example.com/train.gz\n29515/29515 [==========] - 0s 0us/step\n" },
    ]);
  });

  it("a line redrawn with a carriage return shows its last drawing", () => {
    const cell = printed(stream("Epoch 1: 10%\rEpoch 1: 50%\rEpoch 1: 100%\nDone\r\n"));

    expect(cell.kind === "code" && cell.outputs).toEqual([{ kind: "text", text: "Epoch 1: 100%\nDone\n" }]);
  });

  it("what's printed to errors stays apart from the rest", () => {
    const cell = printed(stream("a\n"), stream("warning\n", "stderr"), stream("b\n"));

    expect(cell.kind === "code" && cell.outputs).toEqual([
      { kind: "text", text: "a\n" },
      { kind: "text", text: "warning\n", error: true },
      { kind: "text", text: "b\n" },
    ]);
  });
});
