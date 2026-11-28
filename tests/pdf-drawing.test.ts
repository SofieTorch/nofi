// How a PDF's pages are drawn for the reader (src/workspace/pdf.ts): by the app, off the window's
// thread (so the reader stays smooth), with pdf.js drawing those the app can't.

import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../src/api";
import { getDocument } from "pdfjs-dist";
import { openPdf } from "../src/workspace/pdf";

vi.mock("../src/api");
vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: {},
  getDocument: vi.fn(),
  TextLayer: vi.fn(function (this: { render: () => Promise<void> }) {
    this.render = async () => {};
  }),
}));

/** A page as pdf.js has it: 600 × 800 points. */
function pdfJsPage() {
  return {
    getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale, convertToViewportPoint: (x: number, y: number) => [x, y] }),
    render: vi.fn(() => ({ promise: Promise.resolve(), cancel: () => {} })),
    getOperatorList: vi.fn(async () => ({ fnArray: [], argsArray: [] })),
    streamTextContent: () =>
      new ReadableStream({
        start(controller) {
          controller.enqueue({ items: [], styles: {} });
          controller.close();
        },
      }),
  };
}

let pages: ReturnType<typeof pdfJsPage>[];
const bytes = new Uint8Array([37, 80, 68, 70]).buffer;
const drawnOn: { width: number; height: number }[] = [];

beforeEach(() => {
  vi.resetAllMocks();
  drawnOn.length = 0;
  pages = [pdfJsPage(), pdfJsPage(), pdfJsPage()];
  vi.mocked(getDocument).mockReturnValue({
    promise: Promise.resolve({ numPages: 3, getPage: async (n: number) => pages[n - 1] }),
    destroy: async () => {},
  } as never);
  vi.mocked(api.openPdfPages).mockResolvedValue(7);
  vi.mocked(api.pdfPagePicture).mockResolvedValue(new Uint8Array([137, 80, 78, 71]).buffer);
  vi.mocked(api.closePdfPages).mockResolvedValue();
  Object.defineProperty(window, "devicePixelRatio", { value: 2, configurable: true });
  // (The tests' browser decodes no pictures, and draws on no canvas: as if it did.)
  vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 1800, height: 2400, close: () => {} })));
  HTMLCanvasElement.prototype.getContext = vi.fn(function (this: HTMLCanvasElement) {
    return { drawImage: () => drawnOn.push({ width: this.width, height: this.height }) };
  }) as never;
});

describe("Drawing a PDF's pages", () => {
  it("a page is drawn by the app, off the window's thread, at the zoom shown and sharp on the screen", async () => {
    const pdf = await openPdf(bytes);
    const canvas = document.createElement("canvas");

    await (await pdf.page(1)).draw(canvas, 1.5);

    expect(api.pdfPagePicture).toHaveBeenCalledWith(7, 1, 3);
    expect(drawnOn).toEqual([{ width: 1800, height: 2400 }]);
    expect(pages[0].render).not.toHaveBeenCalled();
  });

  it("the PDF is sent to the app once, however many pages are drawn", async () => {
    const pdf = await openPdf(bytes);

    await (await pdf.page(1)).draw(document.createElement("canvas"), 1);
    await (await pdf.page(2)).draw(document.createElement("canvas"), 1);

    expect(api.openPdfPages).toHaveBeenCalledTimes(1);
    expect(new Uint8Array(vi.mocked(api.openPdfPages).mock.calls[0][0])).toEqual(new Uint8Array(bytes));
  });

  it("opened only to read its text (searching), it isn't sent to the app", async () => {
    const pdf = await openPdf(bytes);

    await pdf.page(1);

    expect(api.openPdfPages).not.toHaveBeenCalled();
  });

  it("several pages are drawn at once", async () => {
    const finish: (() => void)[] = [];
    vi.mocked(api.pdfPagePicture).mockImplementation(() => new Promise((done) => finish.push(() => done(new ArrayBuffer(4)))));
    const pdf = await openPdf(bytes);

    const drawings = [];
    for (const number of [1, 2, 3]) drawings.push((await pdf.page(number)).draw(document.createElement("canvas"), 1));

    await vi.waitFor(() => expect(api.pdfPagePicture).toHaveBeenCalledTimes(3));
    finish.forEach((done) => done());
    await Promise.all(drawings);
  });

  it("a page is never drawn bigger than the window shows at once (16 million pixels)", async () => {
    const pdf = await openPdf(bytes);

    await (await pdf.page(1)).draw(document.createElement("canvas"), 10);

    const [, , scale] = vi.mocked(api.pdfPagePicture).mock.calls[0];
    expect(600 * scale * 800 * scale).toBeLessThanOrEqual(16_000_000 + 1);
  });

  it("a PDF the app can't draw (one with a password, say) is drawn by pdf.js, as before", async () => {
    vi.mocked(api.openPdfPages).mockRejectedValue("Couldn't read the PDF.");
    const pdf = await openPdf(bytes);

    await (await pdf.page(1)).draw(document.createElement("canvas"), 1);

    expect(pages[0].render).toHaveBeenCalled();
  });

  it("a page the app fails to draw is drawn by pdf.js", async () => {
    vi.mocked(api.pdfPagePicture).mockRejectedValue("That page can't be drawn.");
    const pdf = await openPdf(bytes);

    await (await pdf.page(2)).draw(document.createElement("canvas"), 1);

    expect(pages[1].render).toHaveBeenCalled();
  });

  it("closing the PDF lets the app let go of it", async () => {
    const pdf = await openPdf(bytes);
    await (await pdf.page(1)).draw(document.createElement("canvas"), 1);

    pdf.close();

    await vi.waitFor(() => expect(api.closePdfPages).toHaveBeenCalledWith(7));
  });

  it("a page's text waits for its fonts, which pdf.js loads without drawing the page", async () => {
    const pdf = await openPdf(bytes);

    await (await pdf.page(1)).text(document.createElement("div"), 1);

    expect(pages[0].getOperatorList).toHaveBeenCalled();
    expect(pages[0].render).not.toHaveBeenCalled();
  });
});
