import { EditorView } from "@codemirror/view";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../src/api";
import App from "../src/App";
import { chooseInMenu, file, folder, setUpFakeBackend } from "./support/fake-backend";

vi.mock("../src/api");

const researchNotes: api.Workspace = { name: "Research Notes", path: "/Users/me/Research Notes" };

let notes: Record<string, string>;

/** An A4 page's size, as the backend says it. */
const a4 = (): api.PagePicture => ({ width: 595, height: 842 });
/** A note drawn as pages: each drawing has a number of its own (its pages' pictures are asked by it). */
let drawings = 0;
const drawnAs = (...pages: api.PagePicture[]): api.DrawnPages => ({ drawing: ++drawings, pages });

beforeEach(() => {
  setUpFakeBackend();
  vi.mocked(api.getLastWorkspace).mockResolvedValue(researchNotes);
  notes = { "Paper.typ": "= Attention\nA study.", "Todo.md": "# Todo" };
  vi.mocked(api.listFiles).mockResolvedValue([file("Paper.typ"), file("Todo.md")]);
  vi.mocked(api.readNote).mockImplementation(async (path) => notes[path]);
  vi.mocked(api.renderPages).mockImplementation(async () => drawnAs(a4()));
});

async function openNote(name: string) {
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name }));
  return screen.findByRole("textbox", { name });
}

/** Right-clicks a tab, and returns its menu. */
async function tabMenu(name: string) {
  fireEvent.contextMenu(screen.getByRole("tab", { name }), { clientX: 120, clientY: 40 });
  return screen.findByRole("menu", { name });
}
/** Shows (or hides) the pages from the note's tab's right-click menu. */
async function togglePagesFromTab(name = "Paper") {
  const menu = await tabMenu(name);
  await userEvent.click(within(menu).getByRole("menuitem", { name: /^(Show|Hide) Preview$/ }));
}
const pageView = () => screen.queryByRole("region", { name: "Pages" });
const findPages = () => within(screen.getByRole("region", { name: "Pages" })).findAllByRole("img");

