// Citing Zotero's papers in a Typst note, as Typst does: `@key`. Typing @ lists the papers;
// choosing one writes its key, the paper's details going in the workspace's references.bib (see
// src-tauri/tests/citations.rs), and the note gets its bibliography (once), to show them.

import { EditorView } from "@codemirror/view";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../src/api";
import App from "../src/App";
import { zoteroChanged } from "../src/editor/citations";
import { file, setUpFakeBackend, zoteroChangedOnDisk } from "./support/fake-backend";

vi.mock("../src/api");
vi.mock("../src/workspace/pdf");

let notes: Record<string, string>;

beforeEach(() => {
  setUpFakeBackend();
  // (Zotero's library is read once: each test's is read afresh.)
  zoteroChanged();
  vi.mocked(api.getLastWorkspace).mockResolvedValue({
    name: "Research",
    path: "/Research",
  });
  notes = { "Paper.typ": "As said ", "Ideas.md": "" };
  vi.mocked(api.listFiles).mockResolvedValue(Object.keys(notes).map(file));
  vi.mocked(api.readNote).mockImplementation(async (path) => notes[path]);
  vi.mocked(api.zoteroLibrary).mockResolvedValue({
    libraries: [
      {
        id: "user",
        name: "My Library",
        collections: [],
        items: [
          {
            id: "VASW2017",
            title: "Attention Is All You Need",
            authors: ["Vaswani", "Shazeer"],
            year: 2017,
            kind: "conferencePaper",
            pdf: true,
          },
          {
            id: "NOPDF",
            title: "Attention Without a PDF",
            authors: ["Someone"],
            year: 2020,
            kind: "journalArticle",
            pdf: false,
          },
          {
            id: "LONEPDF",
            title: "scan.pdf",
            authors: [],
            year: null,
            kind: "attachment",
            pdf: true,
          },
        ],
      },
    ],
  });
  vi.mocked(api.citePaper).mockImplementation(async (id) => (id === "VASW2017" ? "vaswani2017" : "someone2020"));
});

async function openNote(path = "Paper.typ") {
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: path }));
  const editor = await screen.findByRole("textbox", { name: path });
  const view = EditorView.findFromDOM(editor.closest<HTMLElement>(".cm-editor")!)!;
  act(() => {
    view.focus();
    view.dispatch({ selection: { anchor: view.state.doc.length } });
  });
  return view;
}

const text = (view: EditorView) => view.state.doc.toString();
const offered = async () =>
  within(await screen.findByRole("listbox"))
    .getAllByRole("option")
    .map((option) => option.querySelector(".cm-completionLabel")?.textContent);
/** Right after the list opens, Enter is ignored for a moment so fast typing never picks by accident. */
const listReady = async () => {
  await screen.findByRole("listbox");
  await new Promise((resolve) => setTimeout(resolve, 100));
};

