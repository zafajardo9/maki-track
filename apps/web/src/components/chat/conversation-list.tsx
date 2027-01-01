import { SquarePen, Users } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import type { ChatConversation } from "@/lib/chat";
import { cn } from "@/lib/cn";
import { ChatAvatar } from "./chat-avatar";

type ConversationListProps = {
  workspaceName: string;
  shared: ChatConversation;
  direct: ChatConversation[];
  activeId: string | undefined;
  onSelect: (conversation: ChatConversation) => void;
  onNewMessage: () => void;
  className?: string;
};

export function ConversationList({
  workspaceName,
  shared,
  direct,
  activeId,
  onSelect,
  onNewMessage,
  className,
}: ConversationListProps) {
  const { t } = useTranslation();

  const item = (
    conversation: ChatConversation,
    name: string,
    icon: ReactNode,
  ) => (
    <li key={conversation.id}>
      <button
        type="button"
        aria-current={conversation.id === activeId ? "true" : undefined}
        onClick={() => onSelect(conversation)}
        className={cn(
          "flex h-11 w-full items-center gap-2.5 rounded-md px-2 text-left text-sm outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring md:h-9",
          conversation.id === activeId && "bg-accent",
          conversation.hasUnread && "font-semibold",
        )}
      >
        {icon}
        <span className="min-w-0 flex-1 truncate">{name}</span>
        {conversation.hasUnread ? (
          <>
            <span
              aria-hidden="true"
              className="size-2 shrink-0 rounded-full bg-primary"
            />
            <span className="sr-only">{t("chat:list.newMessages")}</span>
          </>
        ) : null}
      </button>
    </li>
  );

  return (
    <nav
      aria-label={t("chat:list.label")}
      className={cn("flex min-h-0 flex-col overflow-y-auto p-2", className)}
    >
      <ul>
        {item(
          shared,
          workspaceName,
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <Users aria-hidden="true" className="size-3.5" />
          </span>,
        )}
      </ul>

      <div className="mt-3 flex items-center justify-between ps-2">
        <h2 className="text-xs font-medium text-muted-foreground">
          {t("chat:list.directMessages")}
        </h2>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("chat:list.newMessage")}
          title={t("chat:list.newMessage")}
          onClick={onNewMessage}
        >
          <SquarePen className="size-4" />
        </Button>
      </div>
      {direct.length > 0 ? (
        <ul className="mt-1">
          {direct.map((conversation) =>
            item(
              conversation,
              conversation.peer?.name ?? "",
              <ChatAvatar
                name={conversation.peer?.name ?? ""}
                image={conversation.peer?.image ?? null}
                className="size-6"
              />,
            ),
          )}
        </ul>
      ) : (
        <p className="px-2 py-1.5 text-xs text-muted-foreground">
          {t("chat:list.empty")}
        </p>
      )}
    </nav>
  );
}