describe("The page view", () => {
  it("is hidden at first: the note is only shown in the editor", async () => {
    await openNote("Paper.typ");

    expect(pageView()).not.toBeInTheDocument();
  });

  it("right-clicking a Typst note's tab offers Show Preview: the note is shown as pages next to the editor", async () => {
    const editor = await openNote("Paper.typ");

    await userEvent.click(within(await tabMenu("Paper")).getByRole("menuitem", { name: "Show Preview" }));

    expect(await findPages()).toHaveLength(1);
    expect(api.renderPages).toHaveBeenCalledWith("= Attention\nA study.", expect.any(String));
    expect(editor).toBeInTheDocument();
  });

  it("while the pages are first drawn, it says so (rather than being blank)", async () => {
    let drawn: (pages: api.DrawnPages) => void = () => {};
    vi.mocked(api.renderPages).mockImplementation(() => new Promise((resolve) => (drawn = resolve)));
    await openNote("Paper.typ");

    await togglePagesFromTab();

    expect(await within(pageView()!).findByRole("status")).toHaveTextContent("Drawing the pages…");
    act(() => drawn(drawnAs(a4())));
    await findPages();
    expect(within(pageView()!).queryByRole("status")).not.toBeInTheDocument();
  });

  it("while they're shown, the tab's menu offers Hide Preview", async () => {
    await openNote("Paper.typ");
    await togglePagesFromTab();
    await findPages();

    await userEvent.click(within(await tabMenu("Paper")).getByRole("menuitem", { name: "Hide Preview" }));

    expect(pageView()).not.toBeInTheDocument();
  });

  it("a Markdown note's tab doesn't offer pages", async () => {
    await openNote("Todo.md");

    fireEvent.contextMenu(screen.getByRole("tab", { name: "Todo" }), { clientX: 120, clientY: 40 });

    expect(within(await screen.findByRole("menu")).queryByRole("menuitem", { name: "Show Preview" })).not.toBeInTheDocument();
  });

  it("the command palette shows and hides them too", async () => {
    await openNote("Paper.typ");

    await chooseInMenu("View › Command Palette…");
    await userEvent.keyboard("Show Preview{Enter}");

    expect(await findPages()).toHaveLength(1);
  });

  it("View › Show Preview shows and hides them too", async () => {
    await openNote("Paper.typ");

    await chooseInMenu("View › Show Preview");
    expect(await findPages()).toHaveLength(1);

    await chooseInMenu("View › Show Preview");
    expect(pageView()).not.toBeInTheDocument();
  });

  it("shows every page of the note, in order", async () => {
    vi.mocked(api.renderPages).mockImplementation(async () => drawnAs(a4(), a4(), a4()));
    await openNote("Paper.typ");

    await togglePagesFromTab();

    const pages = await findPages();
    expect(pages.map((page) => page.getAttribute("aria-label"))).toEqual(["Page 1", "Page 2", "Page 3"]);
  });

  it("is remembered for the workspace", async () => {
    await openNote("Paper.typ");

    await togglePagesFromTab();

    expect(api.saveShowPages).toHaveBeenCalledWith(true);
  });

  it("is shown straight away when it was left on last time", async () => {
    vi.mocked(api.getShowPages).mockResolvedValue(true);

    await openNote("Paper.typ");

    expect(await findPages()).toHaveLength(1);
  });

  it("stays empty until a note is open", async () => {
    vi.mocked(api.getShowPages).mockResolvedValue(true);
    render(<App />);
    await screen.findByRole("heading", { name: "Research Notes", hidden: true });

    expect(pageView()).not.toBeInTheDocument();
    expect(api.renderPages).not.toHaveBeenCalled();
  });

  it("updates the pages as you type", async () => {
    vi.mocked(api.getShowPages).mockResolvedValue(true);
    const editor = await openNote("Paper.typ");
    await findPages();

    await userEvent.click(editor);
    await userEvent.keyboard("New ");

    await vi.waitFor(() =>
      expect(api.renderPages).toHaveBeenLastCalledWith(expect.stringContaining("New "), expect.any(String)),
    );
  });

  it("clicking on a page puts the cursor at that spot in the text", async () => {
    vi.mocked(api.getShowPages).mockResolvedValue(true);
    vi.mocked(api.pagePosition).mockResolvedValue(14);
    const editor = await openNote("Paper.typ");
    const [page] = await findPages();
    // The page is drawn at 595 × 842 pixels here, so pixels and points are the same.
    page.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 595, height: 842, right: 595, bottom: 842 }) as DOMRect;

    fireEvent.click(page, { clientX: 100, clientY: 80 });

    expect(api.pagePosition).toHaveBeenCalledWith(0, expect.closeTo(100), expect.closeTo(80));
    await vi.waitFor(() => expect(EditorView.findFromDOM(editor)!.state.selection.main.head).toBe(14));
    expect(editor).toHaveFocus();
  });

  it("when the note has a mistake, keeps the last pages and says what's wrong", async () => {
    vi.mocked(api.getShowPages).mockResolvedValue(true);
    const editor = await openNote("Paper.typ");
    await findPages();
    vi.mocked(api.renderPages).mockRejectedValue("Line 1: Unknown variable: alpah.");

    await userEvent.click(editor);
    await userEvent.keyboard("$alpah$");

    const pages = screen.getByRole("region", { name: "Pages" });
    expect(await within(pages).findByRole("alert")).toHaveTextContent(
      "Line 1: Unknown variable: alpah.",
    );
    expect(within(pages).getAllByRole("img")).toHaveLength(1);
  });

  it("Markdown notes have no pages: the preview isn't shown beside them, even left on", async () => {
    vi.mocked(api.getShowPages).mockResolvedValue(true);

    await openNote("Todo.md");

    expect(pageView()).not.toBeInTheDocument();
    expect(screen.queryByRole("separator", { name: "Resize the note and its pages" })).not.toBeInTheDocument();
    expect(api.renderPages).not.toHaveBeenCalled();
  });

  it("left on, it's shown again when going from a Markdown note to a Typst one", async () => {
    vi.mocked(api.getShowPages).mockResolvedValue(true);
    await openNote("Todo.md");

    await userEvent.click(screen.getByRole("button", { name: "Paper.typ" }));

    expect(await findPages()).toHaveLength(1);
  });

  it("in a Markdown note, the command palette doesn't offer it", async () => {
    await openNote("Todo.md");

    await chooseInMenu("View › Command Palette…");
    await userEvent.keyboard("Preview");

    expect(screen.queryByText(/(Show|Hide) Preview/)).not.toBeInTheDocument();
  });

  it("in a Markdown note, View › Show Preview changes nothing (it would be unseen)", async () => {
    await openNote("Todo.md");

    await chooseInMenu("View › Show Preview");

    expect(api.saveShowPages).not.toHaveBeenCalled();
  });
});

