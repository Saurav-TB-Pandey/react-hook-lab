import { useEffect, useRef } from "react";

/**
 * Returns the value captured by the previous committed effect.
 * SSR and the first client render return defaultValue, or undefined when it is omitted.
 *
 * @param value - The value to track.
 * @returns The previous value.
 *
 * @example
 * ```tsx
 * const [count, setCount] = useState(0);
 * const prevCount = usePrevious(count);
 * return <div>Now: {count}, Before: {prevCount}</div>;
 * ```
 */
export function usePrevious<T>(value: T): T | undefined;

/**
 * Returns the previous committed value, using defaultValue until the first effect runs.
 * @param value - The current value to track.
 * @param defaultValue - First-render and SSR fallback; later changes do not reset the stored value.
 * @returns The previous value, or the initial defaultValue before a value has been committed.
 */
export function usePrevious<T>(value: T, defaultValue: T): T;

export function usePrevious<T>(value: T, defaultValue?: T): T | undefined {
  const ref = useRef<T | undefined>(defaultValue);

  useEffect(() => {
    ref.current = value;
  }, [value]);

  return ref.current;
}
