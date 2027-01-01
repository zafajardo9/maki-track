import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import sendChatMessage from "@/fetchers/chat/send-chat-message";
import { type ChatTarget, chatKeys, createRequestId } from "@/lib/chat";
import {
  addSentMessage,
  isChatAccessError,
  refreshChatAccess,
  refreshChatThread,
  updateCachedConversation,
} from "@/lib/chat-sync";
import useChatStore, { type OutgoingMessage } from "@/store/chat";

type Send = { target: ChatTarget; requestId: string; body: string };

/**
 * Sends and retries. Every step reads the destination from the send itself,
 * never from the conversation that happens to be open.
 */
export default function useSendChatMessage(conversationId: string) {
  const client = useQueryClient();
  const update = useChatStore((state) => state.update);

  const { mutate } = useMutation({
    // One at a time per conversation, so messages arrive in the order typed.
    scope: { id: `chat-send:${conversationId}` },
    // Fail straight away offline, where the user can see it and retry.
    networkMode: "always",
    mutationFn: ({ target, requestId, body }: Send) =>
      sendChatMessage({
        workspaceId: target.workspaceId,
        conversationId: target.conversationId,
        requestId,
        body,
      }),
    onSuccess: (message, { target, requestId }) => {
      addSentMessage(client, target, message);
      update(target, (current) => ({
        ...current,
        outbox: current.outbox.filter((item) => item.requestId !== requestId),
      }));
      updateCachedConversation(client, target, {
        lastMessageAt: message.createdAt,
      });
      void refreshChatThread(client, chatKeys.thread(target));
    },
    onError: (error, { target, requestId }) => {
      update(target, (current) => ({
        ...current,
        outbox: current.outbox.map((item) =>
          item.requestId === requestId ? { ...item, status: "failed" } : item,
        ),
      }));
      if (isChatAccessError(error)) {
        void refreshChatAccess(client, target.userId, target.workspaceId);
      }
    },
  });

  const send = useCallback(
    (target: ChatTarget, body: string) => {
      const requestId = createRequestId();
      update(target, (current) => ({
        draft: "",
        outbox: [...current.outbox, { requestId, body, status: "sending" }],
      }));
      mutate({ target, requestId, body });
    },
    [mutate, update],
  );

  const retry = useCallback(
    (target: ChatTarget, { requestId, body }: OutgoingMessage) => {
      update(target, (current) => ({
        ...current,
        outbox: current.outbox.map((item) =>
          item.requestId === requestId ? { ...item, status: "sending" } : item,
        ),
      }));
      // The same request ID: if the first attempt was stored, it is returned.
      mutate({ target, requestId, body });
    },
    [mutate, update],
  );

  const discard = useCallback(
    (target: ChatTarget, requestId: string) =>
      update(target, (current) => ({
        ...current,
        outbox: current.outbox.filter((item) => item.requestId !== requestId),
      })),
    [update],
  );

  return { send, retry, discard };
}
