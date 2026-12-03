import { useCallback, useEffect, useRef, useState } from "react";

const DEFAULT_EVENTS: (keyof WindowEventMap)[] = [
  "mousemove",
  "mousedown",
  "keydown",
  "touchstart",
  "scroll",
  "wheel",
];

const THROTTLE_MS = 500;

/**
 * A React hook that detects user inactivity across the browser window.
 * Event listeners are automatically throttled for maximum performance.
 * SSR and the first client render return false. Activity resets are throttled by the smaller
 * of 500ms and floor(timeout / 2); this is event-based inactivity, not OS-level idle detection.
 *
 * @param {number} timeout - The duration in milliseconds of inactivity required before the user is considered idle (default: 60000ms).
 * @param {(keyof WindowEventMap)[]} events - An array of DOM events to listen to for activity (e.g., `["mousemove", "keydown"]`).
 * @returns {boolean} `true` if the user is currently idle, `false` otherwise.
 */
export function useIdle(
  timeout = 60000,
  events: (keyof WindowEventMap)[] = DEFAULT_EVENTS
): boolean {
  const [isIdle, setIsIdle] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastActiveRef = useRef<number>(-THROTTLE_MS);
  const isIdleRef = useRef<boolean>(false);

  const resetTimer = useCallback(() => {
    const now = performance.now();
    const effectiveThrottle = Math.min(THROTTLE_MS, Math.floor(timeout / 2));

    // Throttle the resets so we aren't clearing/setting timeouts on every pixel of mouse movement
    if (now - lastActiveRef.current < effectiveThrottle) {
      return;
    }
    lastActiveRef.current = now;

    if (isIdleRef.current) {
      setIsIdle(false);
      isIdleRef.current = false;
    }

    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }

    timerRef.current = setTimeout(() => {
      setIsIdle(true);
      isIdleRef.current = true;
    }, timeout);
  }, [timeout]);

  const eventsKey = events.join(",");

  useEffect(() => {
    if (typeof window === "undefined") return;

    resetTimer();

    events.forEach((event) =>
      window.addEventListener(event, resetTimer as EventListener, { passive: true })
    );

    return () => {
      events.forEach((event) => window.removeEventListener(event, resetTimer as EventListener));

      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventsKey, resetTimer]);

  return isIdle;
}

export default useIdle;
