import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import useAuth from "@/components/providers/auth-provider/hooks/use-auth";
import openDirectConversation from "@/fetchers/chat/open-direct-conversation";
import { chatKeys } from "@/lib/chat";
import { toast } from "@/lib/toast";

/** Opens the private thread with a coworker, creating it the first time. */
export default function useMessageCoworker(workspaceId: string) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const client = useQueryClient();
  const navigate = useNavigate();

  return useMutation({
    mutationFn: (userId: string) =>
      openDirectConversation({ workspaceId, userId }),
    onSuccess: (conversation) => {
      client.setQueryData(
        chatKeys.conversation({
          userId: user?.id ?? "",
          workspaceId,
          conversationId: conversation.id,
        }),
        conversation,
      );
      void navigate({
        to: "/dashboard/workspace/$workspaceId/chat",
        params: { workspaceId },
        search: { conversation: conversation.id },
      });
    },
    onError: () => toast.error(t("chat:errors.openDirect")),
  });
}
