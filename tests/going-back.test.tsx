// Going back, like a browser: each pane remembers the files it showed, in order. Back (the arrow at
// the left of its tabs, a two-finger swipe to the right, ⌘[ or the mouse's back button) shows the
// one before, where you were in it: as the preview tab if it was replaced or closed, or its tab if
// it's still open. Forward goes again where Back came from; going somewhere new forgets it.
// (A PDF's jumps to its own pages are steps too: see tests/pdf-reader.test.tsx › Going back.)

import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../src/api";
import App from "../src/App";
import { file, filesChangedOnDisk, setUpFakeBackend } from "./support/fake-backend";

vi.mock("../src/api");

const notes: Record<string, string> = {
  "Intro.typ": 'See #link("Methods.typ")[the methods].',
  "Methods.typ": "Methods.",
  "Results.typ": "Results.",
};

beforeEach(() => {
  setUpFakeBackend();
  vi.mocked(api.getLastWorkspace).mockResolvedValue({ name: "Research", path: "/Research" });
  vi.mocked(api.listFiles).mockResolvedValue([file("Intro.typ"), file("Methods.typ"), file("Results.typ")]);
  vi.mocked(api.readNote).mockImplementation(async (path) => notes[path]);
});

/** Opens a note from the explorer (as a preview, replacing the pane's preview tab). */
async function open(name: string) {
  await userEvent.click(await screen.findByRole("button", { name }));
  return screen.findByRole("textbox", { name });
}

const shown = () => screen.getByRole("tab", { selected: true });
const tabs = () => screen.getAllByRole("tab").map((tab) => tab.getAttribute("aria-label"));
const back = () => screen.queryByRole("button", { name: /^Back/ });
const forward = () => screen.queryByRole("button", { name: /^Forward/ });
const panel = () => screen.getByRole("tabpanel");

/** A two-finger swipe on the trackpad: sideways (to the right is back, with natural scrolling). */
async function swipe(direction: "right" | "left") {
  for (let i = 0; i < 6; i++) fireEvent.wheel(panel(), { deltaX: direction === "right" ? -40 : 40, deltaY: 2 });
  // (The gesture is over once its events stop.)
  await new Promise((resolve) => setTimeout(resolve, 300));
}

