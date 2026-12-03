import { useCallback, useEffect, useRef } from "react";

export interface UseTimeoutReturn {
  start: () => void;
  clear: () => void;
  restart: () => void;
  isActive: () => boolean;
}

/**
 * A declarative `setTimeout` hook that safely handles cleanup.
 * Starts after mount and restarts when delay changes. SSR creates no timer. isActive() reads
 * the current timer handle without subscribing the component to active-state changes.
 *
 * @param callback - The function to execute.
 * @param delay - Required delay in milliseconds, passed to setTimeout without range validation; null is not a pause API.
 * @returns Object containing start, clear, restart, and isActive methods.
 *
 * @example
 * ```tsx
 * const [show, setShow] = useState(true);
 * useTimeout(() => setShow(false), 5000);
 * if (!show) return null;
 * return <div>This will disappear in 5 seconds!</div>;
 * ```
 */
export function useTimeout(callback: () => void, delay: number): UseTimeoutReturn {
  const timeoutRef = useRef<ReturnType<typeof setTimeout>>();
  const callbackRef = useRef(callback);

  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  const clear = useCallback(() => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = undefined;
    }
  }, []);

  const start = useCallback(() => {
    clear();

    timeoutRef.current = setTimeout(() => {
      timeoutRef.current = undefined;
      callbackRef.current();
    }, delay);
  }, [delay, clear]);

  const restart = useCallback(() => {
    start();
  }, [start]);

  const isActive = useCallback(() => {
    return timeoutRef.current !== undefined;
  }, []);

  useEffect(() => {
    start();

    return clear;
  }, [start, clear]);

  return {
    start,
    clear,
    restart,
    isActive,
  };
}
