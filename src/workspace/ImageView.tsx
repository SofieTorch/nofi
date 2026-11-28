// An image in the workspace (PNG, JPEG, GIF, WebP, SVG…), shown in a tab of its own (see
// tests/image-viewer.test.tsx): fitted to the pane at first (never bigger than it is), on a
// checkerboard so its transparent parts show. The toolbar says the zoom and the image's size, and
// zooms out, in, or back to fitting; pinching (or ⌘-scrolling) zooms around the pointer.

import { mdiFitToPageOutline, mdiMagnifyMinusOutline, mdiMagnifyPlusOutline } from "@mdi/js";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import * as api from "../api";
import { IconButton } from "../ui/IconButton";
import { stopScaling, usePinchZoom } from "../ui/pinchZoom";

const fileName = (path: string) => path.split("/").pop()!;

/** The zoom buttons' steps, and how far pinching goes. */
const ZOOMS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8];
const SMALLEST = 0.05;
const BIGGEST = 16;

const TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  bmp: "image/bmp",
  avif: "image/avif",
  ico: "image/x-icon",
};

export function ImageView({ path, version }: { path: string; version?: number }) {
  const [src, setSrc] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [pane, setPane] = useState<{ width: number; height: number } | null>(null);
  const [zoom, setZoom] = useState<"fit" | number>("fit");
  const scroller = useRef<HTMLDivElement>(null);
  const picture = useRef<HTMLImageElement>(null);

  // Read from the workspace (again when it's saved over).
  useEffect(() => {
    let current = true;
    let url: string | null = null;
    const type = TYPES[path.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";
    api.readWorkspaceFile(path).then(
      (bytes) => {
        if (!current) return;
        url = URL.createObjectURL(new Blob([bytes], { type }));
        setSrc(url);
        setProblem(null);
      },
      (reason) => current && setProblem(`Couldn't read the image: ${reason}`),
    );
    return () => {
      current = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [path, version]);

  // The pane's size, to fit the image in.
  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const measure = () => setPane({ width: box.clientWidth, height: box.clientHeight });
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  const fit =
    size && pane && pane.width > 0 && pane.height > 0
      ? Math.min(1, pane.width / size.width, pane.height / size.height)
      : 1;
  const scale = zoom === "fit" ? fit : zoom;

  /** The point to keep under the pointer while zooming: on the image (as a share of it), and in the window. */
  const anchor = useRef<{ x: number; y: number; clientX: number; clientY: number } | null>(null);
  const keepPoint = (clientX: number, clientY: number) => {
    const box = picture.current?.getBoundingClientRect();
    if (!box || !box.width || !box.height) return;
    anchor.current = { x: (clientX - box.left) / box.width, y: (clientY - box.top) / box.height, clientX, clientY };
  };
  useLayoutEffect(() => {
    const kept = anchor.current;
    const box = scroller.current;
    const now = picture.current?.getBoundingClientRect();
    anchor.current = null;
    if (picture.current) stopScaling(picture.current);
    if (!kept || !box || !now) return;
    box.scrollLeft += now.left + kept.x * now.width - kept.clientX;
    box.scrollTop += now.top + kept.y * now.height - kept.clientY;
  }, [scale]);

  usePinchZoom({
    scroller,
    content: picture,
    scale,
    smallest: SMALLEST,
    biggest: BIGGEST,
    onStart: keepPoint,
    onZoom: (next) => setZoom(next),
    onCancel: () => picture.current && stopScaling(picture.current),
  });

  /** The next zoom step out or in, from where it is now (around the pane's middle). */
  function step(direction: -1 | 1) {
    const box = scroller.current?.getBoundingClientRect();
    if (box) keepPoint(box.left + box.width / 2, box.top + box.height / 2);
    const next = direction > 0 ? ZOOMS.find((z) => z > scale + 0.001) : [...ZOOMS].reverse().find((z) => z < scale - 0.001);
    setZoom(next ?? (direction > 0 ? ZOOMS[ZOOMS.length - 1] : ZOOMS[0]));
  }

  const name = fileName(path);
  return (
    <section aria-label={name} className="flex h-full min-h-0 flex-col bg-neutral-100">
      <div
        role="toolbar"
        aria-label="Image"
        className="flex h-7 shrink-0 items-center justify-end gap-px border-b-[0.5px] border-neutral-200 bg-white px-1.5 text-[11px] text-neutral-500"
      >
        {size && <span className="mr-auto pl-1 tabular-nums">{`${size.width} × ${size.height} px`}</span>}
        <span aria-live="polite" className="mr-1 tabular-nums">
          {Math.round(scale * 100)}%
        </span>
        <IconButton small icon={mdiMagnifyMinusOutline} label="Zoom out" onClick={() => step(-1)} />
        <IconButton small icon={mdiMagnifyPlusOutline} label="Zoom in" onClick={() => step(1)} />
        <IconButton small icon={mdiFitToPageOutline} label="Fit" pressed={zoom === "fit"} onClick={() => setZoom("fit")} />
      </div>
      <div ref={scroller} data-image-scroller className="relative min-h-0 flex-1 overflow-auto">
        {problem ? (
          <p role="alert" className="m-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
            {problem}
          </p>
        ) : (
          // (Centred while it's smaller than the pane; from its corner when it's bigger, to scroll to all of it.)
          <div className="flex min-h-full min-w-full w-max items-center justify-center">
            <img
              ref={picture}
              src={src ?? undefined}
              alt={name}
              draggable={false}
              onLoad={(event) => {
                const image = event.currentTarget;
                if (image.naturalWidth && image.naturalHeight) setSize({ width: image.naturalWidth, height: image.naturalHeight });
                const box = scroller.current;
                if (box) setPane({ width: box.clientWidth, height: box.clientHeight });
              }}
              className="block max-w-none shadow-[0_1px_4px_rgba(0,0,0,0.12)]"
              style={{
                ...(size ? { width: `${size.width * scale}px`, height: `${size.height * scale}px` } : { opacity: 0 }),
                // (A checkerboard behind it, for its transparent parts.)
                backgroundColor: "white",
                backgroundImage:
                  "linear-gradient(45deg, #e5e5e5 25%, transparent 25%), linear-gradient(-45deg, #e5e5e5 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e5e5e5 75%), linear-gradient(-45deg, transparent 75%, #e5e5e5 75%)",
                backgroundSize: "16px 16px",
                backgroundPosition: "0 0, 0 8px, 8px -8px, -8px 0",
                imageRendering: scale > 2 ? "pixelated" : undefined,
              }}
            />
          </div>
        )}
      </div>
    </section>
  );
}
