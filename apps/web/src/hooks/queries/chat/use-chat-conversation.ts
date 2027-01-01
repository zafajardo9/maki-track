import { useQuery } from "@tanstack/react-query";
import getChatConversation from "@/fetchers/chat/get-chat-conversation";
import { type ChatTarget, chatKeys } from "@/lib/chat";
import { retryChatQuery } from "@/lib/chat-sync";

/** A conversation missing from the list, such as a new one without messages. */
export default function useChatConversation(
  target: ChatTarget,
  enabled: boolean,
) {
  return useQuery({
    queryKey: chatKeys.conversation(target),
    queryFn: () => getChatConversation(target),
    enabled,
    refetchOnMount: "always",
    retry: retryChatQuery,
  });
}