// Exporting a Typst note as a PDF: the same pages as the page view, saved where you choose.
describe("Exporting a PDF", () => {
  const exported = "/Users/me/Exports/Paper.pdf";

  it("File › Export as PDF… asks where to save it, starting beside the note with its name", async () => {
    await openNote("Paper.typ");

    await chooseInMenu("File › Export as PDF…");

    await vi.waitFor(() => expect(api.pickPdfDestination).toHaveBeenCalledWith("/Users/me/Research Notes/Paper.pdf"));
  });

  it("saves the note's pages there as a PDF, and says so", async () => {
    vi.mocked(api.pickPdfDestination).mockResolvedValue(exported);
    await openNote("Paper.typ");

    await chooseInMenu("File › Export as PDF…");

    await vi.waitFor(() => expect(api.exportPdf).toHaveBeenCalledWith("= Attention\nA study.", "Paper.typ", exported));
    expect(await screen.findByRole("status")).toHaveTextContent("Exported “Paper.pdf”.");
  });

  it("a note in a folder starts in that folder", async () => {
    notes["Papers/Attention.typ"] = "= Attention";
    vi.mocked(api.listFiles).mockResolvedValue([folder("Papers", [file("Papers/Attention.typ")])]);
    render(<App />);
    await userEvent.click(await screen.findByRole("button", { name: "Papers" }));
    await userEvent.click(await screen.findByRole("button", { name: "Attention.typ" }));
    await screen.findByRole("textbox", { name: "Attention.typ" });

    await chooseInMenu("File › Export as PDF…");

    await vi.waitFor(() =>
      expect(api.pickPdfDestination).toHaveBeenCalledWith("/Users/me/Research Notes/Papers/Attention.pdf"),
    );
  });

  it("exports what's typed, even before it's saved", async () => {
    vi.mocked(api.pickPdfDestination).mockResolvedValue(exported);
    vi.mocked(api.saveNote).mockImplementation(async (path, text) => {
      notes[path] = text;
    });
    const editor = await openNote("Paper.typ");
    await userEvent.click(editor);
    await userEvent.keyboard("New ");

    await chooseInMenu("File › Export as PDF…");

    await vi.waitFor(() => expect(api.exportPdf).toHaveBeenCalledWith(expect.stringContaining("New "), "Paper.typ", exported));
  });

  it("cancelling the Save dialog exports nothing", async () => {
    await openNote("Paper.typ");

    await chooseInMenu("File › Export as PDF…");

    await vi.waitFor(() => expect(api.pickPdfDestination).toHaveBeenCalled());
    expect(api.exportPdf).not.toHaveBeenCalled();
  });

  it("a note with a mistake isn't exported: the mistake is explained", async () => {
    vi.mocked(api.pickPdfDestination).mockResolvedValue(exported);
    vi.mocked(api.exportPdf).mockRejectedValue("Line 2: Unknown variable: unknown.");
    await openNote("Paper.typ");

    await chooseInMenu("File › Export as PDF…");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't export “Paper.typ”: Line 2: Unknown variable: unknown.",
    );
  });

  it("Markdown notes can't be exported: it says so", async () => {
    await openNote("Todo.md");

    await chooseInMenu("File › Export as PDF…");

    expect(await screen.findByRole("alert")).toHaveTextContent("Only Typst notes can be exported as PDFs.");
    expect(api.pickPdfDestination).not.toHaveBeenCalled();
  });

  it("with no note open, it says to open one", async () => {
    render(<App />);
    await screen.findByRole("button", { name: "Paper.typ" });

    await chooseInMenu("File › Export as PDF…");

    expect(await screen.findByRole("alert")).toHaveTextContent("Open a Typst note to export it as a PDF.");
  });

  it("the page view's Export as PDF button does the same", async () => {
    vi.mocked(api.pickPdfDestination).mockResolvedValue(exported);
    await openNote("Paper.typ");
    await togglePagesFromTab();

    await userEvent.click(await screen.findByRole("button", { name: "Export as PDF" }));

    await vi.waitFor(() => expect(api.exportPdf).toHaveBeenCalledWith("= Attention\nA study.", "Paper.typ", exported));
  });

  it("is in the command palette too", async () => {
    vi.mocked(api.pickPdfDestination).mockResolvedValue(exported);
    await openNote("Paper.typ");

    await chooseInMenu("View › Command Palette…");
    await userEvent.keyboard("Export as PDF{Enter}");

    await vi.waitFor(() => expect(api.exportPdf).toHaveBeenCalledWith("= Attention\nA study.", "Paper.typ", exported));
  });
});

