// Swiping sideways with two fingers on the trackpad, to go back and forward (as in Safari; see
// tests/swipe.test.tsx and tests/going-back.test.tsx). The trackpad sends it as scrolling sideways:
// over something that scrolls sideways, it scrolls that instead, until its edge. Fingers moving to
// the right go back, to the left forward. One swipe is one step, however long it (and the scrolling
// that carries on after the fingers leave) lasts.

import { type RefObject, useEffect, useRef } from "react";

export type SwipeDirection = "back" | "forward";

type Options = {
  onSwipe: (direction: SwipeDirection) => void;
  /** How far a swipe has gone towards going (0 to 1), to show it; 0 when it's over. */
  onPull?: (direction: SwipeDirection, amount: number) => void;
};

/** How far the fingers move (in the scrolling's pixels) for a swipe to go. */
const DISTANCE = 150;
/** The scrolling stopped this long: the gesture is over. */
const PAUSE = 180;

type Gesture = { kind: "undecided" | "swipe" | "scroll"; moved: number; gone: boolean };

/** Whether something between `from` and `pane` scrolls sideways that way (it isn't at its edge). */
function scrollsSideways(from: EventTarget | null, pane: HTMLElement, towards: number) {
  for (let element = from instanceof Element ? from : null; element && element !== pane.parentElement; element = element.parentElement) {
    if (!(element instanceof HTMLElement) || element.scrollWidth <= element.clientWidth) continue;
    const { overflowX } = getComputedStyle(element);
    if (overflowX !== "auto" && overflowX !== "scroll") continue;
    if (towards < 0 ? element.scrollLeft > 0 : element.scrollLeft + element.clientWidth < element.scrollWidth - 1) return true;
  }
  return false;
}

export function useSwipe(pane: RefObject<HTMLElement | null>, options: Options) {
  const latest = useRef(options);
  latest.current = options;

  useEffect(() => {
    const element = pane.current;
    if (!element) return;
    let gesture: Gesture | null = null;
    let over: ReturnType<typeof setTimeout> | undefined;
    const end = () => {
      if (gesture?.kind === "swipe" && !gesture.gone) latest.current.onPull?.(gesture.moved < 0 ? "back" : "forward", 0);
      gesture = null;
    };
    const onWheel = (event: WheelEvent) => {
      clearTimeout(over);
      over = setTimeout(end, PAUSE);
      // (Pinching, or ⌘-scrolling: zooming.)
      if (event.ctrlKey || event.metaKey) {
        gesture = { kind: "scroll", moved: 0, gone: false };
        return;
      }
      // (Fingers moving right: the page follows them, scrolling to the left, with natural scrolling.)
      const natural = (event as WheelEvent & { webkitDirectionInvertedFromDevice?: boolean }).webkitDirectionInvertedFromDevice !== false;
      const dx = natural ? event.deltaX : -event.deltaX;
      gesture ??= { kind: "undecided", moved: 0, gone: false };
      if (gesture.kind === "undecided") {
        if (Math.abs(event.deltaX) < 1 && Math.abs(event.deltaY) < 1) return;
        gesture.kind =
          Math.abs(event.deltaX) > Math.abs(event.deltaY) * 1.5 && !scrollsSideways(event.target, element, event.deltaX) ? "swipe" : "scroll";
      }
      if (gesture.kind !== "swipe" || gesture.gone) return;
      gesture.moved += dx;
      const direction: SwipeDirection = gesture.moved < 0 ? "back" : "forward";
      const amount = Math.min(1, Math.abs(gesture.moved) / DISTANCE);
      if (amount < 1) return latest.current.onPull?.(direction, amount);
      gesture.gone = true;
      latest.current.onPull?.(direction, 0);
      latest.current.onSwipe(direction);
    };
    element.addEventListener("wheel", onWheel, { passive: true });
    return () => {
      clearTimeout(over);
      element.removeEventListener("wheel", onWheel);
    };
  }, [pane]);
}
