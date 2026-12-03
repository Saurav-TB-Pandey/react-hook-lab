import { useState, useEffect } from "react";

/**
 * Reads the local timezone from Intl.DateTimeFormat after mount (e.g., "America/New_York").
 * SSR and the first client render return null. The client requires a working Intl.DateTimeFormat;
 * exceptions from that API are not caught by this hook.
 *
 * @returns {string | null} The resolved timezone, or null before the mount effect runs.
 */
export function useTimezone(): string | null {
  const [timezone, setTimezone] = useState<string | null>(null);

  useEffect(() => {
    setTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone);
  }, []);

  return timezone;
}

export default useTimezone;
