import type { QueryClient, QueryKey } from "@tanstack/react-query";
import getChatConversations from "@/fetchers/chat/get-chat-conversations";
import getChatMessages from "@/fetchers/chat/get-chat-messages";
import {
  allConversations,
  type ChatConversation,
  type ChatConversationList,
  type ChatMessage,
  type ChatTarget,
  type ChatThread,
  chatKeys,
  mergeMessages,
  sortByActivity,
} from "@/lib/chat";
import { HttpError } from "@/lib/http-error";
import useChatStore from "@/store/chat";

// Beyond this many missed pages, show the latest page instead of replaying.
const MAX_CATCH_UP_PAGES = 10;

export function isChatAccessError(error: unknown): boolean {
  return (
    error instanceof HttpError && (error.status === 403 || error.status === 404)
  );
}

// A refusal will not change on a retry; a dropped connection might.
export function retryChatQuery(failureCount: number, error: unknown) {
  if (error instanceof HttpError && error.status < 500) return false;
  return failureCount < 2;
}

/**
 * Loads the latest page, or only what is missing when a thread is cached.
 * The cache is read again after each request because sends and older pages can
 * be merged into it meanwhile.
 */
export async function fetchChatThread(
  client: QueryClient,
  target: ChatTarget,
): Promise<ChatThread> {
  const key = chatKeys.thread(target);
  const { workspaceId, conversationId } = target;
  const cached = client.getQueryData<ChatThread>(key);

  if (cached?.cursor) {
    const missed: ChatMessage[] = [];
    let cursor = cached.cursor;
    for (let page = 0; page < MAX_CATCH_UP_PAGES; page += 1) {
      const { messages, hasMore } = await getChatMessages({
        workspaceId,
        conversationId,
        after: cursor,
      });
      missed.push(...messages);
      cursor = messages.at(-1)?.id ?? cursor;
      if (!hasMore) {
        const current = client.getQueryData<ChatThread>(key) ?? cached;
        return {
          ...current,
          messages: mergeMessages(current.messages, missed),
          cursor,
        };
      }
    }
  }

  const latest = await getChatMessages({ workspaceId, conversationId });
  const current = client.getQueryData<ChatThread>(key);
  return {
    // A thread without a cursor holds only own sends, which are safe to keep.
    messages:
      current && !current.cursor
        ? mergeMessages(latest.messages, current.messages)
        : latest.messages,
    hasOlder: latest.hasMore,
    cursor: latest.messages.at(-1)?.id ?? null,
  };
}

const refreshing = new Map<string, boolean>();

/**
 * Refreshes a thread once, and once more if asked again meanwhile, so a burst
 * of messages neither floods the API nor leaves the last one behind.
 */
export async function refreshChatThread(client: QueryClient, key: QueryKey) {
  const id = JSON.stringify(key);
  if (refreshing.has(id)) {
    refreshing.set(id, true);
    return;
  }
  try {
    do {
      // Refetching joins a first load already in flight, which may have read
      // the history before this message was stored. Go again in that case.
      const state = client.getQueryState(key);
      refreshing.set(
        id,
        state?.fetchStatus === "fetching" && state.data === undefined,
      );
      await client.refetchQueries({
        queryKey: key,
        exact: true,
        type: "active",
      });
    } while (refreshing.get(id));
  } finally {
    refreshing.delete(id);
  }
}

export function updateCachedConversation(
  client: QueryClient,
  target: ChatTarget,
  change: Partial<Pick<ChatConversation, "hasUnread" | "lastMessageAt">>,
) {
  const apply = (conversation: ChatConversation) =>
    conversation.id === target.conversationId
      ? { ...conversation, ...change }
      : conversation;
  client.setQueryData<ChatConversationList>(
    chatKeys.conversations(target.userId, target.workspaceId),
    (list) =>
      list && {
        shared: apply(list.shared),
        projects: list.projects.map(apply),
        groups: sortByActivity(list.groups.map(apply)),
        direct: sortByActivity(list.direct.map(apply)),
      },
  );
}

