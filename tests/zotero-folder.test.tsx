// Where Zotero's data is (its folder with `zotero.sqlite`): found on its own (from Zotero's own
// settings, or ~/Zotero), or, when it isn't there, chosen: in Settings, or from the Library when
// Zotero wasn't found. Choosing reads the library from there; Automatic goes back to finding it.

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../src/api";
import App from "../src/App";
import { chooseInMenu, setUpFakeBackend } from "./support/fake-backend";

vi.mock("../src/api");

const thesis: api.ZoteroLibrary = {
  libraries: [{ id: "user", name: "My Library", collections: [], items: [] }],
};

beforeEach(() => {
  setUpFakeBackend();
  vi.mocked(api.getLastWorkspace).mockResolvedValue({ name: "Research Notes", path: "/Users/me/Research Notes" });
});

async function renderOpenWorkspace() {
  render(<App />);
  await screen.findByRole("heading", { name: "Research Notes", hidden: true });
}

async function openSettings() {
  await renderOpenWorkspace();
  await chooseInMenu("Marginalia › Settings…");
  return within(screen.getByRole("dialog", { name: "Settings" }));
}

const library = () => within(screen.getByRole("region", { name: "Library" }));

describe("The Zotero folder, in Settings", () => {
  it("shows the folder found", async () => {
    vi.mocked(api.zoteroFolder).mockResolvedValue({ path: "/Users/me/Zotero", chosen: false });

    const settings = await openSettings();

    expect(await settings.findByText("/Users/me/Zotero")).toBeInTheDocument();
    expect(settings.getByText("Found automatically")).toBeInTheDocument();
    expect(settings.queryByRole("button", { name: "Automatic" })).not.toBeInTheDocument();
  });

  it("says when it isn't found", async () => {
    vi.mocked(api.zoteroFolder).mockResolvedValue({ path: null, chosen: false });

    const settings = await openSettings();

    expect(await settings.findByText("Not found")).toBeInTheDocument();
  });

  it("Choose… uses the folder picked", async () => {
    vi.mocked(api.zoteroFolder).mockResolvedValue({ path: null, chosen: false });
    vi.mocked(api.pickFolder).mockResolvedValue("/Volumes/Thesis/Zotero");
    const settings = await openSettings();
    vi.mocked(api.zoteroFolder).mockResolvedValue({ path: "/Volumes/Thesis/Zotero", chosen: true });

    await userEvent.click(await settings.findByRole("button", { name: "Choose…" }));

    expect(api.chooseZoteroFolder).toHaveBeenCalledWith("/Volumes/Thesis/Zotero");
    expect(await settings.findByText("/Volumes/Thesis/Zotero")).toBeInTheDocument();
    expect(settings.queryByText("Found automatically")).not.toBeInTheDocument();
  });

  it("a folder without a library isn't used, and says why", async () => {
    vi.mocked(api.zoteroFolder).mockResolvedValue({ path: null, chosen: false });
    vi.mocked(api.pickFolder).mockResolvedValue("/Users/me/Documents");
    vi.mocked(api.chooseZoteroFolder).mockRejectedValue("There's no Zotero library in this folder.");
    const settings = await openSettings();

    await userEvent.click(await settings.findByRole("button", { name: "Choose…" }));

    expect(await settings.findByRole("alert")).toHaveTextContent("There's no Zotero library in this folder.");
  });

  it("picking no folder changes nothing", async () => {
    vi.mocked(api.zoteroFolder).mockResolvedValue({ path: "/Users/me/Zotero", chosen: false });
    vi.mocked(api.pickFolder).mockResolvedValue(null);
    const settings = await openSettings();

    await userEvent.click(await settings.findByRole("button", { name: "Choose…" }));

    expect(api.chooseZoteroFolder).not.toHaveBeenCalled();
  });

  it("Automatic goes back to finding it", async () => {
    vi.mocked(api.zoteroFolder).mockResolvedValue({ path: "/Volumes/Thesis/Zotero", chosen: true });
    const settings = await openSettings();
    vi.mocked(api.zoteroFolder).mockResolvedValue({ path: "/Users/me/Zotero", chosen: false });

    await userEvent.click(await settings.findByRole("button", { name: "Automatic" }));

    expect(api.chooseZoteroFolder).toHaveBeenCalledWith(null);
    expect(await settings.findByText("Found automatically")).toBeInTheDocument();
  });
});

describe("The Library, when Zotero wasn't found", () => {
  it("says so, and its folder can be chosen there", async () => {
    vi.mocked(api.zoteroLibrary).mockResolvedValue(null);
    vi.mocked(api.pickFolder).mockResolvedValue("/Volumes/Thesis/Zotero");
    await renderOpenWorkspace();
    expect(await library().findByText("Zotero wasn't found.")).toBeInTheDocument();
    vi.mocked(api.zoteroLibrary).mockResolvedValue(thesis);

    await userEvent.click(library().getByRole("button", { name: "Choose its folder…" }));

    expect(api.chooseZoteroFolder).toHaveBeenCalledWith("/Volumes/Thesis/Zotero");
    expect(await library().findByRole("button", { name: "My Library" })).toBeInTheDocument();
  });

  it("a folder without a library says why", async () => {
    vi.mocked(api.zoteroLibrary).mockResolvedValue(null);
    vi.mocked(api.pickFolder).mockResolvedValue("/Users/me/Documents");
    vi.mocked(api.chooseZoteroFolder).mockRejectedValue("There's no Zotero library in this folder.");
    await renderOpenWorkspace();

    await userEvent.click(await library().findByRole("button", { name: "Choose its folder…" }));

    expect(await library().findByRole("alert")).toHaveTextContent("There's no Zotero library in this folder.");
  });
});
