import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, Lock, Settings2, SquareKanban } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import markChatRead from "@/fetchers/chat/mark-chat-read";
import useSendChatMessage from "@/hooks/mutations/chat/use-send-chat-message";
import useChatThread from "@/hooks/queries/chat/use-chat-thread";
import { useHasAttention, useIsOnline } from "@/hooks/use-browser-state";
import {
  type ChatConversation,
  type ChatTarget,
  conversationName,
} from "@/lib/chat";
import {
  isChatAccessError,
  setViewedConversation,
  updateCachedConversation,
} from "@/lib/chat-sync";
import { uploadChatFile } from "@/lib/upload-chat-file";
import useChatStore, { useChatCompose } from "@/store/chat";
import { ChatUnavailable } from "./chat-unavailable";
import { ConversationIcon } from "./conversation-icon";
import { GroupDetailsDialog } from "./group-details-dialog";
import { MessageComposer } from "./message-composer";
import { MessageList } from "./message-list";

type ConversationViewProps = {
  conversation: ChatConversation;
  workspaceName: string;
  userId: string;
  onBack: () => void;
  onOpenShared: () => void;
};

/** Must be keyed by conversation ID: its state belongs to one audience. */
export function ConversationView({
  conversation,
  workspaceName,
  userId,
  onBack,
  onOpenShared,
}: ConversationViewProps) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const isOnline = useIsOnline();
  const hasAttention = useHasAttention();
  const [atBottom, setAtBottom] = useState(true);
  const [areDetailsOpen, setAreDetailsOpen] = useState(false);
  const markedRef = useRef<string | null>(null);

  const { workspaceId, id: conversationId, kind, project } = conversation;
  const target: ChatTarget = { userId, workspaceId, conversationId };
  const thread = useChatThread(target);
  const { draft, outbox } = useChatCompose(target);
  const updateCompose = useChatStore((state) => state.update);
  const { send, retry, discard } = useSendChatMessage(conversationId);

  const lostAccess = isChatAccessError(thread.error);
  const messages = thread.data?.messages;
  const latest = messages?.at(-1);
  const isReading = atBottom && hasAttention && Boolean(messages);
  const needsMark =
    isReading &&
    latest !== undefined &&
    (conversation.hasUnread || latest.senderId !== userId);
  const latestId = latest?.id;

  useEffect(() => {
    setViewedConversation(isReading ? conversationId : null);
    return () => setViewedConversation(null);
  }, [isReading, conversationId]);

  useEffect(() => {
    if (!needsMark || !latestId || markedRef.current === latestId) return;
    markedRef.current = latestId;
    markChatRead({ workspaceId, conversationId, messageId: latestId }).then(
      () => {
        // Something newer may have arrived while this was being saved.
        if (markedRef.current === latestId) {
          updateCachedConversation(
            client,
            { userId, workspaceId, conversationId },
            { hasUnread: false },
          );
        }
      },
      () => {
        markedRef.current = null;
      },
    );
  }, [client, needsMark, latestId, userId, workspaceId, conversationId]);

  if (lostAccess) {
    return <ChatUnavailable onBack={onBack} onOpenShared={onOpenShared} />;
  }

  const name = conversationName(conversation, workspaceName);
  const copy = {
    shared: {
      audience: t("chat:conversation.sharedAudience"),
      empty: t("chat:conversation.sharedEmpty"),
      composer: t("chat:composer.sharedLabel", { name }),
    },
    project: {
      audience: t("chat:conversation.projectAudience"),
      empty: t("chat:conversation.projectEmpty"),
      composer: t("chat:composer.projectLabel", { name }),
    },
    group: {
      audience: t("chat:conversation.groupAudience"),
      empty: t("chat:conversation.groupEmpty"),
      composer: t("chat:composer.groupLabel", { name }),
    },
    direct: {
      audience: t("chat:conversation.directAudience", { name }),
      empty: t("chat:conversation.directEmpty", { name }),
      composer: t("chat:composer.directLabel", { name }),
    },
  }[kind];
  const isPrivate = kind === "direct" || kind === "group";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex shrink-0 items-center gap-3 border-b border-border px-4 py-2.5">
        <Button
          variant="ghost"
          size="icon"
          className="-ms-2 md:hidden"
          aria-label={t("chat:conversation.back")}
          onClick={onBack}
        >
          <ArrowLeft className="size-4" />
        </Button>
        <ConversationIcon conversation={conversation} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-sm font-semibold">{name}</h1>
          <p className="flex items-start gap-1 text-xs text-muted-foreground">
            {isPrivate ? (
              <Lock aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
            ) : null}
            {copy.audience}
          </p>
        </div>
        {kind === "group" ? (
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("chat:group.details")}
            title={t("chat:group.details")}
            onClick={() => setAreDetailsOpen(true)}
          >
            <Settings2 className="size-4" />
          </Button>
        ) : null}
        {project ? (
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("chat:conversation.openProject")}
            title={t("chat:conversation.openProject")}
            render={
              <Link
                to="/dashboard/workspace/$workspaceId/project/$projectId/board"
                params={{ workspaceId, projectId: project.id }}
              />
            }
          >
            <SquareKanban className="size-4" />
          </Button>
        ) : null}
      </header>

      {isOnline ? null : (
        <p
          role="status"
          className="shrink-0 border-b border-border bg-muted px-4 py-2 text-center text-xs"
        >
          {t("chat:conversation.offline")}
        </p>
      )}
      {isOnline && thread.isError && messages ? (
        <div
          role="alert"
          className="flex shrink-0 items-center justify-center gap-3 border-b border-border bg-muted px-4 py-1.5 text-xs"
        >
          {t("chat:conversation.refreshError")}
          <Button
            variant="outline"
            size="xs"
            onClick={() => void thread.refetch()}
          >
            {t("chat:conversation.tryAgain")}
          </Button>
        </div>
      ) : null}

      {messages ? (
        <MessageList
          label={t("chat:conversation.history", { name })}
          messages={messages}
          outbox={outbox}
          currentUserId={userId}
          hasOlder={thread.data?.hasOlder ?? false}
          olderStatus={thread.olderStatus}
          canRetry={conversation.canSend}
          empty={copy.empty}
          onLoadOlder={() => void thread.loadOlder()}
          onRetry={(item) => retry(target, item)}
          onDiscard={(requestId) => discard(target, requestId)}
          onAtBottomChange={setAtBottom}
        />
      ) : thread.isError ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-sm">
          <p role="alert">{t("chat:conversation.loadError")}</p>
          <Button variant="outline" onClick={() => void thread.refetch()}>
            {t("chat:conversation.tryAgain")}
          </Button>
        </div>
      ) : (
        <MessagesLoading />
      )}

      {conversation.canSend ? (
        <MessageComposer
          label={copy.composer}
          value={draft}
          onChange={(value) =>
            updateCompose(target, (current) => ({ ...current, draft: value }))
          }
          onSend={(body) => send(target, body)}
          onUpload={(file) => uploadChatFile(target, file)}
        />
      ) : (
        <p className="shrink-0 border-t border-border px-4 py-4 text-center text-sm text-muted-foreground">
          {t("chat:composer.peerLeft", { name })}
        </p>
      )}
      {kind === "group" ? (
        <GroupDetailsDialog
          group={conversation}
          userId={userId}
          open={areDetailsOpen}
          onClose={() => setAreDetailsOpen(false)}
          onLeft={onOpenShared}
        />
      ) : null}
    </div>
  );
}

function MessagesLoading() {
  const { t } = useTranslation();
  return (
    <div
      role="status"
      className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-end gap-4 p-4"
    >
      <span className="sr-only">{t("chat:conversation.loading")}</span>
      {["w-2/3", "w-1/2", "w-3/5"].map((width) => (
        <div key={width} className="flex gap-3">
          <Skeleton className="size-8 rounded-full" />
          <div className="flex-1 space-y-2 pt-1">
            <Skeleton className="h-3 w-28" />
            <Skeleton className={`h-3 ${width}`} />
          </div>
        </div>
      ))}
    </div>
  );
}
