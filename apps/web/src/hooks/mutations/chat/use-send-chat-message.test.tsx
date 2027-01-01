import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import useChatStore from "@/store/chat";
import useSendChatMessage from "./use-send-chat-message";

const sendChatMessage = vi.fn();

vi.mock("@/fetchers/chat/send-chat-message", () => ({
  default: (input: unknown) => sendChatMessage(input),
}));
vi.mock("@/fetchers/chat/get-chat-messages", () => ({ default: vi.fn() }));
vi.mock("@/fetchers/chat/get-chat-conversations", () => ({
  default: vi.fn(),
}));

const direct = { userId: "me", workspaceId: "w1", conversationId: "private" };
const room = { ...direct, conversationId: "room" };
const compose = (target: typeof direct) =>
  useChatStore.getState().compose[
    JSON.stringify([target.userId, target.workspaceId, target.conversationId])
  ];

function setup() {
  const client = new QueryClient();
  return renderHook(({ id }) => useSendChatMessage(id), {
    initialProps: { id: "private" },
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
}

beforeEach(() => {
  sendChatMessage.mockReset();
  useChatStore.getState().clearAll();
});
afterEach(cleanup);

it("keeps a failed message, and retries it to its own audience with the same request ID", async () => {
  sendChatMessage.mockRejectedValueOnce(new Error("Failed to fetch"));
  const { result, rerender } = setup();
  act(() => result.current.send(direct, "For Bob only"));
  await waitFor(() =>
    expect(compose(direct)?.outbox[0]?.status).toBe("failed"),
  );
  expect(compose(direct)?.outbox[0]?.body).toBe("For Bob only");

  // The user moves to the shared room before retrying.
  rerender({ id: "room" });
  sendChatMessage.mockResolvedValueOnce({
    id: "m1",
    createdAt: new Date().toISOString(),
  });
  const failed = compose(direct)?.outbox[0];
  if (!failed) throw new Error("Expected a failed message");
  act(() => result.current.retry(direct, failed));
  await waitFor(() => expect(compose(direct)?.outbox).toEqual([]));

  const [first, second] = sendChatMessage.mock.calls.map(([input]) => input);
  expect(second).toEqual(first);
  expect(second.conversationId).toBe("private");
  expect(compose(room)).toBeUndefined();
});

it("sends one at a time, in order, to the conversation each was written in", async () => {
  let release: (() => void) | undefined;
  sendChatMessage.mockImplementation(
    (input: { body: string }) =>
      new Promise((resolve) => {
        const finish = () =>
          resolve({ id: input.body, createdAt: new Date().toISOString() });
        if (input.body === "first") release = finish;
        else finish();
      }),
  );
  const { result, rerender } = setup();
  act(() => {
    result.current.send(direct, "first");
    result.current.send(direct, "second");
  });
  await waitFor(() => expect(sendChatMessage).toHaveBeenCalledTimes(1));
  rerender({ id: "room" });
  act(() => release?.());
  await waitFor(() => expect(sendChatMessage).toHaveBeenCalledTimes(2));
  expect(
    sendChatMessage.mock.calls.map(([input]) => [
      input.conversationId,
      input.body,
    ]),
  ).toEqual([
    ["private", "first"],
    ["private", "second"],
  ]);
});