describe("Going back and forward in a pane", () => {
  it("has no arrows until the pane has shown another file, and Forward only once you've gone back", async () => {
    render(<App />);
    await open("Intro.typ");

    expect(back()).not.toBeInTheDocument();
    expect(forward()).not.toBeInTheDocument();

    await open("Methods.typ");

    expect(back()).toBeInTheDocument();
    expect(forward()).not.toBeInTheDocument();
  });

  it("Back shows the file shown before (in the preview tab, which replaced it), Forward the one gone back from", async () => {
    render(<App />);
    await open("Intro.typ");
    await open("Methods.typ");
    expect(tabs()).toEqual(["Methods"]);

    await userEvent.click(screen.getByRole("button", { name: "Back to Intro" }));

    expect(tabs()).toEqual(["Intro"]);
    expect(await screen.findByRole("textbox", { name: "Intro.typ" })).toBeInTheDocument();
    expect(back()).toBeDisabled();

    await userEvent.click(screen.getByRole("button", { name: "Forward to Methods" }));

    expect(tabs()).toEqual(["Methods"]);
    expect(forward()).not.toBeInTheDocument();
  });

  it("a link followed is a step too", async () => {
    render(<App />);
    const intro = await open("Intro.typ");

    fireEvent.mouseDown(await within(intro).findByText("the methods"));
    expect(await screen.findByRole("textbox", { name: "Methods.typ" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Back to Intro" }));
    expect(await screen.findByRole("textbox", { name: "Intro.typ" })).toBeInTheDocument();
  });

  it("goes back one file at a time, and going somewhere new forgets what was ahead", async () => {
    render(<App />);
    await open("Intro.typ");
    await open("Methods.typ");
    await open("Results.typ");

    await userEvent.click(screen.getByRole("button", { name: "Back to Methods" }));
    await userEvent.click(screen.getByRole("button", { name: "Back to Intro" }));
    expect(tabs()).toEqual(["Intro"]);

    await open("Results.typ");

    expect(forward()).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Back to Intro" })).toBeInTheDocument();
  });

  it("Back goes to where you were in the note", async () => {
    render(<App />);
    const intro = await open("Intro.typ");
    const scroller = intro.closest<HTMLElement>(".note-column")!;
    scroller.scrollTop = 300;
    fireEvent.scroll(scroller);
    await open("Methods.typ");

    await userEvent.click(screen.getByRole("button", { name: "Back to Intro" }));

    const again = await screen.findByRole("textbox", { name: "Intro.typ" });
    await vi.waitFor(() => expect(again.closest<HTMLElement>(".note-column")!.scrollTop).toBe(300));
  });

  it("switching tabs is a step, and a tab closed can be brought back", async () => {
    render(<App />);
    await open("Intro.typ");
    // (Kept: the next file opens in a tab of its own.)
    await userEvent.dblClick(screen.getByRole("tab", { name: "Intro" }));
    await open("Methods.typ");
    expect(tabs()).toEqual(["Intro", "Methods"]);

    await userEvent.click(screen.getByRole("tab", { name: "Intro" }));
    await userEvent.click(screen.getByRole("button", { name: "Back to Methods" }));
    expect(shown()).toHaveAccessibleName("Methods");

    await userEvent.click(screen.getByRole("button", { name: "Close Methods" }));
    expect(tabs()).toEqual(["Intro"]);
    await userEvent.click(screen.getByRole("button", { name: "Back to Methods" }));

    expect(tabs()).toEqual(["Intro", "Methods"]);
    expect(shown()).toHaveAccessibleName("Methods");
  });

  it("a two-finger swipe to the right goes back, to the left forward", async () => {
    render(<App />);
    await open("Intro.typ");
    await open("Methods.typ");

    await swipe("right");
    expect(tabs()).toEqual(["Intro"]);

    await swipe("left");
    expect(tabs()).toEqual(["Methods"]);
  });

  it("one swipe goes back one step, however long it lasts", async () => {
    render(<App />);
    await open("Intro.typ");
    await open("Methods.typ");
    await open("Results.typ");

    for (let i = 0; i < 30; i++) fireEvent.wheel(panel(), { deltaX: -40 });
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(tabs()).toEqual(["Methods"]);
  });

  it("scrolling up and down, a little sideways, doesn't go back", async () => {
    render(<App />);
    await open("Intro.typ");
    await open("Methods.typ");

    for (let i = 0; i < 10; i++) fireEvent.wheel(panel(), { deltaX: -30, deltaY: 80 });
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(tabs()).toEqual(["Methods"]);
  });

  it("pinching (⌘-scrolling) doesn't go back", async () => {
    render(<App />);
    await open("Intro.typ");
    await open("Methods.typ");

    for (let i = 0; i < 10; i++) fireEvent.wheel(panel(), { deltaX: -40, ctrlKey: true });
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(tabs()).toEqual(["Methods"]);
  });

  it("⌘[ and ⌘] go back and forward, outside the text", async () => {
    render(<App />);
    await open("Intro.typ");
    await open("Methods.typ");

    fireEvent.keyDown(panel(), { key: "[", metaKey: true });
    expect(tabs()).toEqual(["Intro"]);
    fireEvent.keyDown(panel(), { key: "]", metaKey: true });
    expect(tabs()).toEqual(["Methods"]);

    // (In the note, ⌘[ and ⌘] indent: they're the editor's.)
    fireEvent.keyDown(await screen.findByRole("textbox", { name: "Methods.typ" }), { key: "[", metaKey: true });
    expect(tabs()).toEqual(["Methods"]);
  });

  it("⌃- and ⌃⇧- go back and forward anywhere, as in VS Code", async () => {
    render(<App />);
    await open("Intro.typ");
    const methods = await open("Methods.typ");

    fireEvent.keyDown(methods, { key: "-", code: "Minus", ctrlKey: true });
    expect(tabs()).toEqual(["Intro"]);
    fireEvent.keyDown(await screen.findByRole("textbox", { name: "Intro.typ" }), { key: "_", code: "Minus", ctrlKey: true, shiftKey: true });
    expect(tabs()).toEqual(["Methods"]);
  });

  it("the mouse's back and forward buttons do too", async () => {
    render(<App />);
    await open("Intro.typ");
    await open("Methods.typ");

    fireEvent.mouseUp(panel(), { button: 3 });
    expect(tabs()).toEqual(["Intro"]);
    fireEvent.mouseUp(panel(), { button: 4 });
    expect(tabs()).toEqual(["Methods"]);
  });

  it("a file deleted meanwhile is skipped", async () => {
    render(<App />);
    await open("Intro.typ");
    await open("Methods.typ");
    await open("Results.typ");
    vi.mocked(api.listFiles).mockResolvedValue([file("Intro.typ"), file("Results.typ")]);
    await filesChangedOnDisk();

    await vi.waitFor(() => expect(screen.getByRole("button", { name: "Back to Intro" })).toBeInTheDocument());
  });
});
