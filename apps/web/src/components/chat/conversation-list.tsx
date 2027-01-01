import { ChevronRight, Plus, SquarePen } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  type ChatConversation,
  type ChatConversationList,
  conversationName,
} from "@/lib/chat";
import { cn } from "@/lib/cn";
import {
  type ChatSection,
  useUserPreferencesStore,
} from "@/store/user-preferences";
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
          conversation.id === activeId && "bg-accent font-medium",
          conversation.hasUnread && "font-semibold",
        )}
      >
        <ConversationIcon conversation={conversation} className="size-6" />
        <span className="min-w-0 flex-1 truncate">
          {conversationName(conversation, workspaceName)}
        </span>
        {conversation.hasUnread ? <UnreadDot /> : null}
      </button>
    </li>
  );

  return (
    <nav
      aria-label={t("chat:list.label")}
      className={cn("flex min-h-0 flex-col overflow-y-auto p-2", className)}
    >
      <ul className="border-b border-border pb-2">{item(list.shared)}</ul>

      {list.projects.length > 0 ? (
        <Section
          id="projects"
          title={t("chat:list.projects")}
          conversations={list.projects}
          renderItem={item}
        />
      ) : null}

      <Section
        id="groups"
        title={t("chat:list.groups")}
        conversations={list.groups}
        renderItem={item}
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
      />

      <Section
        id="direct"
        title={t("chat:list.directMessages")}
        conversations={list.direct}
        renderItem={item}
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
      />
    </nav>
  );
}

function UnreadDot() {
  const { t } = useTranslation();
  return (
    <>
      <span
        aria-hidden="true"
        className="size-2 shrink-0 rounded-full bg-primary"
      />
      <span className="sr-only">{t("chat:list.newMessages")}</span>
    </>
  );
}

/** Folds away to make room for the others. The choice is remembered. */
function Section({
  id,
  title,
  conversations,
  renderItem,
  action,
  empty,
}: {
  id: ChatSection;
  title: string;
  conversations: ChatConversation[];
  renderItem: (conversation: ChatConversation) => ReactNode;
  action?: ReactNode;
  empty?: string;
}) {
  const isOpen = useUserPreferencesStore(
    (state) => !state.collapsedChatSections.includes(id),
  );
  const setOpen = useUserPreferencesStore((state) => state.setChatSectionOpen);
  // A folded section must not hide that something new arrived.
  const hasHiddenUnread =
    !isOpen && conversations.some((conversation) => conversation.hasUnread);

  return (
    <Collapsible
      open={isOpen}
      onOpenChange={(open) => setOpen(id, open)}
      className="mt-2"
    >
      <div className="flex items-center gap-1">
        <h2 className="min-w-0 flex-1">
          <CollapsibleTrigger className="flex h-9 w-full items-center gap-1.5 rounded-md px-1 text-left text-xs font-semibold text-foreground outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring data-panel-open:[&_svg]:rotate-90 md:h-7">
            <ChevronRight
              aria-hidden="true"
              className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none"
            />
            <span className="truncate">{title}</span>
            {conversations.length > 0 ? (
              <span className="font-normal text-muted-foreground tabular-nums">
                {conversations.length}
              </span>
            ) : null}
            {hasHiddenUnread ? <UnreadDot /> : null}
          </CollapsibleTrigger>
        </h2>
        {action}
      </div>
      <CollapsiblePanel>
        {conversations.length > 0 ? (
          <ul className="ps-3 pt-0.5">{conversations.map(renderItem)}</ul>
        ) : (
          <p className="py-1.5 ps-6 text-xs text-muted-foreground">{empty}</p>
        )}
      </CollapsiblePanel>
    </Collapsible>
  );
}
