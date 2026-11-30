// The order of the explorer's files, chosen in the Files settings (the cog on the Files header):
// by name, by when they were last updated, or by when they were created, each both ways. Folders
// stay above the files, by name (Z to A, when names are). It's remembered for the workspace.
//
// The same menu has Collapse folders.

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../src/api";
import App from "../src/App";
import { file, filesChangedOnDisk, folder, setUpFakeBackend } from "./support/fake-backend";

vi.mock("../src/api");

/** A file created and updated on some days. */
const dated = (path: string, created: number, modified: number): api.FileEntry => ({ ...file(path), created, modified });

beforeEach(() => {
  setUpFakeBackend();
  vi.mocked(api.getLastWorkspace).mockResolvedValue({ name: "Research", path: "/Research" });
  vi.mocked(api.getOpenFolders).mockResolvedValue(["Papers"]);
  vi.mocked(api.listFiles).mockResolvedValue([
    folder("Drafts"),
    folder("Papers", [dated("Papers/a.pdf", 1, 8), dated("Papers/b.pdf", 2, 9)]),
    dated("Aims.typ", 3, 5),
    dated("Ideas.typ", 1, 6),
    dated("Plan.typ", 2, 4),
  ]);
});

const explorer = () => within(screen.getByLabelText("File explorer", { selector: "aside" }));
const rows = () =>
  within(explorer().getByRole("region", { name: "Files" }))
    .getAllByRole("button")
    .map((row) => row.dataset.path)
    .filter(Boolean);

async function openWorkspace() {
  render(<App />);
  await screen.findByRole("button", { name: "Aims.typ" });
  await screen.findByRole("button", { name: "a.pdf" });
}

const settingsButton = () => explorer().getByRole("button", { name: "Files settings" });
async function openMenu() {
  await userEvent.click(settingsButton());
  return within(screen.getByRole("menu", { name: "Files settings" }));
}
async function choose(order: string) {
  await userEvent.click((await openMenu()).getByRole("menuitemradio", { name: order }));
}

