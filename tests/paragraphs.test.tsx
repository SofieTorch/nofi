// Paragraphs in Typst, like Notion's blocks: Enter starts a new paragraph, which is a blank line
// between them. The editor hides that blank line: the new paragraph shows on the next line, a
// little apart, and the cursor goes over the hidden line as if it weren't there. Shift+Enter is a
// line break within the paragraph. Lists and code blocks keep their own Enter.
//
// Markdown notes are as in Obsidian: Enter is one line break, and the note shows the lines its file
// has, blank ones too. (Where a Markdown note is only shown, in an embed, say, they're hidden.)

import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../src/api";
import App from "../src/App";
import { file, setUpFakeBackend } from "./support/fake-backend";

vi.mock("../src/api");

let notes: Record<string, string>;

beforeEach(() => {
  setUpFakeBackend();
  vi.mocked(api.getLastWorkspace).mockResolvedValue({ name: "Research", path: "/Research" });
  notes = { "Paper.typ": "First.", "Todo.md": "First." };
  vi.mocked(api.listFiles).mockResolvedValue(Object.keys(notes).map(file));
  vi.mocked(api.readNote).mockImplementation(async (path) => notes[path]);
});

async function openNote(name = "Paper.typ") {
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name }));
  const editor = await screen.findByRole("textbox", { name });
  return { editor, view: EditorView.findFromDOM(editor.closest<HTMLElement>(".cm-editor")!)! };
}

const text = (view: EditorView) => view.state.doc.toString();
const head = (view: EditorView) => view.state.selection.main.head;

function cursorAt(view: EditorView, at: number) {
  act(() => {
    view.focus();
    view.dispatch({ selection: { anchor: at } });
  });
}

