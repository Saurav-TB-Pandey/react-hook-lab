import { useState, useEffect, useCallback, type DependencyList, useRef } from "react";

export interface UseAsyncOptions<T> {
  immediate?: boolean;
  initialData?: T;
}

export interface UseAsyncReturn<T> {
  data: T | undefined;
  error: Error | null;
  loading: boolean;

  execute: () => Promise<T | undefined>;
  retry: () => Promise<T | undefined>;
  reset: () => void;
}

/**
 * Manages complex asynchronous data fetching with a robust state object.
 * Ignores obsolete results after a newer execution, reset, dependency change, or unmount;
 * it does not abort the underlying operation. Failures are stored in `error`, not rethrown.
 * SSR and the first client render return `initialData`, a null error, and `loading: immediate`.
 *
 * @param asyncFunction - The asynchronous function returning a Promise.
 * @param dependencies - Dependency list (default: []). Changes invalidate old work and rerun when immediate is true.
 * @param options - `immediate` defaults to true; `initialData` defaults to undefined. Changing options alone does not rerun the effect.
 * @returns Data, error, loading, execute/retry promises resolving to the result or undefined, and reset to the latest initialData.
 *
 * @example
 * ```tsx
 * const { execute, loading, data, error } = useAsync(
 *   () => fetch(`/api/users/${userId}`).then(res => res.json()),
 *   [userId]
 * );
 * ```
 */
export function useAsync<T>(
  asyncFunction: () => Promise<T>,
  dependencies: DependencyList = [],
  options: UseAsyncOptions<T> = {}
): UseAsyncReturn<T> {
  const { immediate = true, initialData } = options;

  const [data, setData] = useState<T | undefined>(initialData);
  const [loading, setLoading] = useState(immediate);
  const [error, setError] = useState<Error | null>(null);

  // Prevent stale responses and unmounted updates
  const requestId = useRef(0);
  const isMountedRef = useRef(true);

  // Always call the latest function without changing `execute`'s identity, so `execute` is
  // safe to list in effect dependencies even when `asyncFunction` is an inline arrow.
  const asyncFunctionRef = useRef(asyncFunction);
  asyncFunctionRef.current = asyncFunction;
  const initialDataRef = useRef(initialData);
  initialDataRef.current = initialData;

  const execute = useCallback(async () => {
    const id = ++requestId.current;

    setLoading(true);
    setError(null);

    try {
      const result = await asyncFunctionRef.current();

      // Ignore stale response or unmounted component
      if (id !== requestId.current) {
        return;
      }

      setData(result);
      return result;
    } catch (err: unknown) {
      if (id !== requestId.current) {
        return;
      }

      setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      if (id === requestId.current) {
        setLoading(false);
      }
    }
  }, []);

  const retry = useCallback(() => execute(), [execute]);

  const reset = useCallback(() => {
    // Invalidate any in-flight request so it cannot overwrite the reset state.
    requestId.current++;
    setLoading(false);
    setError(null);
    setData(initialDataRef.current);
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (immediate) {
      void execute();
    }

    const reqRef = requestId;
    return () => {
      // Invalidate in-flight requests on dependency change or unmount. The invalidated
      // request will never clear `loading`, so clear it here (unless a new run follows).
      reqRef.current++;
      if (isMountedRef.current && !immediate) {
        setLoading(false);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, dependencies);

  return {
    data,
    error,
    loading,
    execute,
    retry,
    reset,
  };
}

export default useAsync;
