import { useQuery } from "@tanstack/react-query";
import useAuth from "@/components/providers/auth-provider/hooks/use-auth";
import getChatConversations from "@/fetchers/chat/get-chat-conversations";
import { chatKeys } from "@/lib/chat";
import { retryChatQuery } from "@/lib/chat-sync";

export default function useChatConversations(workspaceId: string | undefined) {
  const { user } = useAuth();
  return useQuery({
    queryKey: chatKeys.conversations(user?.id ?? "", workspaceId ?? ""),
    queryFn: () => getChatConversations(workspaceId ?? ""),
    enabled: Boolean(user?.id && workspaceId),
    refetchOnMount: true,
    // The user socket patches this list; refetch only after a longer absence.
    staleTime: 60_000,
    retry: retryChatQuery,
  });
}
