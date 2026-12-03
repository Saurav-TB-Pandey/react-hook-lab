import { useEffect, useState, type RefObject } from "react";

export interface UseIntersectionObserverOptions extends IntersectionObserverInit {
  freezeOnceVisible?: boolean;
}

export interface UseIntersectionObserverReturn {
  isIntersecting: boolean;
  entry?: IntersectionObserverEntry;
}

/**
 * Tracks whether an element intersects the configured root (the viewport by default).
 * Ideal for lazy loading images, infinite scrolling, or triggering animations on scroll.
 * SSR and the first client render return isIntersecting false and entry undefined.
 *
 * @param ref - The React ref attached to the element to observe.
 * @param options - threshold defaults to 0, root to null, rootMargin to "0px", and freezeOnceVisible to false.
 * @returns An object with isIntersecting and the latest entry, which is undefined until observed.
 *
 * @example
 * ```tsx
 * const ref = useRef(null);
 * const { isIntersecting: isVisible } = useIntersectionObserver(ref, { threshold: 0.1 });
 * return <img ref={ref} src={isVisible ? src : placeholder} />;
 * ```
 */
export function useIntersectionObserver<T extends HTMLElement>(
  ref: RefObject<T>,
  options: UseIntersectionObserverOptions = {}
): UseIntersectionObserverReturn {
  const { threshold = 0, root = null, rootMargin = "0px", freezeOnceVisible = false } = options;

  const [entry, setEntry] = useState<IntersectionObserverEntry>();

  const frozen = freezeOnceVisible && entry?.isIntersecting;

  // An inline array (e.g. `threshold: [0, 0.5, 1]`) is a new object every render. Depending on
  // it directly recreated the observer each render, whose initial callback re-rendered again:
  // an infinite loop. Depend on a stable string key instead.
  const thresholdKey = Array.isArray(threshold) ? threshold.join(",") : String(threshold);

  useEffect(() => {
    if (typeof window === "undefined") return;

    if (!("IntersectionObserver" in window)) return;

    const element = ref.current;

    if (!element || frozen) return;

    const observer = new IntersectionObserver(
      ([observerEntry]) => {
        setEntry(observerEntry);
      },
      {
        threshold,
        root,
        rootMargin,
      }
    );

    observer.observe(element);

    return () => {
      observer.disconnect();
    };
    // `threshold` is tracked via `thresholdKey`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, thresholdKey, root, rootMargin, frozen]);

  return {
    isIntersecting: !!entry?.isIntersecting,
    entry,
  };
}