describe("Typing @ in a Typst note", () => {
  it("lists Zotero's papers by their title, those without a PDF too (not PDFs on their own)", async () => {
    await openNote();

    await userEvent.keyboard("@attention");

    await vi.waitFor(async () => expect(await offered()).toEqual(expect.arrayContaining(["Attention Is All You Need", "Attention Without a PDF"])));
    expect(await offered()).not.toContain("scan.pdf");
  });

  it("or by their authors and year, shown beside", async () => {
    await openNote();

    await userEvent.keyboard("@vaswani2017");

    const option = await screen.findByRole("option", {
      name: /Attention Is All You Need/,
    });
    expect(option).toHaveTextContent("Vaswani, Shazeer 2017");
  });

  it("choosing one writes @ and its key, and the bibliography at the note's end", async () => {
    const view = await openNote();

    await userEvent.keyboard("@vaswani");
    await listReady();
    await userEvent.keyboard("{Enter}");

    await vi.waitFor(() => expect(text(view)).toBe('As said @vaswani2017\n\n#bibliography("/references.bib")\n'));
    expect(api.citePaper).toHaveBeenCalledWith("VASW2017");
    expect(view.state.selection.main.head).toBe("As said @vaswani2017".length);
  });

  it("a note with a bibliography doesn't get another", async () => {
    notes["Paper.typ"] = '#bibliography("refs.bib")\n\nAs said ';
    const view = await openNote();

    await userEvent.keyboard("@vaswani");
    await listReady();
    await userEvent.keyboard("{Enter}");

    await vi.waitFor(() => expect(text(view)).toBe('#bibliography("refs.bib")\n\nAs said @vaswani2017'));
  });

  it("leaves out papers hidden in the workspace's Library (only in hidden collections, or in a hidden library)", async () => {
    const library = (await api.zoteroLibrary())!.libraries[0];
    vi.mocked(api.zoteroLibrary).mockResolvedValue({
      libraries: [
        {
          ...library,
          collections: [
            { key: "THESIS", name: "Thesis", parent: null, items: ["VASW2017"] },
            { key: "OLD", name: "Old reading", parent: null, items: ["NOPDF", "VASW2017"] },
          ],
        },
        {
          id: "groups/7",
          name: "Lab",
          collections: [],
          items: [{ id: "groups/7/LAB1", title: "Attention in the Lab", authors: ["Lab"], year: 2021, kind: "journalArticle", pdf: false }],
        },
      ],
    });
    vi.mocked(api.getHiddenInLibrary).mockResolvedValue(["user/collections/OLD", "groups/7"]);
    await openNote();

    await userEvent.keyboard("@attention");

    await vi.waitFor(async () => expect(await offered()).toEqual(["Attention Is All You Need"]));
  });

  it("shows papers again once they're shown in the Library", async () => {
    vi.mocked(api.getHiddenInLibrary).mockResolvedValue(["user"]);
    const view = await openNote();
    await userEvent.keyboard("@attention");
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    act(() => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: "" } }));

    vi.mocked(api.getHiddenInLibrary).mockResolvedValue([]);
    await userEvent.keyboard("@attention");

    await vi.waitFor(async () => expect(await offered()).toContain("Attention Is All You Need"));
  });

  it("an email address doesn't open it", async () => {
    await openNote();

    await userEvent.keyboard("me@vaswani");
    await new Promise((resolve) => setTimeout(resolve, 150));

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("isn't in Markdown notes", async () => {
    await openNote("Ideas.md");

    await userEvent.keyboard("@vaswani");
    await new Promise((resolve) => setTimeout(resolve, 150));

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });
});

describe("The papers cited", () => {
  it("are brought up to date when Zotero changes (their keys kept)", async () => {
    await openNote();
    vi.mocked(api.updateReferences).mockClear();

    await zoteroChangedOnDisk();

    await vi.waitFor(() => expect(api.updateReferences).toHaveBeenCalled());
  });
});

const VASWANI: api.CitedPaper = {
  key: "vaswani2017",
  title: "Attention Is All You Need",
  authors: ["Ashish Vaswani", "Noam Shazeer"],
  year: 2017,
  publishedIn: "NeurIPS",
  zotero: "VASW2017",
};