describe("Scrolling together", () => {
  // Two A4 pages; the note's text "Second" is at the top of the second page.
  const text = "= Attention\nA study.\n#pagebreak()\nSecond page.";
  const PAGE = 842;
  beforeEach(() => {
    notes["Paper.typ"] = text;
    vi.mocked(api.renderPages).mockImplementation(async () => drawnAs(a4(), a4()));
    vi.mocked(api.pagePlaces).mockResolvedValue([
      { offset: 0, page: 0, y: 0 },
      { offset: text.indexOf("Second"), page: 1, y: 0 },
    ]);
  });

  /** Opens the note with its pages, laid out: pages 842 tall, 20 apart; the editor's lines 20 tall, a line per 10 characters. */
  async function openWithPages() {
    await openNote("Paper.typ");
    await userEvent.click(within(await tabMenu("Paper")).getByRole("menuitem", { name: "Show Preview" }));
    const region = await screen.findByRole("region", { name: "Pages" });
    await within(region).findByRole("img", { name: "Page 2" });
    // (What scrolls: the pages, below their toolbar.)
    const pagesPane = region.querySelector<HTMLElement>("[data-pages-scroller]")!;
    const images = within(pagesPane).getAllByRole("img");
    images.forEach((image, i) =>
      vi.spyOn(image, "getBoundingClientRect").mockImplementation(() => {
        const top = 24 + i * (PAGE + 20) - pagesPane.scrollTop;
        return { top, bottom: top + PAGE, height: PAGE, left: 0, right: 595, width: 595 } as DOMRect;
      }),
    );
    vi.spyOn(pagesPane, "getBoundingClientRect").mockReturnValue({ top: 0, bottom: 600, height: 600, left: 0, right: 600, width: 600 } as DOMRect);
    const editor = EditorView.findFromDOM(screen.getByRole("textbox", { name: "Paper.typ" }).closest<HTMLElement>(".cm-editor")!)!;
    const column = editor.dom.closest<HTMLElement>(".note-column")!;
    vi.spyOn(editor, "lineBlockAt").mockImplementation((pos: number) => ({ from: pos, to: pos, top: pos * 2, height: 20, bottom: pos * 2 + 20 }) as never);
    vi.spyOn(editor, "lineBlockAtHeight").mockImplementation((height: number) => ({ from: Math.round(height / 2), to: Math.round(height / 2), top: height, height: 20, bottom: height + 20 }) as never);
    await vi.waitFor(() => expect(api.pagePlaces).toHaveBeenCalled());
    return { pagesPane, column };
  }

  it("scrolling the note scrolls the pages to the same place", async () => {
    const { pagesPane, column } = await openWithPages();

    // The note scrolled to "Second": the pages go to the second page's top.
    column.scrollTop = text.indexOf("Second") * 2;
    fireEvent.scroll(column);

    await vi.waitFor(() => expect(pagesPane.scrollTop).toBe(PAGE + 20));
  });

  it("the side that follows glides there, rather than jumping", async () => {
    const { pagesPane, column } = await openWithPages();
    const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));

    column.scrollTop = text.indexOf("Second") * 2;
    fireEvent.scroll(column);
    await frame();
    await frame();

    expect(pagesPane.scrollTop).toBeGreaterThan(0);
    expect(pagesPane.scrollTop).toBeLessThan(PAGE + 20);
    await vi.waitFor(() => expect(pagesPane.scrollTop).toBe(PAGE + 20));
  });

  it("scrolling the pages scrolls the note to the same place", async () => {
    const { pagesPane, column } = await openWithPages();

    pagesPane.scrollTop = PAGE + 20;
    fireEvent.scroll(pagesPane);

    await vi.waitFor(() => expect(column.scrollTop).toBe(text.indexOf("Second") * 2));
  });

  it("the sharper pieces drawn over a page (zoomed in) aren't taken for pages", async () => {
    const { pagesPane, column } = await openWithPages();
    const piece = document.createElement("img");
    piece.setAttribute("data-page-piece", "");
    within(pagesPane).getByRole("img", { name: "Page 1" }).after(piece);

    column.scrollTop = text.indexOf("Second") * 2;
    fireEvent.scroll(column);

    await vi.waitFor(() => expect(pagesPane.scrollTop).toBe(PAGE + 20));
  });

  it("the switch turns it off, and on again", async () => {
    const { pagesPane, column } = await openWithPages();
    const toggle = within(screen.getByRole("region", { name: "Pages" })).getByRole("button", { name: "Sync scrolling" });
    expect(toggle).toHaveAttribute("aria-pressed", "true");

    await userEvent.click(toggle);
    column.scrollTop = text.indexOf("Second") * 2;
    fireEvent.scroll(column);

    expect(toggle).toHaveAttribute("aria-pressed", "false");
    await new Promise((done) => setTimeout(done, 50));
    expect(pagesPane.scrollTop).toBe(0);

    await userEvent.click(toggle);
    await vi.waitFor(() => expect(pagesPane.scrollTop).toBe(PAGE + 20));
  });
});

