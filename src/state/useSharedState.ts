import { useCallback, useEffect, useRef } from "react";
import { useSyncExternalStoreCompat } from "../internal/useSyncExternalStoreCompat";
import { sharedEngine } from "./shared/engine/SharedEngine";
import { snapshotManager } from "./shared/engine/SnapshotManager";
import type { SharedStateAction, SharedStateInitialValue, SharedStateSetter } from "./shared/types";

type InitialValueRef<T> = {
  key: string;
  initialValue: SharedStateInitialValue<T>;
  /** Lazily resolved initial value, computed at most once per key. */
  resolved: boolean;
  value: T | undefined;
};

/**
 * Global state manager that syncs seamlessly across components AND browser tabs.
 * Uses `BroadcastChannel` under the hood. Perfect for things like global themes or user settings.
 *
 * During server rendering the hook always returns `initialValue` and never touches the
 * process-wide store, so values cannot leak between requests.
 *
 * @param key - The unique identifier for this piece of shared state.
 * @param initialValue - The default value.
 * @param options - Optional configuration.
 * @param options.enabled - If false, pauses the hook from subscribing and broadcasting.
 * @returns State and updater function, identical to `useState`.
 *
 * @example
 * ```tsx
 * // Component A (Maybe in a completely different browser tab!)
 * const [theme, setTheme] = useSharedState("global-theme", "light");
 * ```
 */
export function useSharedState<T>(
  key: string,
  initialValue: SharedStateInitialValue<T>,
  options?: { enabled?: boolean }
): [T, SharedStateSetter<T>] {
  const enabled = options?.enabled ?? true;

  const initialValueRef = useRef<InitialValueRef<T>>({
    key,
    initialValue,
    resolved: false,
    value: undefined,
  });

  if (initialValueRef.current.key !== key) {
    initialValueRef.current = { key, initialValue, resolved: false, value: undefined };
  }

  // Resolve a lazy initializer once and reuse the result. Calling it on every snapshot read
  // returned a new object each time, which made useSyncExternalStore re-render forever.
  const getResolvedInitialValue = useCallback((): T => {
    const ref = initialValueRef.current;
    if (!ref.resolved) {
      ref.value =
        typeof ref.initialValue === "function"
          ? (ref.initialValue as () => T)()
          : (ref.initialValue as T);
      ref.resolved = true;
    }
    return ref.value as T;
  }, []);

  useEffect(() => {
    if (!enabled) return;
    sharedEngine.initializeKey(key, initialValueRef.current.initialValue);
  }, [key, enabled]);

  const subscribe = useCallback(
    (listener: () => void) => {
      if (!enabled) return () => {};
      return snapshotManager.subscribe(key, listener);
    },
    [key, enabled]
  );

  const getSnapshot = useCallback(() => {
    if (!enabled) {
      return getResolvedInitialValue();
    }
    return snapshotManager.getSnapshot(key, initialValueRef.current.initialValue);
  }, [key, enabled, getResolvedInitialValue]);

  // The server snapshot must not read or write the module-level store: on a server that store
  // is shared by every request, so it would leak one user's state into another's HTML.
  const getServerSnapshot = useCallback(
    () => getResolvedInitialValue(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, getResolvedInitialValue]
  );

  const state = useSyncExternalStoreCompat(subscribe, getSnapshot, getServerSnapshot);

  const setState = useCallback(
    (action: SharedStateAction<T>) => {
      if (!enabled) return;
      sharedEngine.setState(key, action, initialValueRef.current.initialValue);
    },
    [key, enabled]
  );

  return [state, setState];
}
