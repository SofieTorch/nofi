// A two-finger swipe sideways on the trackpad (see src/ui/swipe.ts): over something that scrolls
// sideways, it scrolls that, until its edge, as in Safari.

import { fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { useSwipe } from "../src/ui/swipe";

function Pane({ onSwipe }: { onSwipe: (direction: "back" | "forward") => void }) {
  const pane = useRef<HTMLDivElement>(null);
  useSwipe(pane, { onSwipe });
  return (
    <div ref={pane}>
      <div data-testid="wide" style={{ overflowX: "auto" }}>
        <span data-testid="inside">Wide code</span>
      </div>
      <p data-testid="text">Text</p>
    </div>
  );
}

function scrolledSideways(element: HTMLElement, scrollLeft: number) {
  Object.defineProperty(element, "scrollWidth", { configurable: true, value: 1000 });
  Object.defineProperty(element, "clientWidth", { configurable: true, value: 400 });
  element.scrollLeft = scrollLeft;
}

async function swipeRight(over: HTMLElement) {
  for (let i = 0; i < 6; i++) fireEvent.wheel(over, { deltaX: -40 });
  await new Promise((resolve) => setTimeout(resolve, 300));
}

describe("A two-finger swipe", () => {
  it("over text, goes back", async () => {
    const onSwipe = vi.fn();
    render(<Pane onSwipe={onSwipe} />);

    await swipeRight(screen.getByTestId("text"));

    expect(onSwipe).toHaveBeenCalledExactlyOnceWith("back");
  });

  it("over something scrolled sideways, scrolls it instead", async () => {
    const onSwipe = vi.fn();
    render(<Pane onSwipe={onSwipe} />);
    scrolledSideways(screen.getByTestId("wide"), 200);

    await swipeRight(screen.getByTestId("inside"));

    expect(onSwipe).not.toHaveBeenCalled();
  });

  it("over something scrolled to its start already, goes back", async () => {
    const onSwipe = vi.fn();
    render(<Pane onSwipe={onSwipe} />);
    scrolledSideways(screen.getByTestId("wide"), 0);

    await swipeRight(screen.getByTestId("inside"));

    expect(onSwipe).toHaveBeenCalledExactlyOnceWith("back");
  });
});
