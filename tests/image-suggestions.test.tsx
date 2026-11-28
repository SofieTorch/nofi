// Adding an image to a note: inside `#image("…")` (Typst) or `![](…)` (Markdown), the workspace's
// images are suggested, written from the note's folder. "Choose a file…", first, picks one on the
// computer: from elsewhere, it's copied into the workspace's `assets` folder (as a pasted image
// is). The "/" menu's Image writes the code and shows the suggestions.

import { EditorView } from "@codemirror/view";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../src/api";
import App from "../src/App";
import { file, folder, setUpFakeBackend } from "./support/fake-backend";

vi.mock("../src/api");

let notes: Record<string, string>;

beforeEach(() => {
  setUpFakeBackend();
  vi.mocked(api.getLastWorkspace).mockResolvedValue({ name: "Research", path: "/Research" });
  notes = { "Chapters/Intro.typ": "", "Ideas.md": "" };
  vi.mocked(api.listFiles).mockResolvedValue([
    folder("Chapters", [file("Chapters/Intro.typ"), file("Chapters/photo.jpg")]),
    folder("figures", [file("figures/chart.png"), file("figures/diagram.svg"), file("figures/data.csv")]),
    file("Ideas.md"),
  ]);
  vi.mocked(api.readNote).mockImplementation(async (path) => notes[path]);
  vi.mocked(api.slashCommands).mockResolvedValue([]);
});

async function openNote(path = "Chapters/Intro.typ") {
  render(<App />);
  const name = path.split("/").pop()!;
  if (path.includes("/")) await userEvent.click(await screen.findByRole("button", { name: path.split("/")[0] }));
  await userEvent.click(await screen.findByRole("button", { name }));
  const editor = await screen.findByRole("textbox", { name });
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
async function choose(label: string) {
  await listReady();
  await userEvent.click(within(screen.getByRole("listbox")).getByText(label));
}

describe("Images suggested in a note", () => {
  it("inside #image(\"…\") are the workspace's images, from the note's folder, after Choose a file…", async () => {
    await openNote();

    await userEvent.keyboard('#image("');

    await vi.waitFor(async () => expect(await offered()).toEqual(["Choose a file…", "photo.jpg", "../figures/chart.png", "../figures/diagram.svg"]));
  });

  it("what's typed narrows them", async () => {
    await openNote();

    await userEvent.keyboard('#image("diag');

    await vi.waitFor(async () => expect(await offered()).toEqual(["Choose a file…", "../figures/diagram.svg"]));
  });

  it("choosing one writes its path, closing the code", async () => {
    const view = await openNote();
    await userEvent.keyboard('#image("');

    await choose("../figures/chart.png");

    expect(text(view)).toBe('#image("../figures/chart.png")');
  });

  it("in Markdown, inside ![](…)", async () => {
    const view = await openNote("Ideas.md");
    await userEvent.keyboard("![[](");

    await choose("figures/chart.png");

    expect(text(view)).toBe("![](figures/chart.png)");
  });

  it("Choose a file… copies an image from elsewhere into the workspace, and writes its path", async () => {
    vi.mocked(api.pickImage).mockResolvedValue("/Users/me/Desktop/photo.png");
    vi.mocked(api.importAsset).mockResolvedValue("assets/photo.png");
    const view = await openNote();
    await userEvent.keyboard('#image("');

    await choose("Choose a file…");

    await vi.waitFor(() => expect(text(view)).toBe('#image("../assets/photo.png")'));
    expect(api.importAsset).toHaveBeenCalledWith("/Users/me/Desktop/photo.png");
  });

  it("choosing no file leaves the note as it was", async () => {
    vi.mocked(api.pickImage).mockResolvedValue(null);
    const view = await openNote();
    await userEvent.keyboard('#image("');

    await choose("Choose a file…");
    await new Promise((resolve) => setTimeout(resolve, 50));

    // (The editor closes the brackets and quotes as they're typed.)
    expect(text(view)).toBe('#image("")');
    expect(api.importAsset).not.toHaveBeenCalled();
  });

  it("aren't suggested elsewhere in the text", async () => {
    await openNote();

    await userEvent.keyboard('Some "quoted words');
    await new Promise((resolve) => setTimeout(resolve, 150));

    expect(screen.queryByRole("option", { name: /Choose a file/ })).not.toBeInTheDocument();
  });
});

describe("The / menu's Image", () => {
  it("writes the image code and suggests the images", async () => {
    const view = await openNote();

    await userEvent.keyboard("/image");
    await listReady();
    await userEvent.keyboard("{Enter}");

    expect(text(view)).toBe('#image("")');
    expect(view.state.selection.main.head).toBe('#image("'.length);
    await vi.waitFor(async () => expect(await offered()).toContain("../figures/chart.png"));
  });

  it("in Markdown, writes ![]()", async () => {
    const view = await openNote("Ideas.md");

    await userEvent.keyboard("/image");
    await listReady();
    await userEvent.keyboard("{Enter}");

    expect(text(view)).toBe("![]()");
    expect(view.state.selection.main.head).toBe("![](".length);
    await vi.waitFor(async () => expect(await offered()).toContain("figures/chart.png"));
  });
});
