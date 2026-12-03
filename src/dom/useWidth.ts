import { useEffect, useState } from "react";

/**
 * Tracks the global inner window width dynamically.
 * Automatically handles window resize events, debounced by 150ms to prevent performance thrashing.
 *
 * @returns Zero on SSR and the first client render, then window.innerWidth in pixels after mount.
 *
 * @example
 * ```tsx
 * const width = useWidth();
 * return <div>{width < 768 ? "Mobile" : "Desktop"}</div>;
 * ```
 */
export function useWidth(): number {
  const getWindowWidth = () => (typeof window === "undefined" ? 0 : window.innerWidth);

  // Start at 0 on both server and client so hydration matches; the real width is read on mount.
  const [width, setWidth] = useState(0);

  useEffect(() => {
    if (typeof window === "undefined") return;

    setWidth(getWindowWidth());

    let timeoutId: ReturnType<typeof window.setTimeout>;

    const handleResize = () => {
      window.clearTimeout(timeoutId);
      timeoutId = window.setTimeout(() => {
        setWidth(getWindowWidth());
      }, 150);
    };

    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
      window.clearTimeout(timeoutId);
    };
  }, []);

  return width;
}
