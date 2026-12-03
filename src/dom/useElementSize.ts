import type { RefObject } from "react";
import { useResizeObserver } from "./useResizeObserver";

export interface ElementSize {
  width: number;
  height: number;
}

/**
 * Tracks the width and height of an HTML element in real-time.
 * Uses `ResizeObserver` under the hood.
 * SSR and the first client render return zero dimensions; they remain zero if observation is unavailable.
 *
 * @param ref - The React ref attached to the element you want to measure.
 * @returns The most recently observed content-rectangle width and height in pixels.
 *
 * @example
 * ```tsx
 * const ref = useRef(null);
 * const { width, height } = useElementSize(ref);
 * return <div ref={ref}>Size: {width} x {height}</div>;
 * ```
 */
export function useElementSize<T extends HTMLElement>(ref: RefObject<T>): ElementSize {
  const { width, height } = useResizeObserver(ref);

  return {
    width,
    height,
  };
}
