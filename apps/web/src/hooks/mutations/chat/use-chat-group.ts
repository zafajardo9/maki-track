import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import useAuth from "@/components/providers/auth-provider/hooks/use-auth";
import {
  addChatGroupMembers,
  createChatGroup,
  removeChatGroupMember,
  renameChatGroup,
} from "@/fetchers/chat/groups";
import { type ChatConversation, chatKeys } from "@/lib/chat";
import { refreshChatAccess } from "@/lib/chat-sync";
import { toast } from "@/lib/toast";

/** Creates a group and opens it. */
export function useCreateChatGroup(workspaceId: string) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const userId = user?.id ?? "";
  const client = useQueryClient();
  const navigate = useNavigate();

  return useMutation({
    mutationFn: (input: { name: string; userIds: string[] }) =>
      createChatGroup(workspaceId, input),
    onSuccess: (group) => {
      client.setQueryData(
        chatKeys.conversation({
          userId,
          workspaceId,
          conversationId: group.id,
        }),
        group,
      );
      void refreshChatAccess(client, userId, workspaceId);
      void navigate({
        to: "/dashboard/workspace/$workspaceId/chat",
        params: { workspaceId },
        search: { conversation: group.id },
      });
    },
    onError: () => toast.error(t("chat:errors.createGroup")),
  });
}

/** Changes to an existing group. Each one refreshes the list afterwards. */
export function useChatGroupActions({
  workspaceId,
  id: conversationId,
}: Pick<ChatConversation, "workspaceId" | "id">) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const userId = user?.id ?? "";
  const client = useQueryClient();
  const group = { workspaceId, conversationId };
  const options = {
    onSuccess: () => {
      void refreshChatAccess(client, userId, workspaceId);
    },
    onError: () => {
      toast.error(t("chat:errors.updateGroup"));
      // Someone else may have changed the group meanwhile.
      void refreshChatAccess(client, userId, workspaceId);
    },
  };

  const rename = useMutation({
    mutationFn: (name: string) => renameChatGroup(group, name),
    ...options,
  });
  const addMembers = useMutation({
    mutationFn: (userIds: string[]) => addChatGroupMembers(group, userIds),
    ...options,
  });
  const removeMember = useMutation({
    mutationFn: (removedId: string) => removeChatGroupMember(group, removedId),
    ...options,
  });
  return { rename, addMembers, removeMember };
}
