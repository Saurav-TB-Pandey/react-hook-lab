import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";

/**
 * Synchronizes state with `localStorage` so it persists across browser reloads.
 * Automatically parses JSON and updates state when storage events fire from other tabs.
 * Supports functional updates and gracefully catches storage quota exceptions.
 *
 * The first render always returns `initialValue` (matching the server render, so there is no
 * hydration mismatch); the stored value is read right after mount.
 *
 * @param key - The localStorage key.
 * @param initialValue - The fallback initial value if the key does not exist.
 * @returns A tuple matching `useState`: `[value, setStoredValue]`.
 *
 * @example
 * ```tsx
 * const [theme, setTheme] = useLocalStorage("theme", "light");
 * setTheme(prev => prev === "light" ? "dark" : "light");
 * ```
 */
export function useLocalStorage<T>(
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
            localStorage.setItem(key, JSON.stringify(next));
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
      const item = localStorage.getItem(key);
      setValue(item !== null ? (JSON.parse(item) as T) : initialValueRef.current);
    } catch {
      setValue(initialValueRef.current);
    }
  }, [key]);

  // Sync across browser tabs
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.addEventListener !== "function") return;

    const handleStorage = (event: StorageEvent) => {
      // Ignore events from the other storage area.
      if (event.storageArea && event.storageArea !== localStorage) return;
      // `key === null` means the whole storage was cleared.
      if (event.key !== null && event.key !== key) return;

      if (event.key === null || event.newValue === null) {
        setValue(initialValueRef.current);
        return;
      }
      try {
        setValue(JSON.parse(event.newValue) as T);
      } catch {
        setValue(initialValueRef.current);
      }
    };

    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener("storage", handleStorage);
    };
  }, [key]);

  return [value, setStoredValue] as const;
}

export default useLocalStorage;
