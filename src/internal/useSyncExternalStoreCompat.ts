import * as React from "react";
import { useEffect, useLayoutEffect, useReducer, useRef } from "react";

type Subscribe = (onStoreChange: () => void) => () => void;
type UseSyncExternalStore = <T>(
  subscribe: Subscribe,
  getSnapshot: () => T,
  getServerSnapshot?: () => T
) => T;

// `useLayoutEffect` warns during server rendering on React < 18; fall back to `useEffect`
// when there is no DOM (server, React Native, test renderers). Effects never run on a server.
const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

/**
 * Minimal `useSyncExternalStore` fallback for React 16.8 / 17, modelled on React's official
 * `use-sync-external-store/shim`. React 18+ uses the built-in hook instead.
 *
 * Server snapshot handling: React 18 calls `getServerSnapshot` during server rendering and
 * hydration. React < 18 gives no way to detect a server render, so when there is no DOM the
 * first render uses `getServerSnapshot`, and the component switches to `getSnapshot` once it
 * has mounted. Effects never run on a server, so a server render always gets the server
 * snapshot, while a client without a DOM (React Native, test renderers) still subscribes and
 * receives live updates after mount.
 */
function useSyncExternalStoreShim<T>(
  subscribe: Subscribe,
  getSnapshot: () => T,
  getServerSnapshot?: () => T
): T {
  const mountedRef = useRef(false);
  const useServerSnapshot =
    !mountedRef.current && typeof window === "undefined" && getServerSnapshot !== undefined;
  const value = useServerSnapshot ? (getServerSnapshot as () => T)() : getSnapshot();

  const instRef = useRef({ value, getSnapshot });
  const [, forceUpdate] = useReducer((n: number) => n + 1, 0);

  // Keep the instance current after every render where the inputs change, and catch a
  // store change that happened between render and commit (or the server -> client switch).
  useIsomorphicLayoutEffect(() => {
    mountedRef.current = true;
    instRef.current.value = value;
    instRef.current.getSnapshot = getSnapshot;
    if (hasChanged(instRef.current)) forceUpdate();
  }, [subscribe, value, getSnapshot]);

  useEffect(() => {
    mountedRef.current = true;
    const inst = instRef.current;
    if (hasChanged(inst)) forceUpdate();
    return subscribe(() => {
      if (hasChanged(inst)) forceUpdate();
    });
  }, [subscribe]);

  return value;
}

function hasChanged<T>(inst: { value: T; getSnapshot: () => T }): boolean {
  try {
    return !Object.is(inst.value, inst.getSnapshot());
  } catch {
    return true;
  }
}

const builtIn = (React as unknown as { useSyncExternalStore?: UseSyncExternalStore })
  .useSyncExternalStore;

/**
 * `useSyncExternalStore` that also works on React 16.8 and 17.
 * @internal
 */
export const useSyncExternalStoreCompat: UseSyncExternalStore =
  typeof builtIn === "function" ? builtIn : useSyncExternalStoreShim;
