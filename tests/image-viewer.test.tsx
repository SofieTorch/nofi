// Images in the workspace (PNG, JPEG, GIF, WebP, SVG…) open in a viewer of their own, a tab like a
// PDF's: the image fitted to the pane at first (never made bigger than it is), on a checkerboard so
// its transparent parts show. A toolbar, like the PDF reader's, says the zoom and the image's size,
// and has Zoom out, Zoom in and Fit; pinching (or ⌘-scrolling) zooms too.

import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../src/api";
import App from "../src/App";
import { file, folder, setUpFakeBackend } from "./support/fake-backend";

vi.mock("../src/api");

beforeEach(() => {
  setUpFakeBackend();
  vi.mocked(api.getLastWorkspace).mockResolvedValue({ name: "Research", path: "/Research" });
  vi.mocked(api.listFiles).mockResolvedValue([folder("figures", [file("figures/chart.png"), file("figures/diagram.svg")]), file("Paper.typ")]);
  vi.mocked(api.readNote).mockResolvedValue("See #link(\"figures/chart.png\")[the chart].");
});

async function openImage(name = "chart.png") {
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: "figures" }));
  await userEvent.click(await screen.findByRole("button", { name }));
  return screen.findByRole("img", { name });
}

/** The image as the browser read it: its own size in pixels; the pane's size. */
function loaded(image: HTMLElement, width: number, height: number, pane = { width: 800, height: 600 }) {
  Object.defineProperty(image, "naturalWidth", { configurable: true, value: width });
  Object.defineProperty(image, "naturalHeight", { configurable: true, value: height });
  const scroller = image.closest<HTMLElement>("[data-image-scroller]")!;
  Object.defineProperty(scroller, "clientWidth", { configurable: true, value: pane.width });
  Object.defineProperty(scroller, "clientHeight", { configurable: true, value: pane.height });
  fireEvent.load(image);
}

const toolbar = () => within(screen.getByRole("toolbar", { name: "Image" }));

describe("The image viewer", () => {
  it("opens an image from the explorer in a tab named with its extension", async () => {
    const image = await openImage();

    expect(screen.getByRole("tab", { name: "chart.png" })).toBeInTheDocument();
    expect(api.readWorkspaceFile).toHaveBeenCalledWith("figures/chart.png");
    await vi.waitFor(() => expect(image.getAttribute("src")).toMatch(/^blob:/));
  });

  it("an SVG opens in it too", async () => {
    const image = await openImage("diagram.svg");

    await vi.waitFor(() => expect(image.getAttribute("src")).toMatch(/^blob:/));
  });

  it("fits the image to the pane at first, and says its size", async () => {
    const image = await openImage();

    loaded(image, 1600, 900);

    // (800 wide, the pane's width: 50%.)
    await vi.waitFor(() => expect(image).toHaveStyle({ width: "800px", height: "450px" }));
    expect(toolbar().getByText("50%")).toBeInTheDocument();
    expect(toolbar().getByText("1600 × 900 px")).toBeInTheDocument();
    expect(toolbar().getByRole("button", { name: "Fit" })).toHaveAttribute("aria-pressed", "true");
  });

  it("a small image isn't made bigger to fit", async () => {
    const image = await openImage();

    loaded(image, 200, 100);

    await vi.waitFor(() => expect(image).toHaveStyle({ width: "200px", height: "100px" }));
    expect(toolbar().getByText("100%")).toBeInTheDocument();
  });

  it("zooms in and out with its buttons, and fits again", async () => {
    const image = await openImage();
    loaded(image, 1600, 900);
    await vi.waitFor(() => expect(toolbar().getByText("50%")).toBeInTheDocument());

    await userEvent.click(toolbar().getByRole("button", { name: "Zoom in" }));
    expect(toolbar().getByText("75%")).toBeInTheDocument();
    expect(image).toHaveStyle({ width: "1200px" });
    expect(toolbar().getByRole("button", { name: "Fit" })).toHaveAttribute("aria-pressed", "false");

    await userEvent.click(toolbar().getByRole("button", { name: "Zoom out" }));
    await userEvent.click(toolbar().getByRole("button", { name: "Zoom out" }));
    expect(toolbar().getByText("25%")).toBeInTheDocument();

    await userEvent.click(toolbar().getByRole("button", { name: "Fit" }));
    expect(toolbar().getByText("50%")).toBeInTheDocument();
  });

  it("⌘-scrolling (or pinching) zooms", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const image = await openImage();
      loaded(image, 1600, 900);
      await vi.waitFor(() => expect(toolbar().getByText("50%")).toBeInTheDocument());

      fireEvent.wheel(image.closest("[data-image-scroller]")!, { deltaY: -100, ctrlKey: true, clientX: 400, clientY: 300 });
      await vi.advanceTimersByTimeAsync(500);

      await vi.waitFor(() => expect(toolbar().queryByText("50%")).not.toBeInTheDocument());
      expect(toolbar().getByRole("button", { name: "Fit" })).toHaveAttribute("aria-pressed", "false");
    } finally {
      vi.useRealTimers();
    }
  });

  it("a link to an image in a note opens it in the viewer", async () => {
    render(<App />);
    await userEvent.click(await screen.findByRole("button", { name: "Paper.typ" }));
    const editor = await screen.findByRole("textbox", { name: "Paper.typ" });

    fireEvent.mouseDown(await within(editor).findByText("the chart"));

    expect(await screen.findByRole("img", { name: "chart.png" })).toBeInTheDocument();
    expect(api.openFile).not.toHaveBeenCalled();
  });
});
