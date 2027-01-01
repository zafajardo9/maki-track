import { Plus, SquarePen } from "lucide-react";
import { type ReactNode, useId } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  type ChatConversation,
  type ChatConversationList,
  conversationName,
} from "@/lib/chat";
import { cn } from "@/lib/cn";
import { ConversationIcon } from "./conversation-icon";

type ConversationListProps = {
  workspaceName: string;
  list: ChatConversationList;
  activeId: string | undefined;
  onSelect: (conversation: ChatConversation) => void;
  onNewGroup: () => void;
  onNewMessage: () => void;
  className?: string;
};

export function ConversationList({
  workspaceName,
  list,
  activeId,
  onSelect,
  onNewGroup,
  onNewMessage,
  className,
}: ConversationListProps) {
  const { t } = useTranslation();

  const item = (conversation: ChatConversation) => (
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
        <ConversationIcon conversation={conversation} className="size-6" />
        <span className="min-w-0 flex-1 truncate">
          {conversationName(conversation, workspaceName)}
        </span>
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
      <ul>{item(list.shared)}</ul>

      {list.projects.length > 0 ? (
        <Section title={t("chat:list.projects")}>
          {list.projects.map(item)}
        </Section>
      ) : null}

      <Section
        title={t("chat:list.groups")}
        empty={t("chat:list.noGroups")}
        action={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t("chat:list.newGroup")}
            title={t("chat:list.newGroup")}
            onClick={onNewGroup}
          >
            <Plus className="size-4" />
          </Button>
        }
      >
        {list.groups.map(item)}
      </Section>

      <Section
        title={t("chat:list.directMessages")}
        empty={t("chat:list.empty")}
        action={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t("chat:list.newMessage")}
            title={t("chat:list.newMessage")}
            onClick={onNewMessage}
          >
            <SquarePen className="size-4" />
          </Button>
        }
      >
        {list.direct.map(item)}
      </Section>
    </nav>
  );
}

function Section({
  title,
  action,
  empty,
  children,
}: {
  title: string;
  action?: ReactNode;
  empty?: string;
  children: ReactNode[];
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="mt-3">
      <div className="flex min-h-7 items-center justify-between ps-2">
        <h2
          id={headingId}
          className="text-xs font-medium text-muted-foreground"
        >
          {title}
        </h2>
        {action}
      </div>
      {children.length > 0 ? (
        <ul className="mt-1">{children}</ul>
      ) : (
        <p className="px-2 py-1.5 text-xs text-muted-foreground">{empty}</p>
      )}
    </section>
  );
}
