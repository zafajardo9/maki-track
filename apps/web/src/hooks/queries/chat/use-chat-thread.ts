import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import getChatMessages from "@/fetchers/chat/get-chat-messages";
import {
  type ChatTarget,
  type ChatThread,
  chatKeys,
  mergeMessages,
  trimThread,
} from "@/lib/chat";
import { fetchChatThread, retryChatQuery } from "@/lib/chat-sync";

/** Mount once per conversation: key the component by conversation ID. */
export default function useChatThread({
  userId,
  workspaceId,
  conversationId,
}: ChatTarget) {
  const client = useQueryClient();
  const [olderStatus, setOlderStatus] = useState<"idle" | "loading" | "failed">(
    "idle",
  );

  const query = useQuery({
    queryKey: chatKeys.thread({ userId, workspaceId, conversationId }),
    queryFn: () =>
      fetchChatThread(client, { userId, workspaceId, conversationId }),
    refetchOnMount: "always",
    retry: retryChatQuery,
  });

  const loadOlder = useCallback(async () => {
    const key = chatKeys.thread({ userId, workspaceId, conversationId });
    const before = client.getQueryData<ChatThread>(key)?.messages[0]?.id;
    if (!before) return;
    setOlderStatus("loading");
    try {
      const page = await getChatMessages({
        workspaceId,
        conversationId,
        before,
      });
      client.setQueryData<ChatThread>(key, (thread) =>
        // Ignore the page if the start of the thread moved meanwhile.
        thread?.messages[0]?.id === before
          ? {
              ...thread,
              messages: mergeMessages(page.messages, thread.messages),
              hasOlder: page.hasMore,
            }
          : thread,
      );
      setOlderStatus("idle");
    } catch {
      setOlderStatus("failed");
    }
  }, [client, userId, workspaceId, conversationId]);

  // Keep only the newest page once the reader leaves a long history.
  useEffect(
    () => () => {
      client.setQueryData<ChatThread>(
        chatKeys.thread({ userId, workspaceId, conversationId }),
        (thread) => thread && trimThread(thread),
      );
    },
    [client, userId, workspaceId, conversationId],
  );

  return { ...query, loadOlder, olderStatus };
}
