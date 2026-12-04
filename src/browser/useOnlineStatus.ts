import { useEffect, useState } from "react";

/**
 * Tracks navigator.onLine and the browser's online/offline events, not actual server reachability.
 * SSR and the first client render return true; the browser value is read after mount.
 *
 * @returns boolean `true` if online, `false` if offline.
 *
 * @example
 * ```tsx
 * const isOnline = useOnlineStatus();
 * return <div>{isOnline ? "Online" : "Offline"}</div>;
 * ```
 */
export const useOnlineStatus = () => {
  // Start `true` on both server and client so hydration matches; the real status is read on mount.
  const [isOnline, setIsOnline] = useState(true);

  useEffect(() => {
    if (typeof window === "undefined") return;

    if (typeof navigator !== "undefined" && typeof navigator.onLine === "boolean") {
      setIsOnline(navigator.onLine);
    }

    const goOnline = () => setIsOnline(true);

    const goOffline = () => setIsOnline(false);

    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);

    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  return isOnline;
};