describe("A citation in a Typst note", () => {
  const CITED = 'As said @vaswani2017.\n\n#bibliography("/references.bib")\n';
  const at = CITED.indexOf("@vaswani2017");
  const shownIn = (view: EditorView) => view.contentDOM.querySelector(".cm-citation");

  beforeEach(() => {
    notes["Paper.typ"] = CITED;
    vi.mocked(api.shownCitations).mockImplementation(async (note) => {
      const from = note.indexOf("@vaswani2017");
      return from < 0 ? [] : [{ from, to: from + "@vaswani2017".length, text: "[1]", papers: [VASWANI] }];
    });
  });

  it("is shown as the note's PDF writes it, like [1], while the cursor isn't on it", async () => {
    const view = await openNote();

    await vi.waitFor(() => expect(shownIn(view)).toHaveTextContent("[1]"));
    expect(api.shownCitations).toHaveBeenCalledWith(CITED);
    expect(view.contentDOM.textContent).not.toContain("@vaswani2017");
  });

  it("is shown as it's written when the cursor is on it", async () => {
    const view = await openNote();
    await vi.waitFor(() => expect(shownIn(view)).not.toBeNull());

    act(() => view.dispatch({ selection: { anchor: at + 3 } }));

    expect(shownIn(view)).toBeNull();
    expect(view.contentDOM.textContent).toContain("@vaswani2017");
  });

  it("is looked up again as the note changes", async () => {
    const view = await openNote();
    await vi.waitFor(() => expect(shownIn(view)).not.toBeNull());

    act(() => view.dispatch({ changes: { from: 0, insert: "Indeed. " } }));

    await vi.waitFor(() => expect(api.shownCitations).toHaveBeenCalledWith(`Indeed. ${CITED}`));
    expect(shownIn(view)).toHaveTextContent("[1]");
  });

  it("in a column, is numbered as in the whole note", async () => {
    notes["Paper.typ"] = `Intro.\n#columns(2)[\nAs said @vaswani2017.\n#colbreak()\nMore.\n]\n\n#bibliography("/references.bib")\n`;
    await openNote();

    const column = await screen.findByRole("textbox", { name: "Column 1" });
    const columnView = EditorView.findFromDOM(column)!;

    await vi.waitFor(() => expect(shownIn(columnView)).toHaveTextContent("[1]"));
    expect(api.shownCitations).toHaveBeenCalledWith(notes["Paper.typ"]);
    expect(columnView.contentDOM.textContent).not.toContain("@vaswani2017");
  });

  it("hovered, shows the paper's title, authors, year and where it was published", async () => {
    const view = await openNote();
    await vi.waitFor(() => expect(shownIn(view)).not.toBeNull());

    await userEvent.hover(shownIn(view)!);

    const card = await screen.findByRole("tooltip");
    expect(card).toHaveTextContent("Attention Is All You Need");
    expect(card).toHaveTextContent("Ashish Vaswani, Noam Shazeer");
    expect(card).toHaveTextContent("2017");
    expect(card).toHaveTextContent("NeurIPS");
  });

  it("a paper in Zotero can be opened from it", async () => {
    const view = await openNote();
    await vi.waitFor(() => expect(shownIn(view)).not.toBeNull());
    await userEvent.hover(shownIn(view)!);

    await userEvent.click(await within(await screen.findByRole("tooltip")).findByRole("button", { name: "Open" }));

    await vi.waitFor(() => expect(api.readZoteroPdf).toHaveBeenCalledWith("VASW2017"));
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("a paper not from Zotero (or without its PDF) can't be opened from it", async () => {
    vi.mocked(api.shownCitations).mockResolvedValue([
      { from: 8, to: 20, text: "[1]", papers: [{ ...VASWANI, zotero: null }] },
    ]);
    const view = await openNote();
    await vi.waitFor(() => expect(shownIn(view)).not.toBeNull());

    await userEvent.hover(shownIn(view)!);

    const card = await screen.findByRole("tooltip");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(within(card).queryByRole("button", { name: "Open" })).not.toBeInTheDocument();
  });

  it("the card goes when the mouse leaves", async () => {
    const view = await openNote();
    await vi.waitFor(() => expect(shownIn(view)).not.toBeNull());
    await userEvent.hover(shownIn(view)!);
    await screen.findByRole("tooltip");

    await userEvent.unhover(shownIn(view)!);

    await vi.waitFor(() => expect(screen.queryByRole("tooltip")).not.toBeInTheDocument());
  });

  it("isn't changed in Markdown notes", async () => {
    notes["Ideas.md"] = "As said @vaswani2017.";
    await openNote("Ideas.md");
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(api.shownCitations).not.toHaveBeenCalled();
  });
});
