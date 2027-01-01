import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ChatConversation } from "@/lib/chat";
import { useUserPreferencesStore } from "@/store/user-preferences";
import { ConversationList } from "./conversation-list";

// Recent Node versions shadow jsdom's localStorage with an unset global.
vi.hoisted(() => {
  const items = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => items.set(key, value),
    removeItem: (key: string) => items.delete(key),
  });
});

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  initReactI18next: { type: "3rdParty", init: () => {} },
}));

const conversation = (
  kind: ChatConversation["kind"],
  name: string,
  hasUnread = false,
): ChatConversation => ({
  id: name,
  workspaceId: "w1",
  kind,
  name: kind === "group" ? name : null,
  project: kind === "project" ? { id: name, name, icon: null } : null,
  peer: kind === "direct" ? { id: name, name, image: null } : null,
  members: [],
  canSend: true,
  hasUnread,
  lastMessageAt: null,
});

const show = () =>
  render(
    <ConversationList
      workspaceName="Acme"
      list={{
        shared: conversation("shared", "room"),
        projects: [
          conversation("project", "Website", true),
          conversation("project", "Payroll"),
        ],
        groups: [conversation("group", "Launch")],
        direct: [conversation("direct", "Bob")],
      }}
      activeId={undefined}
      onSelect={vi.fn()}
      onNewGroup={vi.fn()}
      onNewMessage={vi.fn()}
    />,
  );

beforeEach(() =>
  useUserPreferencesStore.setState({ collapsedChatSections: [] }),
);
afterEach(cleanup);

it("folds one section, keeps its unread dot, and remembers the choice", () => {
  show();
  const projects = screen.getByRole("button", { name: /list.projects/ });
  expect(projects).toHaveAttribute("aria-expanded", "true");
  expect(projects).not.toHaveTextContent("chat:list.newMessages");

  fireEvent.click(projects);
  expect(projects).toHaveAttribute("aria-expanded", "false");
  expect(projects).toHaveTextContent("chat:list.newMessages");
  expect(screen.queryByRole("button", { name: /Website/ })).toBeNull();
  expect(screen.getByRole("button", { name: /Launch/ })).toBeVisible();
  expect(screen.getByRole("button", { name: /Bob/ })).toBeVisible();

  cleanup();
  show();
  expect(screen.getByRole("button", { name: /list.projects/ })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
});
