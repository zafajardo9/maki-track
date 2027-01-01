import { create } from "zustand";
import type { ChatTarget } from "@/lib/chat";

export type OutgoingMessage = {
  requestId: string;
  body: string;
  status: "sending" | "failed";
};

export type ChatCompose = { draft: string; outbox: OutgoingMessage[] };

const EMPTY: ChatCompose = { draft: "", outbox: [] };

// Unsent text lives in memory only and is filed under the exact user,
// workspace, and conversation it was written for.
const composeKey = (target: ChatTarget) =>
  JSON.stringify([target.userId, target.workspaceId, target.conversationId]);

type ChatStore = {
  compose: Record<string, ChatCompose>;
  update: (
    target: ChatTarget,
    change: (current: ChatCompose) => ChatCompose,
  ) => void;
  clearWorkspace: (userId: string, workspaceId: string) => void;
  clearAll: () => void;
};

const useChatStore = create<ChatStore>((set) => ({
  compose: {},
  update: (target, change) =>
    set(({ compose }) => {
      const key = composeKey(target);
      return { compose: { ...compose, [key]: change(compose[key] ?? EMPTY) } };
    }),
  clearWorkspace: (userId, workspaceId) =>
    set(({ compose }) => ({
      compose: Object.fromEntries(
        Object.entries(compose).filter(([key]) => {
          const [user, workspace] = JSON.parse(key) as string[];
          return user !== userId || workspace !== workspaceId;
        }),
      ),
    })),
  clearAll: () => set({ compose: {} }),
}));

export function useChatCompose(target: ChatTarget): ChatCompose {
  return useChatStore((state) => state.compose[composeKey(target)] ?? EMPTY);
}

export default useChatStore;
