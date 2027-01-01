import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getChatMessages = vi.fn();
const getChatConversations = vi.fn();

vi.mock("@/fetchers/chat/get-chat-messages", () => ({
  default: (input: unknown) => getChatMessages(input),
}));
vi.mock("@/fetchers/chat/get-chat-conversations", () => ({
  default: (input: unknown) => getChatConversations(input),
}));

import {
  type ChatConversation,
  type ChatConversationList,
  type ChatMessage,
  type ChatThread,
  chatKeys,
  createRequestId,
  groupMessages,
  mergeMessages,
  trimThread,
} from "@/lib/chat";
import {
  addSentMessage,
  fetchChatThread,
  handleChatMessage,
  refreshChatAccess,
  refreshChatThread,
  setViewedConversation,
} from "@/lib/chat-sync";
import { HttpError } from "@/lib/http-error";
import useChatStore from "@/store/chat";

const target = { userId: "me", workspaceId: "w1", conversationId: "c1" };
const key = chatKeys.thread(target);

function message(index: number, senderId = "bob"): ChatMessage {
  return {
    id: `m${index}`,
    conversationId: "c1",
    senderId,
    senderName: senderId,
    senderImage: null,
    body: `Message ${index}`,
    requestId: null,
    createdAt: new Date(Date.UTC(2026, 0, 5, 12, 0, index)).toISOString(),
  };
}

function conversation(
  id: string,
  kind: ChatConversation["kind"],
  lastMessageAt: string | null = null,
): ChatConversation {
  return {
    id,
    workspaceId: "w1",
    kind,
    name: kind === "group" ? id : null,
    project:
      kind === "project" ? { id: `p-${id}`, name: id, icon: null } : null,
    members: [],
    peer:
      kind === "direct" ? { id: `peer-${id}`, name: id, image: null } : null,
    canSend: true,
    hasUnread: false,
    lastMessageAt,
  };
}

const event = (conversationId: string, senderId = "bob") => ({
  type: "CHAT_MESSAGE_CREATED" as const,
  workspaceId: "w1",
  conversationId,
  messageId: "m9",
  senderId,
  createdAt: message(9).createdAt,
});

let client: QueryClient;

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  getChatMessages.mockReset();
  getChatConversations.mockReset();
  setViewedConversation(null);
  useChatStore.getState().clearAll();
});

const ids = (thread: ChatThread | undefined) =>
  thread?.messages.map((item) => item.id);

describe("fetchChatThread", () => {
  it("loads the latest page first and then only what is missing", async () => {
    getChatMessages.mockResolvedValueOnce({
      messages: [message(1), message(2)],
      hasMore: true,
    });
    const first = await fetchChatThread(client, target);
    expect(first).toMatchObject({ hasOlder: true, cursor: "m2" });
    client.setQueryData(key, first);

    getChatMessages
      .mockResolvedValueOnce({ messages: [message(3)], hasMore: true })
      .mockResolvedValueOnce({ messages: [message(4)], hasMore: false });
    const second = await fetchChatThread(client, target);
    expect(ids(second)).toEqual(["m1", "m2", "m3", "m4"]);
    expect(getChatMessages.mock.calls.map(([input]) => input.after)).toEqual([
      undefined,
      "m2",
      "m3",
    ]);
  });

  it("does not skip a message stored just before the user's own send", async () => {
    client.setQueryData<ChatThread>(key, {
      messages: [message(1)],
      hasOlder: false,
      cursor: "m1",
    });
    // Message 2 from a coworker has not been fetched when our send returns.
    addSentMessage(client, target, message(3, "me"));
    getChatMessages.mockResolvedValueOnce({
      messages: [message(2), message(3, "me")],
      hasMore: false,
    });
    const thread = await fetchChatThread(client, target);
    expect(getChatMessages.mock.calls[0][0].after).toBe("m1");
    expect(ids(thread)).toEqual(["m1", "m2", "m3"]);
  });

  it("keeps messages merged while a request was in flight", async () => {
    client.setQueryData<ChatThread>(key, {
      messages: [message(2)],
      hasOlder: true,
      cursor: "m2",
    });
    getChatMessages.mockImplementationOnce(async () => {
      client.setQueryData<ChatThread>(
        key,
        (thread) =>
          thread && {
            ...thread,
            messages: mergeMessages([message(1)], thread.messages),
            hasOlder: false,
          },
      );
      return { messages: [message(3)], hasMore: false };
    });
    const thread = await fetchChatThread(client, target);
    expect(ids(thread)).toEqual(["m1", "m2", "m3"]);
    expect(thread.hasOlder).toBe(false);
  });
});

describe("refreshChatThread", () => {
  it("runs once more for messages that arrive during a refresh", async () => {
    client.setQueryData<ChatThread>(key, {
      messages: [message(1)],
      hasOlder: false,
      cursor: "m1",
    });
    getChatMessages.mockResolvedValue({ messages: [], hasMore: false });
    const stop = new QueryObserver(client, {
      queryKey: key,
      queryFn: () => fetchChatThread(client, target),
      staleTime: Number.POSITIVE_INFINITY,
    }).subscribe(() => {});

    await Promise.all(
      Array.from({ length: 20 }, () => refreshChatThread(client, key)),
    );
    await vi.waitFor(() => expect(getChatMessages).toHaveBeenCalledTimes(2));
    stop();
  });
});