describe("The order of the files", () => {
  it("is by name at first, with folders on top", async () => {
    await openWorkspace();

    expect(rows()).toEqual(["Drafts", "Papers", "Papers/a.pdf", "Papers/b.pdf", "Aims.typ", "Ideas.typ", "Plan.typ"]);
  });

  it("can be by name from Z to A: the folders' too", async () => {
    await openWorkspace();

    await choose("Name, Z to A");

    expect(rows()).toEqual(["Papers", "Papers/b.pdf", "Papers/a.pdf", "Drafts", "Plan.typ", "Ideas.typ", "Aims.typ"]);
  });

  it.each([
    ["Updated, newest first", ["Papers/b.pdf", "Papers/a.pdf", "Ideas.typ", "Aims.typ", "Plan.typ"]],
    ["Updated, oldest first", ["Papers/a.pdf", "Papers/b.pdf", "Plan.typ", "Aims.typ", "Ideas.typ"]],
    ["Created, newest first", ["Papers/b.pdf", "Papers/a.pdf", "Aims.typ", "Plan.typ", "Ideas.typ"]],
    ["Created, oldest first", ["Papers/a.pdf", "Papers/b.pdf", "Ideas.typ", "Plan.typ", "Aims.typ"]],
  ])("can be “%s”: in each folder, with the folders still on top by name", async (order, files) => {
    await openWorkspace();

    await choose(order);

    expect(rows()).toEqual(["Drafts", "Papers", ...files]);
  });

  it("files with the same date are by name, and those without one go last", async () => {
    vi.mocked(api.listFiles).mockResolvedValue([file("Aims.typ"), dated("Ideas.typ", 1, 1), dated("Plan.typ", 1, 1), folder("Papers", [file("Papers/a.pdf")])]);
    await openWorkspace();

    await choose("Updated, oldest first");
    expect(rows().filter((path) => path!.endsWith(".typ"))).toEqual(["Ideas.typ", "Plan.typ", "Aims.typ"]);

    await choose("Updated, newest first");
    expect(rows().filter((path) => path!.endsWith(".typ"))).toEqual(["Ideas.typ", "Plan.typ", "Aims.typ"]);
  });

  it("the one in use is checked in the menu", async () => {
    await openWorkspace();
    const checked = (menu: Awaited<ReturnType<typeof openMenu>>) =>
      menu.getAllByRole("menuitemradio").filter((item) => item.getAttribute("aria-checked") === "true").map((item) => item.textContent);

    expect(checked(await openMenu())).toEqual(["Name, A to Z"]);
    await userEvent.keyboard("{Escape}");
    await choose("Created, newest first");

    expect(checked(await openMenu())).toEqual(["Created, newest first"]);
  });

  it("is remembered for the workspace, with its layout", async () => {
    await openWorkspace();

    await choose("Updated, newest first");

    expect(api.saveExplorerLayout).toHaveBeenLastCalledWith({ side: "left", mode: "pinned", order: "updated-newest" });
  });

  it("is as it was left when the workspace opens", async () => {
    vi.mocked(api.getExplorerLayout).mockResolvedValue({ side: "left", mode: "pinned", order: "created-oldest" });

    await openWorkspace();

    expect(rows().slice(-3)).toEqual(["Ideas.typ", "Plan.typ", "Aims.typ"]);
  });

  it("follows the files as they're updated", async () => {
    await openWorkspace();
    await choose("Updated, newest first");
    vi.mocked(api.listFiles).mockResolvedValue([dated("Aims.typ", 3, 5), dated("Ideas.typ", 1, 6), dated("Plan.typ", 2, 7)]);

    await filesChangedOnDisk();

    await vi.waitFor(() => expect(rows()).toEqual(["Plan.typ", "Ideas.typ", "Aims.typ"]));
  });

  it("⇧-click selects the rows as they're ordered", async () => {
    await openWorkspace();
    await choose("Updated, newest first");
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Ideas.typ" }));
    await user.keyboard("{Shift>}");
    await user.click(screen.getByRole("button", { name: "Aims.typ" }));
    await user.keyboard("{/Shift}");

    const selected = explorer().getAllByRole("button", { pressed: true }).map((row) => row.dataset.path).filter(Boolean);
    expect(selected).toEqual(["Ideas.typ", "Aims.typ"]);
  });
});

describe("The Files settings", () => {
  it("says the orders are for sorting, with a header above them", async () => {
    await openWorkspace();

    const menu = await openMenu();

    const header = menu.getByText("Sort by");
    const first = menu.getByRole("menuitemradio", { name: "Name, A to Z" });
    expect(header.compareDocumentPosition(first)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("the orders are one group: the only line is above Collapse folders", async () => {
    await openWorkspace();

    const menu = await openMenu();

    expect(menu.getAllByRole("separator")).toHaveLength(1);
    expect(menu.getByRole("separator").nextElementSibling).toBe(menu.getByRole("menuitem", { name: "Collapse folders" }));
  });

  it("clicking its icon again closes it", async () => {
    await openWorkspace();
    await openMenu();

    await userEvent.click(settingsButton());

    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("Escape closes it, changing nothing", async () => {
    await openWorkspace();
    await openMenu();

    await userEvent.keyboard("{Escape}");

    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(api.saveExplorerLayout).not.toHaveBeenCalled();
  });

  it("the arrow keys go through it, from the order in use", async () => {
    await openWorkspace();
    await openMenu();

    await userEvent.keyboard("{ArrowDown}{Enter}");

    expect(api.saveExplorerLayout).toHaveBeenLastCalledWith(expect.objectContaining({ order: "name-reversed" }));
  });

  it("Collapse folders can't be chosen with no folder open", async () => {
    vi.mocked(api.getOpenFolders).mockResolvedValue([]);
    render(<App />);
    await screen.findByRole("button", { name: "Aims.typ" });

    expect((await openMenu()).getByRole("menuitem", { name: "Collapse folders" })).toBeDisabled();
  });
});
