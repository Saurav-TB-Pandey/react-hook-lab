import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";

/**
 * Synchronizes state with `sessionStorage` so it persists across reloads but clears when the tab closes.
 * Automatically parses JSON, supports functional updates, and safely handles storage quota errors.
 *
 * The first render always returns `initialValue` (matching the server render, so there is no
 * hydration mismatch); the stored value is read right after mount.
 *
 * @param key - The sessionStorage key.
 * @param initialValue - The fallback initial value if the key does not exist.
 * @returns A tuple matching `useState`: `[value, setStoredValue]`.
 *
 * @example
 * ```tsx
 * const [draft, setDraft] = useSessionStorage("draft", "");
 * setDraft(prev => prev + " new draft text");
 * ```
 */
export function useSessionStorage<T>(
  key: string,
  initialValue: T
): readonly [T, Dispatch<SetStateAction<T>>] {
  // Kept in a ref so an inline default (e.g. `[]` or `{}`) does not change identity every
  // render and re-trigger the effects below (which previously caused an infinite loop).
  const initialValueRef = useRef(initialValue);
  initialValueRef.current = initialValue;

  // Start from `initialValue` on both server and client so hydration matches.
  const [value, setValue] = useState<T>(initialValue);

  const setStoredValue: Dispatch<SetStateAction<T>> = useCallback(
    (action: SetStateAction<T>) => {
      setValue((prev) => {
        const next = typeof action === "function" ? (action as (prevState: T) => T)(prev) : action;

        if (typeof window !== "undefined") {
          try {
            sessionStorage.setItem(key, JSON.stringify(next));
          } catch {
            // Silently handle quota exceeded errors or restricted private browsing modes
          }
        }

        return next;
      });
    },
    [key]
  );

  // Read the persisted value after mount and whenever the key changes.
  useEffect(() => {
    if (typeof window === "undefined") return;

    try {
      const item = sessionStorage.getItem(key);
      setValue(item !== null ? (JSON.parse(item) as T) : initialValueRef.current);
    } catch {
      setValue(initialValueRef.current);
    }
  }, [key]);

  return [value, setStoredValue] as const;
}

export default useSessionStorage;
