import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import useAuth from "@/components/providers/auth-provider/hooks/use-auth";
import { Button } from "@/components/ui/button";
import useChatConversation from "@/hooks/queries/chat/use-chat-conversation";
import useChatConversations from "@/hooks/queries/chat/use-chat-conversations";
import { allConversations } from "@/lib/chat";
import { isChatAccessError } from "@/lib/chat-sync";
import { cn } from "@/lib/cn";
import { ChatUnavailable } from "./chat-unavailable";
import { ConversationList } from "./conversation-list";
import { ConversationView } from "./conversation-view";
import { NewGroupDialog } from "./new-group-dialog";
import { NewMessageDialog } from "./new-message-dialog";

type ChatProps = {
  workspaceId: string;
  workspaceName: string;
  /** From the URL. Without one, the shared room is open. */
  conversationId: string | undefined;
};

export function Chat({
  workspaceId,
  workspaceName,
  conversationId,
}: ChatProps) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const userId = user?.id ?? "";
  const navigate = useNavigate();
  const viewportHeight = useVisualViewportHeight();
  const [isNewMessageOpen, setIsNewMessageOpen] = useState(false);
  const [isNewGroupOpen, setIsNewGroupOpen] = useState(false);
  // Small screens show the list or the conversation, never both.
  const [isListOpen, setIsListOpen] = useState(false);

  const conversations = useChatConversations(workspaceId);
  const list = conversations.data;
  const listed = list
    ? allConversations(list).find(
        (item) => item.id === (conversationId ?? list.shared.id),
      )
    : undefined;
  const needsLookup = Boolean(userId && list && conversationId && !listed);
  const lookup = useChatConversation(
    { userId, workspaceId, conversationId: conversationId ?? "" },
    needsLookup,
  );
  const active = listed ?? (needsLookup ? lookup.data : undefined);

  const open = (id: string | undefined) => {
    setIsListOpen(false);
    void navigate({
      to: "/dashboard/workspace/$workspaceId/chat",
      params: { workspaceId },
      search: { conversation: id },
    });
  };

  // Opening a chat from the dialog changes the URL; show it on small screens.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the conversation changes
  useEffect(() => setIsListOpen(false), [conversationId]);

  if (isChatAccessError(conversations.error)) {
    return (
      <div className="flex flex-col items-center gap-2 px-6 py-24 text-center">
        <h1 className="text-sm font-semibold">
          {t("chat:conversation.noAccessTitle")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t("chat:conversation.noAccessDescription")}
        </p>
      </div>
    );
  }

  if (!list || !userId) {
    return (
      <div className="flex flex-col items-center gap-3 px-6 py-24 text-sm">
        {conversations.isError ? (
          <>
            <p role="alert">{t("chat:conversation.loadError")}</p>
            <Button
              variant="outline"
              onClick={() => void conversations.refetch()}
            >
              {t("chat:conversation.tryAgain")}
            </Button>
          </>
        ) : (
          <p role="status" className="text-muted-foreground">
            {conversations.fetchStatus === "paused"
              ? t("chat:conversation.offline")
              : t("chat:conversation.loading")}
          </p>
        )}
      </div>
    );
  }

  // A new direct thread is not listed until its first message. Show it here so
  // the person who opened it can see where they are.
  const direct =
    active?.kind === "direct" && !listed
      ? [active, ...list.direct]
      : list.direct;

  return (
    <div
      className="flex min-h-0"
      // The page scrolls as a whole, so chat sets its own height: the visible
      // viewport minus the layout's margins, borders, and header bar.
      style={{ height: `calc(${viewportHeight} - 3.5rem - 2px)` }}
    >
      <ConversationList
        workspaceName={workspaceName}
        list={{ ...list, direct }}
        activeId={active?.id}
        onSelect={(item) => open(item.kind === "shared" ? undefined : item.id)}
        onNewGroup={() => setIsNewGroupOpen(true)}
        onNewMessage={() => setIsNewMessageOpen(true)}
        className={cn(
          "w-full shrink-0 border-border md:flex md:w-60 md:border-e",
          !isListOpen && "max-md:hidden",
        )}
      />
      <div className={cn("min-w-0 flex-1", isListOpen && "max-md:hidden")}>
        {active ? (
          <ConversationView
            key={`${userId}:${workspaceId}:${active.id}`}
            conversation={active}
            workspaceName={workspaceName}
            userId={userId}
            onBack={() => setIsListOpen(true)}
            onOpenShared={() => open(undefined)}
          />
        ) : lookup.isError && isChatAccessError(lookup.error) ? (
          <ChatUnavailable
            onBack={() => setIsListOpen(true)}
            onOpenShared={() => open(undefined)}
          />
        ) : lookup.isError ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-sm">
            <p role="alert">{t("chat:conversation.loadError")}</p>
            <Button variant="outline" onClick={() => void lookup.refetch()}>
              {t("chat:conversation.tryAgain")}
            </Button>
          </div>
        ) : (
          <p
            role="status"
            className="flex h-full items-center justify-center text-sm text-muted-foreground"
          >
            {t("chat:conversation.loading")}
          </p>
        )}
      </div>
      <NewMessageDialog
        workspaceId={workspaceId}
        open={isNewMessageOpen}
        onClose={() => setIsNewMessageOpen(false)}
      />
      <NewGroupDialog
        workspaceId={workspaceId}
        open={isNewGroupOpen}
        onClose={() => setIsNewGroupOpen(false)}
      />
    </div>
  );
}

// On-screen keyboards shrink only the visual viewport. Following it keeps Send
// above the keyboard.
function useVisualViewportHeight() {
  const [height, setHeight] = useState("100dvh");
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () =>
      // Pinch zoom also shrinks the visual viewport; ignore that.
      setHeight(
        viewport.scale === 1 ? `${Math.round(viewport.height)}px` : "100dvh",
      );
    update();
    viewport.addEventListener("resize", update);
    return () => viewport.removeEventListener("resize", update);
  }, []);
  return height;
}
