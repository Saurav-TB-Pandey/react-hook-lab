import { useEffect, useRef, useState, type DependencyList } from "react";

export interface UseAsyncDebounceReturn<T> {
  result: T | undefined;
  loading: boolean;
  error: unknown;
}

/**
 * Debounces a synchronous or asynchronous callback and stores its latest accepted result.
 * Superseded runs are ignored, but their underlying operations are not aborted.
 * SSR and the first client render return undefined result/error and loading false.
 * Loading begins when the timer fires, not during the debounce wait.
 *
 * @param callback - The latest callback to execute after the debounce delay; synchronous throws are captured.
 * @param delay - The debounce delay in milliseconds (default: 300).
 * @param dependencies - Dependency list that triggers a re-debounce when changed. When omitted, the
 *   callback runs once after mount (the latest callback is always used, so inline functions are safe).
 * @returns Object containing the result, loading state, and error.
 *
 * @example
 * ```tsx
 * const { result, loading, error } = useAsyncDebounce(
 *   async () => api.get(`/search?q=${query}`),
 *   300,
 *   [query]
 * );
 * ```
 */
export function useAsyncDebounce<T>(
  callback: () => T | Promise<T>,
  delay = 300,
  dependencies?: DependencyList
): UseAsyncDebounceReturn<T> {
  const [result, setResult] = useState<T | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(undefined);

  const callbackRef = useRef(callback);
  callbackRef.current = callback;

  // Never depend on `callback` itself: inline callbacks change identity every render, which
  // restarted the debounce on every render and discarded every result.
  const deps = dependencies !== undefined ? dependencies : [];

  useEffect(() => {
    let cancelled = false;

    const timerId = setTimeout(() => {
      setLoading(true);
      setError(undefined);

      // `.then` also captures synchronous throws from the callback.
      Promise.resolve()
        .then(() => callbackRef.current())
        .then((value) => {
          if (!cancelled) {
            setResult(value);
          }
        })
        .catch((err: unknown) => {
          if (!cancelled) {
            setError(err);
          }
        })
        .finally(() => {
          if (!cancelled) {
            setLoading(false);
          }
        });
    }, delay);

    return () => {
      cancelled = true;
      clearTimeout(timerId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [delay, ...deps]);

  return { result, loading, error };
}

export default useAsyncDebounce;
