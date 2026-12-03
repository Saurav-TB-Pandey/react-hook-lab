import { useEffect, useRef, type RefObject } from "react";

type EventType =
  "mousedown" | "mouseup" | "touchstart" | "touchend" | "pointerdown" | "pointerup" | "click";

const DEFAULT_EVENTS: readonly EventType[] = ["mousedown", "touchstart"];

export interface UseClickOutsideOptions {
  enabled?: boolean;
  events?: EventType[];
}

/**
 * Detects clicks outside of a specified element.
 * Perfect for closing dropdowns, modals, and tooltips when a user clicks away.
 * Uses ref-forwarded handlers to avoid re-subscribing on each render.
 * Attaches listeners after mount and removes them on cleanup; server rendering attaches none.
 *
 * @param ref - One element ref or an array of refs; an event is outside when none contains its target.
 * @param handler - The callback function to fire when an outside click is detected.
 * @param options - enabled defaults to true; events default to mousedown and touchstart.
 * @returns Nothing; invokes handler for matching outside events.
 *
 * @example
 * ```tsx
 * const ref = useRef(null);
 * useClickOutside(ref, () => setIsOpen(false));
 * return <div ref={ref}>Dropdown Content</div>;
 * ```
 */
export function useClickOutside<T extends HTMLElement>(
  ref: RefObject<T> | RefObject<T>[],
  handler: (event: Event) => void,
  options: UseClickOutsideOptions = {}
) {
  const { enabled = true, events } = options;
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  const eventsKey = events ? events.join(",") : DEFAULT_EVENTS.join(",");

  useEffect(() => {
    if (!enabled) return;

    if (typeof document === "undefined") return;

    const targetEvents: readonly EventType[] = events || DEFAULT_EVENTS;
    const refs = Array.isArray(ref) ? ref : [ref];

    const listener = (event: Event) => {
      const target = event.target as Node | null;

      if (!target) return;

      const clickedInside = refs.some((currentRef) => {
        return currentRef.current?.contains(target);
      });

      if (!clickedInside) {
        handlerRef.current(event);
      }
    };

    targetEvents.forEach((eventName) => document.addEventListener(eventName, listener));

    return () => {
      targetEvents.forEach((eventName) => document.removeEventListener(eventName, listener));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, enabled, eventsKey]);
}

export default useClickOutside;