/** Adds a stored own message. The cursor stays put; see ChatThread. */
export function addSentMessage(
  client: QueryClient,
  target: ChatTarget,
  message: ChatMessage,
) {
  client.setQueryData<ChatThread>(
    chatKeys.thread(target),
    (thread) =>
      thread && {
        ...thread,
        messages: mergeMessages(thread.messages, [message]),
      },
  );
}

// The conversation whose newest messages are on screen right now, if any.
let viewing: string | null = null;
export function setViewedConversation(conversationId: string | null) {
  viewing = conversationId;
}

export type ChatMessageEvent = {
  type: "CHAT_MESSAGE_CREATED";
  workspaceId: string;
  conversationId: string;
  messageId: string;
  senderId: string;
  createdAt: string;
};

export function handleChatMessage(
  client: QueryClient,
  userId: string,
  event: ChatMessageEvent,
) {
  const { workspaceId, conversationId } = event;
  const target = { userId, workspaceId, conversationId };
  const listKey = chatKeys.conversations(userId, workspaceId);
  const list = client.getQueryData<ChatConversationList>(listKey);
  const known =
    list && allConversations(list).some((item) => item.id === conversationId);

  // Patching keeps one room message from making every member refetch.
  if (known) {
    const seen = event.senderId === userId || viewing === conversationId;
    updateCachedConversation(client, target, {
      lastMessageAt: event.createdAt,
      ...(seen ? {} : { hasUnread: true }),
    });
  } else {
    void client.invalidateQueries({ queryKey: listKey });
  }
  void refreshChatThread(client, chatKeys.thread(target));
}

/** Recovers whatever was missed while the socket was down. */
export function catchUpChat(client: QueryClient, userId: string) {
  for (const query of client.getQueryCache().findAll({
    queryKey: chatKeys.user(userId),
    type: "active",
  })) {
    if (query.queryKey[3] === "thread") {
      void refreshChatThread(client, query.queryKey);
    } else {
      void client.invalidateQueries({ queryKey: query.queryKey, exact: true });
    }
  }
}

/**
 * Membership of the workspace, a project, or a group may have changed for this
 * user or for a coworker. If this user lost the workspace, drop every cached
 * message and draft from it. Otherwise drop the history of conversations that
 * are no longer listed.
 */
export async function refreshChatAccess(
  client: QueryClient,
  userId: string,
  workspaceId: string,
) {
  const queryKey = chatKeys.workspace(userId, workspaceId);
  if (client.getQueryCache().findAll({ queryKey }).length === 0) return;
  try {
    const list = await client.fetchQuery({
      queryKey: chatKeys.conversations(userId, workspaceId),
      queryFn: () => getChatConversations(workspaceId),
      staleTime: 0,
      retry: retryChatQuery,
    });
    void client.invalidateQueries({
      queryKey: [...queryKey, "conversation"],
    });
    const listed = new Set(allConversations(list).map((item) => item.id));
    const isUnlisted = (query: { queryKey: QueryKey }) =>
      !listed.has(String(query.queryKey[4]));
    const threads = {
      queryKey: [...queryKey, "thread"],
      predicate: isUnlisted,
    };
    client.removeQueries({ ...threads, type: "inactive" });
    // An unlisted thread can still be legitimate, such as a direct chat without
    // messages. Resetting asks the API, which refuses if access is gone.
    void client.resetQueries({ ...threads, type: "active" });
  } catch (error) {
    if (!isChatAccessError(error)) return;
    useChatStore.getState().clearWorkspace(userId, workspaceId);
    await client.cancelQueries({ queryKey });
    client.removeQueries({ queryKey, type: "inactive" });
    // Resetting empties what is on screen; its refetch is refused by the API.
    void client.resetQueries({ queryKey, type: "active" });
  }
}
