import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const catchUpChat = vi.fn();
const handleChatMessage = vi.fn();
const refreshChatAccess = vi.fn();

vi.mock("@maki/libs", () => ({ windowId: "window-1" }));
vi.mock("@/fetchers/get-api-url", () => ({
  getApiUrl: () => "http://localhost:1337/api/ws",
}));
vi.mock("@/lib/auth-client", () => ({
  authClient: { useSession: () => ({ data: { user: { id: "me" } } }) },
}));
vi.mock("@/lib/project-access-cache", () => ({
  refreshProjectAccess: vi.fn(),
}));
vi.mock("@/lib/chat-sync", () => ({
  catchUpChat: (...args: unknown[]) => catchUpChat(...args),
  handleChatMessage: (...args: unknown[]) => handleChatMessage(...args),
  refreshChatAccess: (...args: unknown[]) => refreshChatAccess(...args),
}));

import { useUserWebSocket } from "./use-user-websocket";

class FakeSocket {
  static OPEN = 1;
  static all: FakeSocket[] = [];
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  send = vi.fn();
  close = vi.fn();
  constructor() {
    FakeSocket.all.push(this);
  }
}

const latest = () => FakeSocket.all[FakeSocket.all.length - 1];
const receive = (message: unknown) =>
  latest().onmessage?.({ data: JSON.stringify(message) });

function setup() {
  const client = new QueryClient();
  return renderHook(() => useUserWebSocket(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
}

describe("useUserWebSocket", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", FakeSocket);
    FakeSocket.all = [];
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("keeps reconnecting through a long outage and catches up on opening", () => {
    setup();
    for (let attempt = 1; attempt <= 12; attempt += 1) {
      act(() => latest().onclose?.());
      act(() => vi.advanceTimersByTime(30_000));
      expect(FakeSocket.all).toHaveLength(attempt + 1);
    }
    act(() => latest().onopen?.());
    expect(catchUpChat).toHaveBeenCalledWith(expect.anything(), "me");
  });

  it("replaces a possibly dead socket as soon as the browser is online", () => {
    setup();
    const first = latest();
    act(() => window.dispatchEvent(new Event("online")));
    expect(first.close).toHaveBeenCalled();
    expect(first.onclose).toBeNull();
    expect(FakeSocket.all).toHaveLength(2);
  });

  it("stops for good after unmounting", () => {
    const { unmount } = setup();
    unmount();
    act(() => window.dispatchEvent(new Event("online")));
    act(() => vi.advanceTimersByTime(120_000));
    expect(FakeSocket.all).toHaveLength(1);
  });

  it("routes chat messages and membership changes", () => {
    setup();
    const event = { type: "CHAT_MESSAGE_CREATED", conversationId: "c1" };
    receive(event);
    expect(handleChatMessage).toHaveBeenCalledWith(
      expect.anything(),
      "me",
      event,
    );
    receive({ type: "PROJECT_ACCESS_CHANGED", workspaceId: "w1" });
    expect(refreshChatAccess).toHaveBeenCalledWith(
      expect.anything(),
      "me",
      "w1",
    );
  });
});