describe("Zooming the pages", () => {
  /** A4's width at 100%, in CSS pixels. */
  const A4 = (595 * 4) / 3;

  async function pagesShown() {
    await openNote("Paper.typ");
    await togglePagesFromTab();
    await findPages();
    return screen.getByRole("region", { name: "Pages" });
  }

  it("the pages' toolbar zooms in and out, and says how big they are", async () => {
    const pages = await pagesShown();

    expect(within(pages).getByText("100%")).toBeInTheDocument();
    await userEvent.click(within(pages).getByRole("button", { name: "Zoom in" }));

    expect(within(pages).getByText("125%")).toBeInTheDocument();
    expect(within(pages).getByRole("img", { name: "Page 1" })).toHaveStyle({ width: `${A4 * 1.25}px` });
    await userEvent.click(within(pages).getByRole("button", { name: "Zoom out" }));
    await userEvent.click(within(pages).getByRole("button", { name: "Zoom out" }));
    expect(within(pages).getByText("75%")).toBeInTheDocument();
  });

  it("pinching (or ⌘/Ctrl and scrolling) zooms them too", async () => {
    const pages = await pagesShown();

    fireEvent.wheel(pages.querySelector("[data-pages-scroller]")!, { deltaY: -100, ctrlKey: true, clientX: 100, clientY: 100 });

    expect(await within(pages).findByText("125%")).toBeInTheDocument();
    const page = within(pages).getByRole("img", { name: "Page 1" });
    expect(page).toHaveStyle({ width: `${A4 * 1.25}px` });
    // (Images are held to their box's width by the app's base styles, which the test browser
    // doesn't have: a page isn't, or zooming in would fit it back to the pane.)
    expect(page).toHaveClass("max-w-none");
  });

  it("while pinching, the pages are stretched as they're shown (not drawn again at each step)", async () => {
    const pages = await pagesShown();
    const scroller = pages.querySelector<HTMLElement>("[data-pages-scroller]")!;
    const content = scroller.firstElementChild as HTMLElement;

    fireEvent.wheel(scroller, { deltaY: -100, ctrlKey: true, clientX: 100, clientY: 100 });

    expect(content.style.willChange).toBe("transform");
    expect(await within(pages).findByText("125%")).toBeInTheDocument();
    expect(content.style.willChange).toBe("");
  });

  it("what's under the pointer when the pinch ends stays under it, even if the pointer moved while pinching", async () => {
    const pages = await pagesShown();
    await userEvent.click(within(pages).getByRole("button", { name: "Zoom in" }));
    const scroller = pages.querySelector<HTMLElement>("[data-pages-scroller]")!;
    scroller.scrollLeft = 0;
    scroller.scrollTop = 0;
    // (The page at the pane's top left, as big as it's shown.)
    const page = within(pages).getByRole("img", { name: "Page 1" });
    vi.spyOn(page, "getBoundingClientRect").mockImplementation(() => {
      const width = parseFloat(page.style.width);
      return { left: 0, top: 0, width, height: (width * 842) / 595, right: width, bottom: (width * 842) / 595 } as DOMRect;
    });

    fireEvent.wheel(scroller, { deltaY: -100, ctrlKey: true, clientX: 100, clientY: 100 });
    fireEvent.wheel(scroller, { deltaY: -100, ctrlKey: true, clientX: 300, clientY: 400 });
    expect(await within(pages).findByText("195%")).toBeInTheDocument();

    // (The point at 300, 400 on the page, 1.25 × 1.5625 bigger now, scrolled back under the pointer.)
    const bigger = 1.95 / 1.25;
    expect(scroller.scrollLeft).toBeCloseTo(300 * bigger - 300, 0);
    expect(scroller.scrollTop).toBeCloseTo(400 * bigger - 400, 0);
  });

  it("in Safari, the wheel events a pinch sends too don't end it early (the zoom would jump)", async () => {
    const pages = await pagesShown();
    const scroller = pages.querySelector<HTMLElement>("[data-pages-scroller]")!;
    const gesture = (type: string, scale: number) => {
      const event = new Event(type, { cancelable: true });
      Object.assign(event, { scale, clientX: 100, clientY: 100 });
      fireEvent(scroller, event);
    };

    gesture("gesturestart", 1);
    fireEvent.wheel(scroller, { deltaY: -10, ctrlKey: true, clientX: 100, clientY: 100 });
    await new Promise((done) => setTimeout(done, 250));
    gesture("gesturechange", 1.5);
    gesture("gestureend", 1.5);

    expect(await within(pages).findByText("150%")).toBeInTheDocument();
  });

  it("each page is drawn on a canvas: its pixels stay on the graphics card while it's stretched and moved (a picture's would be decoded again, and blank meanwhile)", async () => {
    const pages = await pagesShown();

    const page = within(pages).getByRole("img", { name: "Page 1" });
    expect(page.tagName).toBe("CANVAS");
    await vi.waitFor(() => expect(page).toHaveAttribute("data-picture"));
  });

  it("each page is a layer of its own for the graphics card: zooming and scrolling move and stretch it, never paint it again", async () => {
    const pages = await pagesShown();
    const page = within(pages).getByRole("img", { name: "Page 1" });

    expect(page.style.willChange).toBe("transform");
    // (A picture with a background or a shadow is painted, rather than handed to the graphics card as it is.)
    expect(page.className).not.toMatch(/\bbg-|shadow/);
    expect(page.parentElement).toHaveClass("bg-white");
  });

  it("each page is a picture Typst draws at the size it's shown", async () => {
    const pages = await pagesShown();

    // (Points to CSS pixels: 4 / 3, at 100%.)
    await vi.waitFor(() => expect(api.pagePicture).toHaveBeenCalledWith(drawings, 0, 4 / 3));
    await vi.waitFor(() => expect(within(pages).getByRole("img", { name: "Page 1" })).toHaveAttribute("data-picture"));
  });

  it("zooming stretches the page's picture at once, and has it drawn sharp at the new size a moment later", async () => {
    const pages = await pagesShown();
    await vi.waitFor(() => expect(within(pages).getByRole("img", { name: "Page 1" })).toHaveAttribute("data-picture"));
    const before = within(pages).getByRole("img", { name: "Page 1" }).getAttribute("data-picture");
    vi.mocked(api.pagePicture).mockClear();

    await userEvent.click(within(pages).getByRole("button", { name: "Zoom in" }));

    expect(within(pages).getByRole("img", { name: "Page 1" }).getAttribute("data-picture")).toBe(before);
    await vi.waitFor(() => expect(api.pagePicture).toHaveBeenCalledWith(drawings, 0, (4 / 3) * 1.25));
  });

  it("zooming several times quickly has the page drawn once, at the last zoom", async () => {
    const pages = await pagesShown();
    await vi.waitFor(() => expect(api.pagePicture).toHaveBeenCalled());
    vi.mocked(api.pagePicture).mockClear();

    await userEvent.click(within(pages).getByRole("button", { name: "Zoom in" }));
    await userEvent.click(within(pages).getByRole("button", { name: "Zoom in" }));

    await vi.waitFor(() => expect(api.pagePicture).toHaveBeenCalledWith(drawings, 0, (4 / 3) * 1.5));
    expect(api.pagePicture).toHaveBeenCalledTimes(1);
  });

  it("while it's drawn again after typing, the pages stay shown as they were until the new pictures come", async () => {
    const pages = await pagesShown();
    await vi.waitFor(() => expect(within(pages).getByRole("img", { name: "Page 1" })).toHaveAttribute("data-picture"));
    const before = within(pages).getByRole("img", { name: "Page 1" }).getAttribute("data-picture");
    let pictured: (bytes: ArrayBuffer) => void = () => {};
    vi.mocked(api.pagePicture).mockClear();
    vi.mocked(api.pagePicture).mockImplementation(() => new Promise((resolve) => (pictured = resolve)));
    const drawnBefore = drawings;

    const editor = EditorView.findFromDOM(screen.getByRole("textbox", { name: "Paper.typ" }).closest<HTMLElement>(".cm-editor")!)!;
    act(() => editor.dispatch({ changes: { from: editor.state.doc.length, insert: " More." } }));
    await vi.waitFor(() => expect(api.pagePicture).toHaveBeenCalledWith(drawnBefore + 1, 0, expect.any(Number)));

    expect(within(pages).getByRole("img", { name: "Page 1" }).getAttribute("data-picture")).toBe(before);
    await act(async () => pictured(new Uint8Array([1, 2, 3]).buffer));
    await vi.waitFor(() => expect(within(pages).getByRole("img", { name: "Page 1" }).getAttribute("data-picture")).not.toBe(before));
  });

  describe("zoomed in past what a whole page's picture can hold sharp (it would be huge, and slow to draw)", () => {
    /** The most pixels per point a whole A4 page is drawn at (4 million pixels). */
    const most = Math.sqrt(4_000_000 / (595 * 842));
    /** At 300%: points to the screen's pixels (4 / 3 × 3), and a piece's side in points (1024 pixels). */
    const sharp = 4;
    const side = 1024 / sharp;

    /** Zooms to 300%, with the pane 600 pixels square and the page's top left at its top left. */
    async function zoomedIn() {
      const pages = await pagesShown();
      const scroller = pages.querySelector<HTMLElement>("[data-pages-scroller]")!;
      vi.spyOn(scroller, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 600, height: 600, right: 600, bottom: 600 } as DOMRect);
      const page = within(pages).getByRole("img", { name: "Page 1" });
      const at = { top: 0 };
      vi.spyOn(page, "getBoundingClientRect").mockImplementation(() => {
        const width = A4 * 3, height = ((842 * 4) / 3) * 3;
        return { left: 0, top: at.top, width, height, right: width, bottom: at.top + height } as DOMRect;
      });
      for (let i = 0; i < 4; i++) await userEvent.click(within(pages).getByRole("button", { name: "Zoom in" }));
      expect(within(pages).getByText("300%")).toBeInTheDocument();
      /** Scrolls the pages down by some pixels. */
      const scrollBy = (pixels: number) => {
        at.top -= pixels;
        fireEvent.scroll(scroller);
      };
      return { pages, scrollBy };
    }

    it("the part of the page in view is drawn sharp, in pieces over the page", async () => {
      const { pages } = await zoomedIn();

      await vi.waitFor(() => expect(api.pagePiece).toHaveBeenCalledWith(drawings, 0, sharp, 0, 0, side, side));
      await vi.waitFor(() => expect(pages.querySelector("[data-page-piece]")).toHaveAttribute("data-picture"));
      expect(pages.querySelector("[data-page-piece]")).toHaveStyle({ left: "0%", top: "0%", width: `${(side / 595) * 100}%` });
    });

    it("the whole page isn't drawn that big: only as big as it can be quickly", async () => {
      await zoomedIn();

      await vi.waitFor(() => expect(api.pagePiece).toHaveBeenCalled());
      await vi.waitFor(() => expect(api.pagePicture).toHaveBeenCalledWith(drawings, 0, most));
      expect(vi.mocked(api.pagePicture).mock.calls.every(([, , scale]) => scale <= most)).toBe(true);
    });

    it("pieces out of view aren't drawn", async () => {
      await zoomedIn();
      await vi.waitFor(() => expect(api.pagePiece).toHaveBeenCalled());
      await new Promise((done) => setTimeout(done, 50));

      expect(api.pagePiece).toHaveBeenCalledTimes(1);
    });

    it("scrolling to another part of the page draws the pieces there", async () => {
      const { scrollBy } = await zoomedIn();
      await vi.waitFor(() => expect(api.pagePiece).toHaveBeenCalled());

      // (Down 1100 pixels: 275 points, in the second row of pieces.)
      scrollBy(1100);

      await vi.waitFor(() => expect(api.pagePiece).toHaveBeenCalledWith(drawings, 0, sharp, 0, side, side, side));
    });

    it("zoomed back out, the pieces go (the page's picture is sharp enough again)", async () => {
      const { pages } = await zoomedIn();
      await vi.waitFor(() => expect(pages.querySelector("[data-page-piece]")).not.toBeNull());

      await userEvent.click(within(pages).getByRole("button", { name: "Fit width" }));

      await vi.waitFor(() => expect(pages.querySelector("[data-page-piece]")).toBeNull());
    });
  });

  it("the zoom buttons glide to the new size, rather than jumping", async () => {
    const pages = await pagesShown();
    const content = pages.querySelector<HTMLElement>("[data-pages-scroller]")!.firstElementChild as HTMLElement;
    const animate = vi.fn();
    content.animate = animate;

    await userEvent.click(within(pages).getByRole("button", { name: "Zoom in" }));

    // (Shown at 125% at once, and stretched from how big it was, 100%.)
    expect(animate).toHaveBeenCalledWith([{ transform: "scale(0.8)" }, { transform: "scale(1)" }], expect.objectContaining({ duration: expect.any(Number) }));
  });

  it("a pinch's end doesn't glide: the pages are already shown at that size", async () => {
    const pages = await pagesShown();
    const content = pages.querySelector<HTMLElement>("[data-pages-scroller]")!.firstElementChild as HTMLElement;
    const animate = vi.fn();
    content.animate = animate;

    fireEvent.wheel(pages.querySelector("[data-pages-scroller]")!, { deltaY: -100, ctrlKey: true, clientX: 100, clientY: 100 });

    expect(await within(pages).findByText("125%")).toBeInTheDocument();
    expect(animate).not.toHaveBeenCalled();
  });

  it("pages far from the view aren't drawn, and let go of their pictures (each holds its pixels on the graphics card)", async () => {
    vi.mocked(api.renderPages).mockImplementation(async () => drawnAs(a4(), a4()));
    const pages = await pagesShown();
    const scroller = pages.querySelector<HTMLElement>("[data-pages-scroller]")!;
    vi.spyOn(scroller, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 600, height: 600, right: 600, bottom: 600 } as DOMRect);
    const second = within(pages).getByRole("img", { name: "Page 2" });
    const at = { top: 700 };
    vi.spyOn(second, "getBoundingClientRect").mockImplementation(() => ({ left: 0, top: at.top, width: 600, height: 850, right: 600, bottom: at.top + 850 }) as DOMRect);
    await vi.waitFor(() => expect(second).toHaveAttribute("data-picture"));

    // (Scrolled far down: the second page far above the view.)
    vi.mocked(api.pagePicture).mockClear();
    at.top = -5000;
    fireEvent.scroll(scroller);
    await vi.waitFor(() => expect(second).not.toHaveAttribute("data-picture"));
    fireEvent.scroll(scroller);
    await new Promise((done) => setTimeout(done, 50));

    expect(api.pagePicture).not.toHaveBeenCalledWith(drawings, 1, expect.any(Number));
  });

  it("fit width goes back to fitting the pane", async () => {
    const pages = await pagesShown();
    const fit = within(pages).getByRole("button", { name: "Fit width" });
    expect(fit).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(within(pages).getByRole("button", { name: "Zoom in" }));
    expect(fit).toHaveAttribute("aria-pressed", "false");

    await userEvent.click(fit);

    expect(fit).toHaveAttribute("aria-pressed", "true");
    expect(within(pages).getByText("100%")).toBeInTheDocument();
  });

  it("the zoom stays as the pages are drawn again while typing", async () => {
    const pages = await pagesShown();
    await userEvent.click(within(pages).getByRole("button", { name: "Zoom in" }));
    vi.mocked(api.renderPages).mockClear();

    const editor = EditorView.findFromDOM(screen.getByRole("textbox", { name: "Paper.typ" }).closest<HTMLElement>(".cm-editor")!)!;
    act(() => editor.dispatch({ changes: { from: editor.state.doc.length, insert: " More." } }));
    await vi.waitFor(() => expect(api.renderPages).toHaveBeenCalled());

    expect(within(pages).getByText("125%")).toBeInTheDocument();
  });
});

