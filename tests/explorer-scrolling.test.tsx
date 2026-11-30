// With many files, the explorer scrolls to what was just made or renamed, wherever its name puts
// it: while its name is typed, and after (its new name may put it somewhere else).

import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../src/api";
import App from "../src/App";
import { chooseInMenu, file, folder, setUpFakeBackend } from "./support/fake-backend";

vi.mock("../src/api");

/** The files at the top, and in Papers (closed at first). */
let top: string[];
let papers: string[];
/** The elements scrolled to, by what they are: a name being typed, or a row's path. */
let scrolledTo: string[];

beforeEach(() => {
  setUpFakeBackend();
  vi.mocked(api.getLastWorkspace).mockResolvedValue({ name: "Research", path: "/Research" });
  top = ["Ideas.typ"];
  papers = ["Papers/Survey.typ"];
  let folders = ["Papers"];
  vi.mocked(api.listFiles).mockImplementation(async () => [...folders.map((name) => folder(name, name === "Papers" ? papers.map(file) : [])), ...top.map(file)]);
  const add = (path: string) => {
    if (path.includes("/")) papers.push(path);
    else top.push(path);
    return path;
  };
  vi.mocked(api.createNote).mockImplementation(async (_format, into) => add(into ? `${into}/Untitled.typ` : "Untitled.typ"));
  vi.mocked(api.createLink).mockImplementation(async (into, name) => add(`${into ? `${into}/` : ""}${name}.url`));
  vi.mocked(api.createFolder).mockImplementation(async () => {
    folders = [...folders, "New folder"];
    return "New folder";
  });
  vi.mocked(api.renameFolder).mockImplementation(async (path, newName) => {
    folders = folders.map((name) => (name === path ? newName : name));
    return newName;
  });
  vi.mocked(api.renameNote).mockImplementation(async (path, newName) => {
    const to = path.replace(/[^/]*(\.[^./]+)$/, `${newName}$1`);
    top = top.map((p) => (p === path ? to : p));
    papers = papers.map((p) => (p === path ? to : p));
    return to;
  });
  scrolledTo = [];
  Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
    scrolledTo.push(this instanceof HTMLInputElement ? `name: ${this.value}` : ((this as HTMLElement).dataset.path ?? "something else"));
  });
});

async function openWorkspace() {
  render(<App />);
  await screen.findByRole("button", { name: "Ideas.typ" });
  scrolledTo = [];
}

const row = (name: string) => screen.getByRole("button", { name });
const paste = (element: Element, text: string) => fireEvent.paste(element, { clipboardData: { getData: () => text } });

describe("The explorer scrolls to", () => {
  it("the name of a new note, to type it", async () => {
    await openWorkspace();

    await chooseInMenu("File › New Note");

    await vi.waitFor(() => expect(scrolledTo).toEqual(["name: Untitled"]));
  });

  it("the name of a new note in a closed folder, which opens", async () => {
    await openWorkspace();
    fireEvent.contextMenu(row("Papers"));

    await userEvent.click(screen.getByRole("menuitem", { name: "New note" }));

    await vi.waitFor(() => expect(scrolledTo).toEqual(["name: Untitled"]));
  });

  it("the name of a new folder", async () => {
    await openWorkspace();

    await userEvent.click(screen.getByRole("button", { name: "New folder" }));

    await vi.waitFor(() => expect(scrolledTo).toEqual(["name: New folder"]));
  });

  it("the name of a link pasted", async () => {
    await openWorkspace();
    await userEvent.click(screen.getByTestId("files-empty-space"));

    paste(document.activeElement!, "https://typst.app");

    await vi.waitFor(() => expect(scrolledTo).toEqual(["name: typst.app"]));
  });

  it("a link made with New link", async () => {
    await openWorkspace();
    fireEvent.contextMenu(row("Papers"));
    await userEvent.click(screen.getByRole("menuitem", { name: "New link" }));

    await userEvent.keyboard("https://typst.app{Enter}");

    await vi.waitFor(() => expect(scrolledTo).toEqual(["Papers/typst.app.url"]));
  });

  it("a note once it's named, where its name puts it", async () => {
    await openWorkspace();
    await chooseInMenu("File › New Note");
    await screen.findByRole("textbox", { name: "Note name" });

    await userEvent.keyboard("Aims{Enter}");

    await vi.waitFor(() => expect(scrolledTo).toEqual(["name: Untitled", "Aims.typ"]));
  });

  it("a folder once it's named", async () => {
    await openWorkspace();
    await userEvent.click(screen.getByRole("button", { name: "New folder" }));
    await screen.findByRole("textbox", { name: "Folder name" });

    await userEvent.keyboard("Archive{Enter}");

    await vi.waitFor(() => expect(scrolledTo).toEqual(["name: New folder", "Archive"]));
  });

  it("a note whose name is kept", async () => {
    await openWorkspace();
    await chooseInMenu("File › New Note");
    await screen.findByRole("textbox", { name: "Note name" });

    await userEvent.keyboard("{Escape}");

    expect(within(screen.getByRole("region", { name: "Files" })).getByRole("button", { name: "Untitled.typ" })).toBeInTheDocument();
    expect(scrolledTo).toEqual(["name: Untitled"]);
  });

  it("nothing when a file is clicked, or when files change on their own", async () => {
    await openWorkspace();
    await chooseInMenu("File › New Note");
    await screen.findByRole("textbox", { name: "Note name" });
    await userEvent.keyboard("Aims{Enter}");
    await vi.waitFor(() => expect(scrolledTo).toContain("Aims.typ"));
    scrolledTo = [];

    await userEvent.click(row("Ideas.typ"));
    await userEvent.click(row("Papers"));
    await userEvent.click(row("Survey.typ"));

    expect(scrolledTo.filter((what) => what !== "something else")).toEqual([]);
  });
});
