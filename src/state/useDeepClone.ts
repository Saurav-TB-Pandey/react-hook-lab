import { useRef, useMemo } from "react";
import { deepClone } from "../utils/deepClone";

/**
 * Deep-clones `value`, but skips the clone entirely and returns the
 * previous result if `value` is reference-identical to the last render.
 * Combine with your own shallow-diffing upstream for maximum benefit.
 * In-place mutations of the same input are not detected. Cloning occurs during render, including SSR,
 * and inherits deepClone's supported-type limits and unchanged DOM-element references.
 *
 * @param value The value to clone using deepClone's supported types.
 * @returns A deep-cloned value (stable reference across renders where `value` itself hasn't changed)
 */
export function useDeepClone<T>(value: T): T {
  const cache = useRef<{ input: T | undefined; output: T | undefined }>({
    input: undefined,
    output: undefined,
  });

  return useMemo(() => {
    if (cache.current.input === value) {
      return cache.current.output as T; // no change — skip cloning entirely
    }
    const cloned = deepClone(value);
    cache.current = { input: value, output: cloned };
    return cloned;
  }, [value]);
}