describe.each(["Paper.typ"])("Paragraphs in %s", (name) => {
  it("Enter starts a new paragraph: a blank line in the note", async () => {
    const { view } = await openNote(name);
    cursorAt(view, text(view).length);

    await userEvent.keyboard("{Enter}");
    act(() => view.dispatch(view.state.replaceSelection("Second.")));

    expect(text(view)).toBe("First.\n\nSecond.");
  });

  it("the blank line between two paragraphs isn't shown", async () => {
    notes[name] = "First.\n\nSecond.";
    const { editor } = await openNote(name);

    const lines = [...editor.querySelectorAll(".cm-line")].map((line) => line.textContent);
    expect(lines).toEqual(["First.", "Second."]);
    expect(editor.querySelectorAll(".cm-line")[1]).toHaveClass("cm-paragraph-start");
  });

  it("more blank lines show as empty lines (one fewer)", async () => {
    notes[name] = "First.\n\n\nSecond.";
    const { editor } = await openNote(name);

    const lines = [...editor.querySelectorAll(".cm-line")].map((line) => line.textContent);
    expect(lines).toEqual(["First.", "", "Second."]);
  });

  const shownLines = (editor: HTMLElement) =>
    [...editor.querySelectorAll(".cm-content > .cm-line")].map((line) => line.textContent);

  it("Enter at the end of the note shows one new, empty line", async () => {
    const { editor, view } = await openNote(name);
    cursorAt(view, text(view).length);

    await userEvent.keyboard("{Enter}");

    expect(shownLines(editor)).toEqual(["First.", ""]);
  });

  it("Enter at the end of a paragraph before another shows one new, empty line, ready to type in", async () => {
    notes[name] = "First.\n\nSecond.";
    const { editor, view } = await openNote(name);
    cursorAt(view, "First.".length);

    await userEvent.keyboard("{Enter}");
    expect(shownLines(editor)).toEqual(["First.", "", "Second."]);

    act(() => view.dispatch(view.state.replaceSelection("New.")));
    expect(text(view)).toBe("First.\n\nNew.\n\nSecond.");
    expect(shownLines(editor)).toEqual(["First.", "New.", "Second."]);
  });

  it("⌫ at the start of a paragraph after an empty one removes the empty one", async () => {
    notes[name] = "First.\n\n\n\nSecond.";
    const { view } = await openNote(name);
    cursorAt(view, text(view).indexOf("Second."));

    await userEvent.keyboard("{Backspace}");

    expect(text(view)).toBe("First.\n\nSecond.");
  });

  it("Shift+Enter is a line break within the paragraph", async () => {
    const { view } = await openNote(name);
    cursorAt(view, text(view).length);

    await userEvent.keyboard("{Shift>}{Enter}{/Shift}");

    expect(text(view)).toBe("First.\n");
  });

  it("← from the start of a paragraph goes straight to the end of the one before", async () => {
    notes[name] = "First.\n\nSecond.";
    const { view } = await openNote(name);
    cursorAt(view, "First.\n\n".length);

    await userEvent.keyboard("{ArrowLeft}");

    expect(head(view)).toBe("First.".length);
  });

  it("→ from the end of a paragraph goes straight to the start of the next", async () => {
    notes[name] = "First.\n\nSecond.";
    const { view } = await openNote(name);
    cursorAt(view, "First.".length);

    await userEvent.keyboard("{ArrowRight}");

    expect(head(view)).toBe("First.\n\n".length);
  });

  it("the cursor never stays on a hidden blank line (like after End): it goes to the end of the paragraph", async () => {
    notes[name] = "First.\n\nSecond.";
    const { view } = await openNote(name);

    cursorAt(view, "First.\n".length);

    expect(head(view)).toBe("First.".length);
  });

  it("…and on the hidden line after an empty paragraph, to the empty paragraph", async () => {
    notes[name] = "First.\n\n\n\nSecond.";
    const { view } = await openNote(name);

    cursorAt(view, "First.\n\n\n".length);

    expect(head(view)).toBe("First.\n\n".length);
  });

  it("a click past the end of a paragraph's last line puts the cursor at its end, not on the next paragraph", async () => {
    notes[name] = "First.\n\nSecond.";
    const { editor, view } = await openNote(name);
    cursorAt(view, text(view).length);
    // (Past the line's end, the click lands on the hidden blank line after it.)
    vi.spyOn(view, "posAtCoords").mockReturnValue("First.\n".length);

    await userEvent.pointer({ keys: "[MouseLeft]", target: editor.querySelector(".cm-line")! });

    expect(head(view)).toBe("First.".length);
  });

  it("a paragraph after an empty one keeps its own line, and its style", async () => {
    notes[name] = name.endsWith(".typ") ? "First.\n\n\n\n== Basics" : "First.\n\n\n\n## Basics";
    const { editor } = await openNote(name);

    const lines = [...editor.querySelectorAll(".cm-content > .cm-line")];
    expect(lines.map((line) => line.textContent?.replace(/^=+ |^#+ /, ""))).toEqual(["First.", "", "Basics"]);
    expect(lines[2].className).toMatch(/heading/);
  });

  it("⌫ at the start of a paragraph joins it to the one before", async () => {
    notes[name] = "First.\n\nSecond.";
    const { view } = await openNote(name);
    cursorAt(view, "First.\n\n".length);

    await userEvent.keyboard("{Backspace}");

    expect(text(view)).toBe("First.Second.");
  });

  it("Enter inside bold splits it: each paragraph keeps its bold part", async () => {
    notes[name] = name.endsWith(".typ") ? "*Hello world*" : "**Hello world**";
    const { view } = await openNote(name);
    const mark = name.endsWith(".typ") ? "*" : "**";
    cursorAt(view, `${mark}Hello `.length);

    await userEvent.keyboard("{Enter}");
    act(() => view.dispatch(view.state.replaceSelection("big ")));

    expect(text(view)).toBe(`${mark}Hello ${mark}\n\n${mark}big world${mark}`);
  });

  it("⌫ at the start of the second part joins them back into one bold text", async () => {
    notes[name] = name.endsWith(".typ") ? "*Hello *\n\n*world*" : "**Hello **\n\n**world**";
    const { view } = await openNote(name);
    cursorAt(view, text(view).lastIndexOf(name.endsWith(".typ") ? "*world" : "**world"));

    await userEvent.keyboard("{Backspace}");

    expect(text(view)).toBe(name.endsWith(".typ") ? "*Hello world*" : "**Hello world**");
  });

  it("Delete at the end of the first part joins them back too", async () => {
    notes[name] = name.endsWith(".typ") ? "*Hello *\n\n*world*" : "**Hello **\n\n**world**";
    const { view } = await openNote(name);
    cursorAt(view, text(view).indexOf("\n"));

    await userEvent.keyboard("{Delete}");

    expect(text(view)).toBe(name.endsWith(".typ") ? "*Hello world*" : "**Hello world**");
  });

  it("Enter in a list item keeps the list's own Enter", async () => {
    notes[name] = "- one";
    const { view } = await openNote(name);
    cursorAt(view, text(view).length);

    await userEvent.keyboard("{Enter}");

    expect(text(view)).not.toContain("\n\n");
  });

  it("Enter in a code block is a plain new line", async () => {
    notes[name] = "```\ncode\n```";
    const { view } = await openNote(name);
    cursorAt(view, "```\ncode".length);

    await userEvent.keyboard("{Enter}");

    expect(text(view)).toBe("```\ncode\n\n```");
  });

  it("blank lines in a code block are shown", async () => {
    notes[name] = "```\na\n\nb\n```";
    const { editor } = await openNote(name);

    const lines = [...editor.querySelectorAll(".cm-line.cm-codeblock")].map((line) => line.textContent?.replace(/^\d+/, ""));
    expect(lines).toContain("");
  });
});

// Going to a line's start or end (Home and End; ⌘← and ⌘→ on a Mac), with Shift to select: the
// browser says where the line's edge is, and next to a hidden blank line a browser can answer with
// the line below (WebKit, which the app runs in, did). The edge is always on the cursor's own line.
describe("Lines in Markdown, as in Obsidian", () => {
  it("Enter is one line break", async () => {
    const { view } = await openNote("Todo.md");
    cursorAt(view, 6);

    await userEvent.keyboard("{Enter}Second.{Enter}{Enter}Third.");

    expect(text(view)).toBe("First.\nSecond.\n\nThird.");
  });

  it("Enter in the middle of a line breaks it there, replacing what's selected, and styles stay as written", async () => {
    notes["Todo.md"] = "One **two three** four";
    const { view } = await openNote("Todo.md");
    act(() => {
      view.focus();
      view.dispatch({ selection: { anchor: 9, head: 10 } });
    });

    await userEvent.keyboard("{Enter}");

    expect(text(view)).toBe("One **two\nthree** four");
    expect(head(view)).toBe(10);
  });

  it("blank lines are shown, and the lines after them aren't moved apart", async () => {
    notes["Todo.md"] = "First.\n\nSecond.\n\n\nThird.";
    const { editor } = await openNote("Todo.md");

    const lines = [...editor.querySelectorAll(".cm-line")];
    expect(lines.map((line) => line.textContent)).toEqual(["First.", "", "Second.", "", "", "Third."]);
    expect(editor.querySelector(".cm-paragraph-start")).toBeNull();
  });

  it("the cursor stops on a blank line, and ⌫ takes one line break", async () => {
    notes["Todo.md"] = "First.\n\nSecond.";
    const { view } = await openNote("Todo.md");
    cursorAt(view, 7);
    expect(head(view)).toBe(7);

    cursorAt(view, 8);
    await userEvent.keyboard("{Backspace}");

    expect(text(view)).toBe("First.\nSecond.");
    expect(head(view)).toBe(7);
  });
});

describe("A line's start and end", () => {
  afterEach(() => vi.restoreAllMocks());
  const LINE = "Some text before.\n\n[26-11-25](26-11-25.typ)\n\n";
  const lineEnd = LINE.indexOf(".typ)") + 5;
  const lineStart = LINE.indexOf("[26");

  it("selecting to the start of the line stays on the line, even when the browser places it on the line below", async () => {
    notes["Todo.md"] = LINE;
    const { view } = await openNote("Todo.md");
    cursorAt(view, lineEnd);
    vi.spyOn(EditorView.prototype, "moveToLineBoundary").mockImplementation(function (this: EditorView) {
      return EditorSelection.cursor(this.state.doc.length);
    });

    await userEvent.keyboard("{Shift>}{Home}{/Shift}");

    expect(view.state.selection.main).toMatchObject({ anchor: lineEnd, head: lineStart });
  });

  it("going to the end of the line stays on the line too", async () => {
    notes["Todo.md"] = LINE;
    const { view } = await openNote("Todo.md");
    cursorAt(view, lineStart);
    vi.spyOn(EditorView.prototype, "moveToLineBoundary").mockImplementation(() => EditorSelection.cursor(0));

    await userEvent.keyboard("{End}");

    expect(head(view)).toBe(lineEnd);
  });
});