describe("Resizing the note and its pages", () => {
  const SHARE_KEY = "marginalia.pagesShare";
  beforeEach(() => {
    try {
      localStorage.removeItem(SHARE_KEY);
    } catch {
      // (No storage: nothing remembered.)
    }
  });

  async function shown() {
    await openNote("Paper.typ");
    await togglePagesFromTab();
    await findPages();
    const divider = screen.getByRole("separator", { name: "Resize the note and its pages" });
    vi.spyOn(divider.parentElement!, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 1000, height: 600, right: 1000, bottom: 600 } as DOMRect);
    const [note, pages] = [divider.previousElementSibling as HTMLElement, divider.nextElementSibling as HTMLElement];
    return { divider, note, pages };
  }

  it("the line between the note and its pages can be dragged", async () => {
    const { divider, note, pages } = await shown();
    expect(Number(note.style.flexGrow)).toBeCloseTo(0.5);

    fireEvent.pointerDown(divider, { clientX: 500, button: 0 });
    fireEvent.pointerMove(window, { clientX: 300 });
    fireEvent.pointerUp(window);

    expect(Number(note.style.flexGrow)).toBeCloseTo(0.3);
    expect(Number(pages.style.flexGrow)).toBeCloseTo(0.7);
  });

  it("each keeps some room", async () => {
    const { divider, note } = await shown();

    fireEvent.pointerDown(divider, { clientX: 500, button: 0 });
    fireEvent.pointerMove(window, { clientX: 5 });
    fireEvent.pointerUp(window);

    expect(Number(note.style.flexGrow)).toBeCloseTo(0.2);
  });

  it("the arrow keys move it, and a double-click puts it back in the middle", async () => {
    const { divider, note } = await shown();

    divider.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(Number(note.style.flexGrow)).toBeCloseTo(0.55);
    expect(divider).toHaveAttribute("aria-valuenow", "55");

    await userEvent.dblClick(divider);
    expect(Number(note.style.flexGrow)).toBeCloseTo(0.5);
  });

  it("where it is is remembered", async () => {
    const { divider } = await shown();
    divider.focus();
    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
    cleanup();

    const again = await shown();

    expect(Number(again.note.style.flexGrow)).toBeCloseTo(0.4);
  });
});

describe("The code view's width", () => {
  it("is wider than the note's (it's code), but not the whole pane", async () => {
    await openNote("Paper.typ");
    const column = () => screen.getByRole("textbox", { name: "Paper.typ" }).closest(".note-column")!.firstElementChild!;
    expect(column()).toHaveClass("max-w-[44rem]");

    await userEvent.click(within(await tabMenu("Paper")).getByRole("menuitem", { name: "Show Code" }));

    await vi.waitFor(() => expect(column()).toHaveClass("max-w-[60rem]"));
  });
});

describe("Closing the preview", () => {
  it("the preview's toolbar has a button to close it", async () => {
    await openNote("Paper.typ");
    await togglePagesFromTab();
    await findPages();

    await userEvent.click(within(screen.getByRole("region", { name: "Pages" })).getByRole("button", { name: "Close preview" }));

    expect(pageView()).not.toBeInTheDocument();
    expect(api.saveShowPages).toHaveBeenLastCalledWith(false);
  });
});
