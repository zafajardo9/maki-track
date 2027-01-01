import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatConversation } from "@/lib/chat";
import { GroupDetailsDialog } from "./group-details-dialog";
import { NewGroupDialog } from "./new-group-dialog";

const create = vi.fn();
const rename = vi.fn();
const addMembers = vi.fn();
const removeMember = vi.fn();

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: { name?: string }) =>
      values?.name ? `${key} ${values.name}` : key,
  }),
  initReactI18next: { type: "3rdParty", init: () => {} },
}));
vi.mock("@/hooks/queries/workspace/use-workspace-coworkers", () => ({
  default: () => ({
    data: ["Bob", "Carol"].map((name) => ({
      id: name.toLowerCase(),
      name,
      email: `${name.toLowerCase()}@example.com`,
      image: null,
    })),
  }),
}));
vi.mock("@/hooks/mutations/chat/use-chat-group", () => ({
  useCreateChatGroup: () => ({ mutate: create, isPending: false }),
  useChatGroupActions: () => ({
    rename: { mutate: rename, isPending: false },
    addMembers: { mutate: addMembers, isPending: false },
    removeMember: { mutateAsync: removeMember, isPending: false },
  }),
}));

const group = (...names: string[]): ChatConversation => ({
  id: "g1",
  workspaceId: "w1",
  kind: "group",
  name: "Launch",
  project: null,
  peer: null,
  members: names.map((name) => ({ id: name.toLowerCase(), name, image: null })),
  canSend: true,
  hasUnread: false,
  lastMessageAt: null,
});

const button = (name: string) => screen.getByRole("button", { name });

beforeEach(() => {
  vi.clearAllMocks();
  removeMember.mockResolvedValue({ success: true });
});
afterEach(cleanup);

describe("NewGroupDialog", () => {
  it("needs a name and at least one person, and keeps choices across searches", () => {
    render(<NewGroupDialog workspaceId="w1" open onClose={vi.fn()} />);
    const submit = button("chat:newGroup.create");
    expect(submit).toBeDisabled();

    fireEvent.change(screen.getByLabelText("chat:group.name"), {
      target: { value: " Launch " },
    });
    expect(submit).toBeDisabled();

    fireEvent.click(screen.getByRole("checkbox", { name: /Bob/ }));
    fireEvent.change(screen.getByLabelText("chat:newMessage.search"), {
      target: { value: "carol" },
    });
    expect(screen.queryByText("Bob")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: /Carol/ }));
    fireEvent.click(submit);
    expect(create.mock.calls[0][0]).toEqual({
      name: "Launch",
      userIds: ["bob", "carol"],
    });
  });
});

describe("GroupDetailsDialog", () => {
  const show = (conversation: ChatConversation, onLeft = vi.fn()) => {
    render(
      <GroupDetailsDialog
        group={conversation}
        userId="alice"
        open
        onClose={vi.fn()}
        onLeft={onLeft}
      />,
    );
    return onLeft;
  };

  it("offers only people who are not in the group yet", () => {
    show(group("Alice", "Bob"));
    expect(screen.queryByRole("checkbox", { name: /Bob/ })).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: /Carol/ }));
    fireEvent.click(button("chat:group.add"));
    expect(addMembers.mock.calls[0][0]).toEqual(["carol"]);
  });

  it("asks before removing someone and stays in the group", async () => {
    const onLeft = show(group("Alice", "Bob"));
    fireEvent.click(button("chat:group.removePerson Bob"));
    expect(removeMember).not.toHaveBeenCalled();
    fireEvent.click(button("chat:group.remove"));
    expect(removeMember).toHaveBeenCalledWith("bob");
    await Promise.resolve();
    expect(onLeft).not.toHaveBeenCalled();
  });

  it("warns the last member that leaving deletes the group", async () => {
    const onLeft = show(group("Alice"));
    fireEvent.click(button("chat:group.leave"));
    expect(screen.getByText("chat:group.leaveLastDescription")).toBeVisible();
    fireEvent.click(button("chat:group.leave"));
    expect(removeMember).toHaveBeenCalledWith("alice");
    await vi.waitFor(() => expect(onLeft).toHaveBeenCalledOnce());
  });
});
