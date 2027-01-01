import { windowId } from "@maki/libs";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { getApiUrl } from "@/fetchers/get-api-url";
import { authClient } from "@/lib/auth-client";
import {
  type ChatMessageEvent,
  catchUpChat,
  handleChatMessage,
  refreshChatAccess,
} from "@/lib/chat-sync";
import { refreshProjectAccess } from "@/lib/project-access-cache";

export function getUserWsUrl() {
  const base = getApiUrl("ws");
  const wsBase = base.replace(/^http/, "ws");
  return `${wsBase}/user?windowId=${encodeURIComponent(windowId)}`;
}

const BASE_DELAY = 1000;
// Keep trying for as long as the page is open: giving up would silently end
// chat and notification updates after a longer outage.
const MAX_DELAY = 30_000;
const WS_PING_INTERVAL_MS = 30_000;

/**
 * Maintains a user-scoped WebSocket connection for receiving user-targeted
 * real-time events (e.g. NOTIFICATION_CREATED, CHAT_MESSAGE_CREATED). Updates
 * TanStack Query caches as needed, so no polling is required.
 */
export function useUserWebSocket() {
  const queryClient = useQueryClient();
  const { data: session } = authClient.useSession();
  const wsRef = useRef<WebSocket | null>(null);
  const retriesRef = useRef(0);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pingIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!session?.user?.id) return;
    const userId = session.user.id;

    retriesRef.current = 0;

    function clearPing() {
      if (pingIntervalRef.current) {
        clearInterval(pingIntervalRef.current);
        pingIntervalRef.current = null;
      }
    }

    function connect() {
      const url = getUserWsUrl();
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        retriesRef.current = 0;
        catchUpChat(queryClient, userId);
        clearPing();
        pingIntervalRef.current = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "ping" }));
          }
        }, WS_PING_INTERVAL_MS);
      };

      ws.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data as string) as {
            type?: string;
            workspaceId?: string;
          };
          if (message.type === "CHAT_MESSAGE_CREATED") {
            handleChatMessage(queryClient, userId, message as ChatMessageEvent);
            return;
          }
          if (message.type === "CHAT_ACCESS_CHANGED" && message.workspaceId) {
            void refreshChatAccess(queryClient, userId, message.workspaceId);
            return;
          }
          if (
            message.type === "PROJECT_ACCESS_CHANGED" ||
            message.type === "PROJECT_ACCESS_REVOKED"
          ) {
            void refreshProjectAccess(
              queryClient,
              message.type === "PROJECT_ACCESS_REVOKED",
            );
            if (message.workspaceId) {
              void refreshChatAccess(queryClient, userId, message.workspaceId);
            }
            return;
          }
          if (message.type === "NOTIFICATION_CREATED") {
            queryClient.invalidateQueries({ queryKey: ["notifications"] });
          }
        } catch {
          // Ignore malformed messages
        }
      };

      ws.onclose = () => {
        clearPing();
        wsRef.current = null;

        const delay = Math.min(BASE_DELAY * 2 ** retriesRef.current, MAX_DELAY);
        retriesRef.current += 1;
        timeoutRef.current = setTimeout(connect, delay);
      };
    }

    function disconnect() {
      clearPing();
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
      const ws = wsRef.current;
      wsRef.current = null;
      if (ws) {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onclose = null; // prevent reconnect
        ws.close();
      }
    }

    // A socket that survived an outage can look open while delivering nothing.
    function reconnectNow() {
      disconnect();
      retriesRef.current = 0;
      connect();
    }

    connect();
    window.addEventListener("online", reconnectNow);

    return () => {
      window.removeEventListener("online", reconnectNow);
      disconnect();
    };
  }, [session?.user?.id, queryClient]);
}