describe("handleChatMessage", () => {
  const listKey = chatKeys.conversations("me", "w1");
  const list = () => client.getQueryData<ChatConversationList>(listKey);

  beforeEach(() => {
    client.setQueryData<ChatConversationList>(listKey, {
      shared: conversation("room", "shared"),
      projects: [conversation("p1", "project"), conversation("p2", "project")],
      groups: [
        conversation("g2", "group", message(5).createdAt),
        conversation("g1", "group", message(1).createdAt),
      ],
      direct: [
        conversation("c2", "direct", message(5).createdAt),
        conversation("c1", "direct", message(1).createdAt),
      ],
    });
  });

  it("marks and reorders the conversation without refetching the list", () => {
    handleChatMessage(client, "me", event("c1"));
    expect(list()?.direct.map((item) => [item.id, item.hasUnread])).toEqual([
      ["c1", true],
      ["c2", false],
    ]);
    expect(list()?.shared.hasUnread).toBe(false);
    expect(client.getQueryState(listKey)?.isInvalidated).toBe(false);
  });

  it("reorders groups by activity but keeps projects in sidebar order", () => {
    handleChatMessage(client, "me", event("g1"));
    handleChatMessage(client, "me", event("p2"));
    expect(list()?.groups.map((item) => [item.id, item.hasUnread])).toEqual([
      ["g1", true],
      ["g2", false],
    ]);
    expect(list()?.projects.map((item) => [item.id, item.hasUnread])).toEqual([
      ["p1", false],
      ["p2", true],
    ]);
    expect(client.getQueryState(listKey)?.isInvalidated).toBe(false);
  });

  it("does not flag own messages or the conversation being read", () => {
    handleChatMessage(client, "me", event("c1", "me"));
    setViewedConversation("room");
    handleChatMessage(client, "me", event("room"));
    expect(list()?.shared.hasUnread).toBe(false);
    expect(list()?.direct.some((item) => item.hasUnread)).toBe(false);
  });

  it("refetches the list for a conversation it does not know", () => {
    handleChatMessage(client, "me", event("new"));
    expect(client.getQueryState(listKey)?.isInvalidated).toBe(true);
  });
});

describe("refreshChatAccess", () => {
  const other = { ...target, workspaceId: "w2", conversationId: "c9" };

  beforeEach(() => {
    for (const item of [target, other]) {
      client.setQueryData<ChatThread>(chatKeys.thread(item), {
        messages: [message(1)],
        hasOlder: false,
        cursor: "m1",
      });
      useChatStore
        .getState()
        .update(item, () => ({ draft: "secret", outbox: [] }));
    }
  });

  it("drops messages and drafts of the lost workspace only", async () => {
    getChatConversations.mockRejectedValue(new HttpError(403, "No"));
    await refreshChatAccess(client, "me", "w1");
    expect(client.getQueryData(key)).toBeUndefined();
    expect(client.getQueryData(chatKeys.thread(other))).toBeDefined();
    const kept = Object.keys(useChatStore.getState().compose);
    expect(kept).toHaveLength(1);
    expect(kept[0]).toContain("w2");
  });

  it("drops the history of a group or project that is no longer listed", async () => {
    const kept = { ...target, conversationId: "room" };
    client.setQueryData<ChatThread>(chatKeys.thread(kept), {
      messages: [message(2)],
      hasOlder: false,
      cursor: "m2",
    });
    getChatConversations.mockResolvedValue({
      shared: conversation("room", "shared"),
      projects: [],
      groups: [],
      direct: [],
    });
    await refreshChatAccess(client, "me", "w1");
    expect(client.getQueryData(key)).toBeUndefined();
    expect(client.getQueryData(chatKeys.thread(kept))).toBeDefined();
    expect(client.getQueryData(chatKeys.thread(other))).toBeDefined();
  });

  it("keeps everything when the check merely fails to connect", async () => {
    getChatConversations.mockRejectedValue(new HttpError(500, "Down"));
    client.setDefaultOptions({ queries: { retryDelay: 0 } });
    await refreshChatAccess(client, "me", "w1");
    expect(client.getQueryData(key)).toBeDefined();
    expect(Object.keys(useChatStore.getState().compose)).toHaveLength(2);
  });
});

describe("message helpers", () => {
  it("groups runs by sender, time gap, and day", () => {
    const at = (id: string, senderId: string, date: Date) => ({
      ...message(0, senderId),
      id,
      createdAt: date.toISOString(),
    });
    const rows = groupMessages([
      at("a", "bob", new Date(2026, 0, 5, 9, 0)),
      at("b", "bob", new Date(2026, 0, 5, 9, 1)),
      at("c", "ann", new Date(2026, 0, 5, 9, 2)),
      at("d", "ann", new Date(2026, 0, 5, 9, 30)),
      at("e", "ann", new Date(2026, 0, 6, 9, 30)),
    ]);
    expect(rows.map((row) => [row.startsDay, row.startsGroup])).toEqual([
      [true, true],
      [false, false],
      [false, true],
      [false, true],
      [true, true],
    ]);
  });

  it("trims a long history to its newest page", () => {
    const messages = Array.from({ length: 60 }, (_, index) => message(index));
    const trimmed = trimThread({ messages, hasOlder: false, cursor: "m59" });
    expect(trimmed.messages).toHaveLength(50);
    expect(trimmed.messages.at(-1)?.id).toBe("m59");
    expect(trimmed.hasOlder).toBe(true);
  });

  it("creates distinct request IDs the API accepts", () => {
    const first = createRequestId();
    expect(first).toMatch(/^[0-9a-f]{32}$/);
    expect(createRequestId()).not.toBe(first);
  });
});
