import { useEffect, useRef } from "react";

// Keeps the group socket open and calls `refresh` when it (re)connects, when a stage event arrives and when the
// tab comes back. Events carry only their type: the state itself is always fetched from the API.
export function useStageSocket(group: string | number, refresh: () => void) {
  const latest = useRef(refresh);
  latest.current = refresh;
  useEffect(() => {
    let socket: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    let attempts = 0;
    const connect = () => {
      if (stopped) return;
      const protocol = location.protocol === "https:" ? "wss:" : "ws:";
      socket = new WebSocket(
        `${protocol}//${location.host}/api/groups/${group}/events`,
      );
      socket.onopen = () => {
        attempts = 0;
        latest.current();
      };
      socket.onmessage = (event) => {
        try {
          if (JSON.parse(event.data).type === "stage") latest.current();
        } catch {
          /* Ignore malformed events. */
        }
      };
      socket.onclose = () => {
        if (stopped) return;
        latest.current();
        timer = setTimeout(
          connect,
          Math.min(1000 * 2 ** attempts++, 15000) + Math.random() * 500,
        );
      };
      socket.onerror = () => socket?.close();
    };
    connect();
    const visible = () => {
      if (!document.hidden) latest.current();
    };
    document.addEventListener("visibilitychange", visible);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", visible);
      if (timer) clearTimeout(timer);
      socket?.close();
    };
  }, [group]);
}

export const reducedMotion = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;
