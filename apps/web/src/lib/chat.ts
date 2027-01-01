import type { client } from "@maki/libs";
import type { InferResponseType } from "hono/client";

type ChatClient = (typeof client)["chat"][":workspaceId"];

export type ChatConversationList = InferResponseType<
  ChatClient["conversations"]["$get"],
  200
>;
export type ChatConversation = ChatConversationList["shared"];
export type ChatPerson = ChatConversation["members"][number];
export type ChatMessage = InferResponseType<
  ChatClient["conversations"][":conversationId"]["messages"]["$post"],
  200
>;

/** Everything that decides who reads a message. Captured once per send. */
export type ChatTarget = {
  userId: string;
  workspaceId: string;
  conversationId: string;
};

export type ChatThread = {
  /** Loaded messages, oldest first, without gaps up to `cursor`. */
  messages: ChatMessage[];
  hasOlder: boolean;
  /**
   * Newest message received from the server's history. The user's own send can
   * be merged past it, so it is tracked apart from the last message: catching
   * up from there would skip a coworker's message stored just before.
   */
  cursor: string | null;
};

// Keep in step with CHAT_MESSAGE_MAX_LENGTH in apps/api/src/chat/schema.ts.
export const CHAT_MESSAGE_MAX_LENGTH = 4000;
// Keep in step with CHAT_GROUP_NAME_MAX_LENGTH in apps/api/src/chat/schema.ts.
export const CHAT_GROUP_NAME_MAX_LENGTH = 80;
export const CHAT_PAGE_SIZE = 50;
const GROUP_WINDOW_MS = 5 * 60 * 1000;

export const chatKeys = {
  user: (userId: string) => ["chat", userId] as const,
  workspace: (userId: string, workspaceId: string) =>
    ["chat", userId, workspaceId] as const,
  conversations: (userId: string, workspaceId: string) =>
    ["chat", userId, workspaceId, "conversations"] as const,
  conversation: (target: ChatTarget) =>
    [
      "chat",
      target.userId,
      target.workspaceId,
      "conversation",
      target.conversationId,
    ] as const,
  thread: (target: ChatTarget) =>
    [
      "chat",
      target.userId,
      target.workspaceId,
      "thread",
      target.conversationId,
    ] as const,
};

/** Merges by message ID and restores the server's chronological order. */
export function mergeMessages(
  current: ChatMessage[],
  incoming: ChatMessage[],
): ChatMessage[] {
  const byId = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort(
    (a, b) =>
      new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() ||
      (a.id < b.id ? -1 : 1),
  );
}

export function trimThread(thread: ChatThread): ChatThread {
  if (thread.messages.length <= CHAT_PAGE_SIZE) return thread;
  return {
    ...thread,
    messages: thread.messages.slice(-CHAT_PAGE_SIZE),
    hasOlder: true,
  };
}

export function allConversations(
  list: ChatConversationList,
): ChatConversation[] {
  return [list.shared, ...list.projects, ...list.groups, ...list.direct];
}

export function conversationName(
  conversation: ChatConversation,
  workspaceName: string,
): string {
  return (
    conversation.peer?.name ??
    conversation.name ??
    conversation.project?.name ??
    workspaceName
  );
}

// Brand-new groups have no messages yet and come first, as in the API.
export function sortByActivity(conversations: ChatConversation[]) {
  const time = (conversation: ChatConversation) =>
    conversation.lastMessageAt
      ? new Date(conversation.lastMessageAt).getTime()
      : Number.MAX_SAFE_INTEGER;
  return [...conversations].sort((a, b) => time(b) - time(a));
}

export type ChatMessageRow = {
  message: ChatMessage;
  startsDay: boolean;
  startsGroup: boolean;
};

/** Marks local-day boundaries and runs of messages from the same sender. */
export function groupMessages(messages: ChatMessage[]): ChatMessageRow[] {
  return messages.map((message, index) => {
    const previous = messages[index - 1];
    const sentAt = new Date(message.createdAt);
    const previousAt = previous ? new Date(previous.createdAt) : null;
    const startsDay = previousAt?.toDateString() !== sentAt.toDateString();
    const startsGroup =
      startsDay ||
      previous?.senderId !== message.senderId ||
      previous?.senderName !== message.senderName ||
      sentAt.getTime() - (previousAt?.getTime() ?? 0) > GROUP_WINDOW_MS;
    return { message, startsDay, startsGroup };
  });
}

export function createRequestId(): string {
  // crypto.randomUUID is missing on plain-HTTP self-hosted installs;
  // getRandomValues is not.
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
