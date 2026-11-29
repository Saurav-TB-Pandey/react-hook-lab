import { useEffect, useState } from "react";

/**
 * Tracks the browser's active network connection status dynamically.
 * Updates in real-time if the user's internet connection drops or restores.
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
