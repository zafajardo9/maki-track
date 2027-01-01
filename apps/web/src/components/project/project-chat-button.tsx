import { useNavigate } from "@tanstack/react-router";
import { MessageSquare } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import useChatConversations from "@/hooks/queries/chat/use-chat-conversations";
import { toast } from "@/lib/toast";

/** Opens the project's chat room, with a dot when it has new messages. */
export function ProjectChatButton({
  workspaceId,
  projectId,
}: {
  workspaceId: string;
  projectId: string;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data, refetch } = useChatConversations(workspaceId);
  const room = data?.projects.find((item) => item.project?.id === projectId);

  const open = async () => {
    // A project created moments ago is not in the cached list yet.
    const found =
      room ??
      (await refetch()).data?.projects.find(
        (item) => item.project?.id === projectId,
      );
    if (!found) {
      toast.error(t("chat:errors.openProject"));
      return;
    }
    void navigate({
      to: "/dashboard/workspace/$workspaceId/chat",
      params: { workspaceId },
      search: { conversation: found.id },
    });
  };

  return (
    <Button
      variant="ghost"
      size="sm"
      className="gap-1.5 text-muted-foreground hover:text-foreground"
      title={t("chat:project.open")}
      onClick={() => void open()}
    >
      <MessageSquare className="size-3.5" />
      <span className="max-sm:sr-only">{t("navigation:sidebar.chat")}</span>
      {room?.hasUnread ? (
        <>
          <span
            aria-hidden="true"
            className="size-2 shrink-0 rounded-full bg-primary"
          />
          <span className="sr-only">{t("chat:list.newMessages")}</span>
        </>
      ) : null}
    </Button>
  );
}
