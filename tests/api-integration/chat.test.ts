import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import openDirectConversation from "../../apps/api/src/chat/controllers/open-direct-conversation";
import db, { schema } from "../../apps/api/src/database";
import { publishEvent } from "../../apps/api/src/events";
import { createApp } from "../../apps/api/src/index";
import {
  canAccessProject,
  getProjectAudience,
} from "../../apps/api/src/utils/project-access";
import {
  addUserConnection,
  initializeWebSocketAdapter,
  removeUserConnection,
  shutdownWebSocketAdapter,
} from "../../apps/api/src/ws";
import { mockAnonymousSession, mockAuthenticatedSession } from "./helpers/auth";
import { resetTestDatabase } from "./helpers/database";
import {
  createProjectFixture,
  createWorkspaceMember,
} from "./helpers/fixtures";

type User = typeof schema.userTable.$inferSelect;
type Conversation = {
  id: string;
  kind: "shared" | "direct" | "group" | "project";
  name: string | null;
  project: { id: string; name: string } | null;
  members: { id: string; name: string }[];
  peer: { id: string | null; name: string } | null;
  canSend: boolean;
  hasUnread: boolean;
};
type Message = {
  id: string;
  body: string;
  senderId: string | null;
  senderName: string;
  requestId: string | null;
  createdAt: string;
};
type Page = { messages: Message[]; hasMore: boolean };

async function join(workspaceId: string, userId: string, role = "member") {
  await db.insert(schema.workspaceUserTable).values({
    workspaceId,
    userId,
    role,
    joinedAt: new Date(),
  });
}

async function leave(workspaceId: string, userId: string) {
  await db
    .delete(schema.workspaceUserTable)
    .where(
      and(
        eq(schema.workspaceUserTable.workspaceId, workspaceId),
        eq(schema.workspaceUserTable.userId, userId),
      ),
    );
}

async function fixture() {
  const alice = await createWorkspaceMember({
    userName: "Alice",
    role: "owner",
  });
  const workspaceId = alice.workspace.id;
  const bob = await createWorkspaceMember({ userName: "Bob" });
  const carol = await createWorkspaceMember({ userName: "Carol" });
  const outsider = await createWorkspaceMember({ userName: "Oscar" });
  await join(workspaceId, bob.user.id, "viewer");
  await join(workspaceId, carol.user.id, "admin");

  const { app } = createApp();
  // Sessions are mocked globally, so each call signs in right before sending.
  const as =
    (user: User | null) =>
    (path: string, method = "GET", body?: unknown) => {
      if (user) mockAuthenticatedSession(user as never);
      else mockAnonymousSession();
      return app.request(`/api${path}`, {
        method,
        headers: { "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    };

  return {
    workspaceId,
    alice: alice.user,
    bob: bob.user,
    carol: carol.user,
    outsider: outsider.user,
    bobWorkspaceId: bob.workspace.id,
    as,
  };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;

async function list(f: Fixture, user: User, workspaceId = f.workspaceId) {
  const response = await f.as(user)(`/chat/${workspaceId}/conversations`);
  expect(response.status).toBe(200);
  return (await response.json()) as {
    shared: Conversation;
    projects: Conversation[];
    groups: Conversation[];
    direct: Conversation[];
  };
}

async function open(
  f: Fixture,
  user: User,
  peer: User,
  workspaceId = f.workspaceId,
) {
  const response = await f.as(user)(`/chat/${workspaceId}/direct`, "POST", {
    userId: peer.id,
  });
  expect(response.status).toBe(200);
  return (await response.json()) as Conversation;
}

function send(
  f: Fixture,
  user: User,
  conversationId: string,
  body: string,
  requestId: string = randomUUID(),
  workspaceId = f.workspaceId,
) {
  return f.as(user)(
    `/chat/${workspaceId}/conversations/${conversationId}/messages`,
    "POST",
    { body, requestId },
  );
}

async function history(
  f: Fixture,
  user: User,
  conversationId: string,
  query = "",
) {
  const response = await f.as(user)(
    `/chat/${f.workspaceId}/conversations/${conversationId}/messages${query}`,
  );
  expect(response.status).toBe(200);
  return (await response.json()) as Page;
}

async function createGroup(
  f: Fixture,
  user: User,
  name: string,
  ...people: User[]
) {
  const response = await f.as(user)(`/chat/${f.workspaceId}/groups`, "POST", {
    name,
    userIds: people.map((person) => person.id),
  });
  expect(response.status).toBe(200);
  return (await response.json()) as Conversation;
}

const removeFromGroup = (f: Fixture, user: User, id: string, removed: User) =>
  f.as(user)(
    `/chat/${f.workspaceId}/groups/${id}/members/${removed.id}`,
    "DELETE",
  );

/** Every way to reach a conversation, for someone who must not. */
async function expectNoAccess(
  f: Fixture,
  user: User,
  id: string,
  messageId: string,
) {
  const base = `/chat/${f.workspaceId}/conversations/${id}`;
  const as = f.as(user);
  const attempts = [
    await as(base),
    await as(`${base}/messages`),
    await as(`${base}/messages`, "POST", {
      body: "Let me in",
      requestId: randomUUID(),
    }),
    await as(`${base}/read`, "PUT", { messageId }),
    await as(`/chat/${f.workspaceId}/groups/${id}`, "PATCH", { name: "Mine" }),
    await as(`/chat/${f.workspaceId}/groups/${id}/members`, "POST", {
      userIds: [user.id],
    }),
    await removeFromGroup(f, user, id, f.alice),
  ];
  expect(attempts.map((response) => response.status)).toEqual(
    attempts.map(() => 404),
  );
}

function listen(userId: string) {
  const socket = { send: vi.fn(), close: vi.fn(), readyState: 1 };
  const connection = addUserConnection(userId, socket as never);
  return {
    events: () =>
      socket.send.mock.calls
        .map(([payload]) => JSON.parse(payload as string))
        .filter((event) => event.type === "CHAT_MESSAGE_CREATED"),
    accessChanges: () =>
      socket.send.mock.calls.filter(([payload]) =>
        (payload as string).includes("CHAT_ACCESS_CHANGED"),
      ).length,
    raw: () => socket.send.mock.calls.map(([payload]) => payload).join("\n"),
    close: () => removeUserConnection(userId, connection),
  };
}

describe("Workspace chat", () => {
  beforeEach(resetTestDatabase);
  afterEach(async () => {
    await shutdownWebSocketAdapter();
    vi.unstubAllEnvs();
  });

  it("gives every role one shared room with persistent history", async () => {
    const f = await fixture();
    // First visits at the same moment must not create two rooms.
    const rooms = await Promise.all([list(f, f.alice), list(f, f.alice)]);
    const room = rooms[0].shared.id;
    expect(rooms[1].shared.id).toBe(room);
    expect((await list(f, f.bob)).shared.id).toBe(room);

    expect((await send(f, f.alice, room, "Who can review?")).status).toBe(200);
    // Bob is a viewer: chatting does not require project editing rights.
    expect((await send(f, f.bob, room, "I can\nafter lunch")).status).toBe(200);

    const page = await history(f, f.carol, room);
    expect(page.messages.map((m) => [m.senderName, m.body])).toEqual([
      ["Alice", "Who can review?"],
      ["Bob", "I can\nafter lunch"],
    ]);
    expect(page.hasMore).toBe(false);
    // Request IDs belong to the sender.
    expect(page.messages.every((m) => m.requestId === null)).toBe(true);

    await join(f.workspaceId, f.outsider.id);
    expect((await history(f, f.outsider, room)).messages).toHaveLength(2);
  });

  it("keeps one direct conversation per pair, even when opened from both ends at once", async () => {
    const f = await fixture();
    // Called directly: the mocked session cannot hold two users at once.
    const opened = await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        index % 2
          ? openDirectConversation(f.alice.id, f.workspaceId, f.bob.id)
          : openDirectConversation(f.bob.id, f.workspaceId, f.alice.id),
      ),
    );
    expect(new Set(opened.map((c) => c.id)).size).toBe(1);
    const id = opened[0].id;
    expect(
      await db.$count(
        schema.chatConversationTable,
        eq(schema.chatConversationTable.kind, "direct"),
      ),
    ).toBe(1);

    // Nothing is announced to Bob until Alice writes.
    expect((await list(f, f.bob)).direct).toEqual([]);
    expect((await send(f, f.alice, id, "Hi Bob")).status).toBe(200);
    expect((await send(f, f.bob, id, "Hi Alice")).status).toBe(200);

    expect((await list(f, f.bob)).direct).toMatchObject([
      { id, peer: { id: f.alice.id, name: "Alice" }, canSend: true },
    ]);
    expect((await list(f, f.alice)).direct).toMatchObject([
      { id, peer: { id: f.bob.id, name: "Bob" } },
    ]);
    expect((await open(f, f.bob, f.alice)).id).toBe(id);
    expect((await history(f, f.bob, id)).messages.map((m) => m.body)).toEqual([
      "Hi Bob",
      "Hi Alice",
    ]);
  });

  it("accepts mixed-case user IDs, which databases and JavaScript can order differently", async () => {
    const f = await fixture();
    const ids = ["aaa", "BBB", "ccc", "DDD"];
    await db.insert(schema.userTable).values(
      ids.map((id) => ({
        id,
        name: id,
        email: `${id}@example.com`,
        emailVerified: true,
      })),
    );
    for (const id of ids) {
      await join(f.workspaceId, id);
      await open(f, f.alice, { id } as User);
    }
  });

  it("hides a private conversation from a nonparticipating admin and instance admin", async () => {
    const f = await fixture();
    const { id } = await open(f, f.alice, f.bob);
    const sent = (await (
      await send(f, f.alice, id, "Just us")
    ).json()) as Message;
    await db
      .update(schema.userTable)
      .set({ role: "admin" })
      .where(eq(schema.userTable.id, f.carol.id));

    expect((await list(f, f.carol)).direct).toEqual([]);
    const carol = f.as(f.carol);
    const base = `/chat/${f.workspaceId}/conversations/${id}`;
    const attempts = [
      await carol(base),
      await carol(`${base}/messages`),
      await carol(`${base}/messages?after=${sent.id}`),
      await carol(`${base}/messages`, "POST", {
        body: "Let me in",
        requestId: randomUUID(),
      }),
      await carol(`${base}/read`, "PUT", { messageId: sent.id }),
    ];
    for (const response of attempts) {
      expect(response.status).toBe(404);
      expect(await response.text()).not.toContain("Just us");
    }

    // A private message ID is not usable as a cursor in the shared room.
    const room = (await list(f, f.carol)).shared.id;
    expect(
      (
        await carol(
          `/chat/${f.workspaceId}/conversations/${room}/messages?before=${sent.id}`,
        )
      ).status,
    ).toBe(400);
    expect((await history(f, f.alice, id)).messages).toHaveLength(1);
  });

  it("refuses nonmembers, instance admins outside the workspace, and public visitors", async () => {
    const f = await fixture();
    const room = (await list(f, f.alice)).shared.id;
    const { project } = await createProjectFixture({
      workspaceId: f.workspaceId,
    });
    await db
      .update(schema.projectTable)
      .set({ isPublic: true })
      .where(eq(schema.projectTable.id, project.id));

    const paths = [
      `/chat/${f.workspaceId}/conversations`,
      `/chat/${f.workspaceId}/conversations/${room}`,
      `/chat/${f.workspaceId}/conversations/${room}/messages`,
    ];
    for (const path of paths) {
      expect((await f.as(f.outsider)(path)).status).toBe(403);
      expect((await f.as(null)(path)).status).toBe(401);
    }
    expect((await send(f, f.outsider, room, "hello")).status).toBe(403);

    await db
      .update(schema.userTable)
      .set({ role: "admin" })
      .where(eq(schema.userTable.id, f.outsider.id));
    for (const path of paths) {
      expect((await f.as(f.outsider)(path)).status).toBe(403);
    }
    expect((await send(f, f.outsider, room, "hello")).status).toBe(403);
  });

  it("isolates workspaces, including for the same pair", async () => {
    const f = await fixture();
    await join(f.bobWorkspaceId, f.alice.id);
    const first = await open(f, f.alice, f.bob);
    const second = await open(f, f.alice, f.bob, f.bobWorkspaceId);
    expect(second.id).not.toBe(first.id);

    await send(f, f.alice, first.id, "Workspace one");
    // A real conversation ID does not resolve under another workspace.
    expect(
      (
        await send(
          f,
          f.alice,
          first.id,
          "Wrong place",
          randomUUID(),
          f.bobWorkspaceId,
        )
      ).status,
    ).toBe(404);
    expect((await list(f, f.bob, f.bobWorkspaceId)).direct).toEqual([]);
    expect((await list(f, f.bob)).direct).toHaveLength(1);
  });

  it("only opens direct chats with other current members", async () => {
    const f = await fixture();
    const alice = f.as(f.alice);
    const direct = (userId: string) =>
      alice(`/chat/${f.workspaceId}/direct`, "POST", { userId });
    expect((await direct(f.outsider.id)).status).toBe(404);
    expect((await direct("nobody")).status).toBe(404);
    expect((await direct(f.alice.id)).status).toBe(400);
  });

  it("stores a retried send once and never in another conversation", async () => {
    const f = await fixture();
    const room = (await list(f, f.alice)).shared.id;
    const { id } = await open(f, f.alice, f.bob);
    const requestId = randomUUID();

    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        send(f, f.alice, id, "Only once", requestId),
      ),
    );
    const stored = (await Promise.all(
      responses.map((response) => response.json()),
    )) as Message[];
    expect(new Set(stored.map((m) => m.id)).size).toBe(1);
    expect(stored[0].requestId).toBe(requestId);

    expect((await send(f, f.alice, room, "Only once", requestId)).status).toBe(
      409,
    );
    expect((await send(f, f.alice, id, "Different", requestId)).status).toBe(
      409,
    );
    expect((await history(f, f.alice, room)).messages).toEqual([]);
    expect((await history(f, f.alice, id)).messages).toHaveLength(1);

    // Request IDs are scoped to the sender, not global.
    expect((await send(f, f.bob, id, "Mine", requestId)).status).toBe(200);
  });

  it("validates message text", async () => {
    const f = await fixture();
    const room = (await list(f, f.alice)).shared.id;
    expect((await send(f, f.alice, room, " \n\t ")).status).toBe(400);
    expect((await send(f, f.alice, room, "a".repeat(4001))).status).toBe(400);
    expect((await send(f, f.alice, room, "a\0b")).status).toBe(400);
    expect((await send(f, f.alice, room, "a".repeat(4000))).status).toBe(200);
    const markup = "<img src=x onerror=alert(1)> https://example.com";
    expect((await send(f, f.alice, room, markup)).status).toBe(200);
    expect((await history(f, f.alice, room)).messages.at(-1)?.body).toBe(
      markup,
    );
  });

  it("pages history and catches up without gaps, even for simultaneous sends", async () => {
    const f = await fixture();
    const room = (await list(f, f.alice)).shared.id;
    const responses = await Promise.all(
      Array.from({ length: 25 }, (_, index) =>
        send(f, f.alice, room, `Message ${index}`),
      ),
    );
    expect(responses.every((response) => response.status === 200)).toBe(true);

    const all = (await history(f, f.bob, room)).messages;
    expect(all).toHaveLength(25);
    const times = all.map((m) => m.createdAt);
    expect(new Set(times).size).toBe(25);
    expect([...times].sort()).toEqual(times);

    const older: string[] = [];
    let cursor = "";
    for (;;) {
      const page = await history(
        f,
        f.bob,
        room,
        `?limit=10${cursor && `&before=${cursor}`}`,
      );
      older.unshift(...page.messages.map((m) => m.id));
      if (!page.hasMore) break;
      cursor = page.messages[0].id;
    }
    expect(older).toEqual(all.map((m) => m.id));

    const missed = await history(
      f,
      f.bob,
      room,
      `?after=${all[4].id}&limit=10`,
    );
    expect(missed.hasMore).toBe(true);
    expect(missed.messages.map((m) => m.id)).toEqual(
      all.slice(5, 15).map((m) => m.id),
    );
    const bob = f.as(f.bob);
    expect(
      (
        await bob(
          `/chat/${f.workspaceId}/conversations/${room}/messages?before=${all[1].id}&after=${all[0].id}`,
        )
      ).status,
    ).toBe(400);
  });

  it("tracks new messages privately per member", async () => {
    const f = await fixture();
    const room = (await list(f, f.alice)).shared.id;
    await new Promise((resolve) => setTimeout(resolve, 5));
    const first = (await (
      await send(f, f.alice, room, "One")
    ).json()) as Message;
    const second = (await (
      await send(f, f.alice, room, "Two")
    ).json()) as Message;
    expect((await list(f, f.alice)).shared.hasUnread).toBe(false);
    expect((await list(f, f.bob)).shared.hasUnread).toBe(true);

    const read = (messageId: string) =>
      f.as(f.bob)(`/chat/${f.workspaceId}/conversations/${room}/read`, "PUT", {
        messageId,
      });
    expect((await read(first.id)).status).toBe(200);
    expect((await list(f, f.bob)).shared.hasUnread).toBe(true);
    expect((await read(second.id)).status).toBe(200);
    expect((await list(f, f.bob)).shared.hasUnread).toBe(false);
    // A slower tab cannot move the position backwards.
    await read(first.id);
    expect((await list(f, f.bob)).shared.hasUnread).toBe(false);
    expect((await list(f, f.carol)).shared.hasUnread).toBe(true);
    expect((await read("missing")).status).toBe(404);
  });

  it("stops access and new sends when a participant leaves, and resumes on return", async () => {
    const f = await fixture();
    const room = (await list(f, f.alice)).shared.id;
    const { id } = await open(f, f.alice, f.bob);
    await send(f, f.alice, id, "Before");
    await leave(f.workspaceId, f.bob.id);

    for (const conversation of [room, id]) {
      expect(
        (
          await f.as(f.bob)(
            `/chat/${f.workspaceId}/conversations/${conversation}/messages`,
          )
        ).status,
      ).toBe(403);
      expect((await send(f, f.bob, conversation, "Still here")).status).toBe(
        403,
      );
    }

    expect((await send(f, f.alice, id, "Anyone?")).status).toBe(403);
    expect((await list(f, f.alice)).direct).toMatchObject([
      { id, canSend: false, peer: { name: "Bob" } },
    ]);
    expect((await history(f, f.alice, id)).messages).toHaveLength(1);

    await join(f.workspaceId, f.bob.id);
    expect((await open(f, f.bob, f.alice)).id).toBe(id);
    expect((await history(f, f.bob, id)).messages).toHaveLength(1);
  });

  it("keeps messages attributable after an account is deleted", async () => {
    const f = await fixture();
    const room = (await list(f, f.alice)).shared.id;
    const { id } = await open(f, f.alice, f.bob);
    await send(f, f.bob, room, "In the room");
    await send(f, f.bob, id, "In private");
    await db.delete(schema.userTable).where(eq(schema.userTable.id, f.bob.id));

    for (const conversation of [room, id]) {
      expect((await history(f, f.alice, conversation)).messages).toMatchObject([
        { senderId: null, senderName: "Bob" },
      ]);
    }
    expect((await list(f, f.alice)).direct).toMatchObject([
      { id, canSend: false, peer: { id: null, name: "Bob" } },
    ]);
    expect((await send(f, f.alice, id, "Hello?")).status).toBe(403);
  });

  describe("groups", () => {
    it("is open to its members only, whatever anyone else's role", async () => {
      const f = await fixture();
      // Bob is a viewer: starting a group needs no editing rights.
      const group = await createGroup(f, f.bob, "  Launch  ", f.alice, f.alice);
      expect(group).toMatchObject({
        kind: "group",
        name: "Launch",
        canSend: true,
        members: [{ name: "Alice" }, { name: "Bob" }],
      });
      // Visible to everyone in it straight away, before any message.
      expect((await list(f, f.alice)).groups).toMatchObject([{ id: group.id }]);

      const sent = (await (
        await send(f, f.alice, group.id, "Ready?")
      ).json()) as Message;
      expect((await list(f, f.bob)).groups).toMatchObject([
        { id: group.id, hasUnread: true },
      ]);

      await db
        .update(schema.userTable)
        .set({ role: "admin" })
        .where(eq(schema.userTable.id, f.carol.id));
      expect((await list(f, f.carol)).groups).toEqual([]);
      await expectNoAccess(f, f.carol, group.id, sent.id);
      expect((await history(f, f.bob, group.id)).messages).toHaveLength(1);
    });

    it("lets members rename it, add people, and remove people", async () => {
      const f = await fixture();
      const { id } = await createGroup(f, f.alice, "Launch", f.bob);
      const sent = (await (
        await send(f, f.alice, id, "Before Carol")
      ).json()) as Message;
      const path = `/chat/${f.workspaceId}/groups/${id}`;

      const renamed = await f.as(f.bob)(path, "PATCH", { name: "Launch day" });
      expect(await renamed.json()).toMatchObject({ name: "Launch day" });

      const added = await f.as(f.bob)(`${path}/members`, "POST", {
        userIds: [f.carol.id, f.alice.id],
      });
      expect(((await added.json()) as Conversation).members).toHaveLength(3);
      // Carol can read what came before, but it is not flagged as new.
      expect((await history(f, f.carol, id)).messages).toHaveLength(1);
      expect((await list(f, f.carol)).groups).toMatchObject([
        { id, hasUnread: false },
      ]);

      expect((await removeFromGroup(f, f.alice, id, f.bob)).status).toBe(200);
      await expectNoAccess(f, f.bob, id, sent.id);
      expect((await list(f, f.bob)).groups).toEqual([]);
    });

    it("is deleted when the last person leaves", async () => {
      const f = await fixture();
      const { id } = await createGroup(f, f.alice, "Short-lived", f.bob);
      await send(f, f.alice, id, "Bye");
      const leaves = [
        await removeFromGroup(f, f.alice, id, f.alice),
        await removeFromGroup(f, f.bob, id, f.bob),
      ];
      expect(leaves.map((response) => response.status)).toEqual([200, 200]);
      expect(await db.$count(schema.chatMessageTable)).toBe(0);
      expect(
        await db.$count(
          schema.chatConversationTable,
          eq(schema.chatConversationTable.id, id),
        ),
      ).toBe(0);
    });

    it("drops people who leave the workspace and does not restore them", async () => {
      const f = await fixture();
      const { id } = await createGroup(f, f.alice, "Launch", f.bob);
      const sent = (await (
        await send(f, f.alice, id, "Hello")
      ).json()) as Message;
      await leave(f.workspaceId, f.bob.id);
      expect((await send(f, f.bob, id, "Still here")).status).toBe(403);
      expect((await list(f, f.alice)).groups[0].members).toMatchObject([
        { name: "Alice" },
      ]);
      await join(f.workspaceId, f.bob.id);
      await expectNoAccess(f, f.bob, id, sent.id);
    });

    it("rejects outsiders and unusable input", async () => {
      const f = await fixture();
      const create = (body: unknown) =>
        f.as(f.alice)(`/chat/${f.workspaceId}/groups`, "POST", body);
      const userIds = [f.bob.id];
      expect((await create({ name: " ", userIds })).status).toBe(400);
      expect((await create({ name: "a".repeat(81), userIds })).status).toBe(
        400,
      );
      expect((await create({ name: "a\0", userIds })).status).toBe(400);
      expect((await create({ name: "Empty", userIds: [] })).status).toBe(400);
      expect(
        (await create({ name: "Mixed", userIds: [f.bob.id, f.outsider.id] }))
          .status,
      ).toBe(404);
      // Nothing is left behind by a refused group.
      expect((await list(f, f.alice)).groups).toEqual([]);

      // Group routes do not work on other kinds of conversation.
      const { shared } = await list(f, f.alice);
      expect(
        (
          await f.as(f.alice)(
            `/chat/${f.workspaceId}/groups/${shared.id}`,
            "PATCH",
            { name: "Hijacked" },
          )
        ).status,
      ).toBe(404);
    });

    it("tells only the people concerned", async () => {
      const f = await fixture();
      await initializeWebSocketAdapter();
      const [alice, bob, carol] = [f.alice, f.bob, f.carol].map((user) =>
        listen(user.id),
      );
      const { id } = await createGroup(f, f.alice, "Secret", f.bob);
      await vi.waitFor(() => expect(bob.accessChanges()).toBe(1));
      await send(f, f.alice, id, "Private text");
      await vi.waitFor(() => expect(bob.events()).toHaveLength(1));
      // The person removed is told too, and then hears nothing more.
      await removeFromGroup(f, f.alice, id, f.bob);
      await vi.waitFor(() => expect(bob.accessChanges()).toBe(2));
      await send(f, f.alice, id, "After");
      await vi.waitFor(() => expect(alice.events()).toHaveLength(2));
      expect(bob.events()).toHaveLength(1);
      expect(carol.raw()).toBe("");
      expect(bob.raw()).not.toMatch(/Secret|Private/);
      for (const socket of [alice, bob, carol]) socket.close();
    });
  });

  describe("project chat", () => {
    async function restrict(projectId: string) {
      await db
        .update(schema.projectTable)
        .set({ accessMode: "restricted" })
        .where(eq(schema.projectTable.id, projectId));
    }
    async function addToProject(f: Fixture, projectId: string, user: User) {
      const response = await f.as(f.alice)(
        `/project/${projectId}/members/${user.id}`,
        "PUT",
      );
      expect(response.status).toBe(200);
    }

    it("gives each project one room, for everyone who can access the project", async () => {
      const f = await fixture();
      const { project } = await createProjectFixture({
        workspaceId: f.workspaceId,
        name: "Website",
      });
      const lists = await Promise.all([list(f, f.alice), list(f, f.alice)]);
      const room = lists[0].projects[0];
      expect(room).toMatchObject({
        kind: "project",
        project: { id: project.id, name: "Website" },
        canSend: true,
      });
      expect(lists[1].projects.map((item) => item.id)).toEqual([room.id]);
      // Bob is a viewer.
      expect((await send(f, f.bob, room.id, "Looks good")).status).toBe(200);
      expect((await history(f, f.carol, room.id)).messages).toHaveLength(1);

      // A public link to the project is not a way in.
      await db
        .update(schema.projectTable)
        .set({ isPublic: true })
        .where(eq(schema.projectTable.id, project.id));
      const path = `/chat/${f.workspaceId}/conversations/${room.id}/messages`;
      expect((await f.as(f.outsider)(path)).status).toBe(403);
      expect((await f.as(null)(path)).status).toBe(401);
    });

    it("follows restricted project access as it changes", async () => {
      const f = await fixture();
      await initializeWebSocketAdapter();
      const { project } = await createProjectFixture({
        workspaceId: f.workspaceId,
      });
      await restrict(project.id);
      const room = (await list(f, f.alice)).projects[0].id;
      const sent = (await (
        await send(f, f.alice, room, "Plans")
      ).json()) as Message;
      expect((await list(f, f.bob)).projects).toEqual([]);
      await expectNoAccess(f, f.bob, room, sent.id);

      const [bob, carol] = [f.bob, f.carol].map((user) => listen(user.id));
      await send(f, f.alice, room, "More plans");
      // Carol is a workspace admin, who can open every project.
      await vi.waitFor(() => expect(carol.events()).toHaveLength(1));
      expect(bob.events()).toHaveLength(0);

      await addToProject(f, project.id, f.bob);
      expect((await history(f, f.bob, room)).messages).toHaveLength(2);
      await send(f, f.alice, room, "Welcome");
      await vi.waitFor(() => expect(bob.events()).toHaveLength(1));

      await f.as(f.alice)(
        `/project/${project.id}/members/${f.bob.id}`,
        "DELETE",
      );
      await expectNoAccess(f, f.bob, room, sent.id);
      await send(f, f.alice, room, "Bob left");
      await vi.waitFor(() => expect(carol.events()).toHaveLength(3));
      expect(bob.events()).toHaveLength(1);
      for (const socket of [bob, carol]) socket.close();
    });

    it("delivers to exactly the members the API lets in", async () => {
      const f = await fixture();
      const { project } = await createProjectFixture({
        workspaceId: f.workspaceId,
      });
      await restrict(project.id);
      await join(f.workspaceId, f.outsider.id, "auditor");
      await db.insert(schema.workspaceRoleTable).values({
        workspaceId: f.workspaceId,
        role: "auditor",
        permission: JSON.stringify({
          workspace: ["read"],
          project: ["read", "access_all"],
        }),
      });
      const people = [f.alice, f.bob, f.carol, f.outsider];
      const expectMatch = async (...expected: User[]) => {
        const allowed = [];
        for (const user of people) {
          if (await canAccessProject(user.id, project.id))
            allowed.push(user.id);
        }
        expect(allowed).toEqual(expected.map((user) => user.id));
        expect((await getProjectAudience(project.id)).sort()).toEqual(
          allowed.sort(),
        );
      };
      await expectMatch(f.alice, f.carol, f.outsider);
      await addToProject(f, project.id, f.bob);
      await expectMatch(f.alice, f.bob, f.carol, f.outsider);
    });

    it("hides archived projects and goes away with a deleted one", async () => {
      const f = await fixture();
      const { project } = await createProjectFixture({
        workspaceId: f.workspaceId,
      });
      const room = (await list(f, f.alice)).projects[0].id;
      await send(f, f.alice, room, "Hello");
      const archive = (archivedAt: Date | null) =>
        db
          .update(schema.projectTable)
          .set({ archivedAt })
          .where(eq(schema.projectTable.id, project.id));
      await archive(new Date());
      expect((await list(f, f.alice)).projects).toEqual([]);
      expect((await history(f, f.alice, room)).messages).toHaveLength(1);
      await archive(null);
      expect((await list(f, f.alice)).projects).toMatchObject([{ id: room }]);

      await db
        .delete(schema.projectTable)
        .where(eq(schema.projectTable.id, project.id));
      expect((await list(f, f.alice)).projects).toEqual([]);
      expect(await db.$count(schema.chatMessageTable)).toBe(0);
    });
  });

  describe("files", () => {
    const details = {
      filename: "Q3 plan.pdf",
      contentType: "application/pdf",
      size: 2048,
    };
    const filesPath = (f: Fixture, conversationId: string) =>
      `/chat/${f.workspaceId}/conversations/${conversationId}/files`;

    async function upload(f: Fixture, user: User, conversationId: string) {
      const signed = await f.as(user)(
        `${filesPath(f, conversationId)}/upload`,
        "POST",
        details,
      );
      expect(signed.status).toBe(200);
      const { filePath } = (await signed.json()) as { filePath: string };
      return { ...details, filePath: `/${filePath}`, fileId: "ik_1" };
    }

    beforeEach(() => {
      vi.stubEnv("IMAGEKIT_PUBLIC_KEY", "public_test");
      vi.stubEnv("IMAGEKIT_PRIVATE_KEY", "private_test");
      vi.stubEnv("IMAGEKIT_URL_ENDPOINT", "https://ik.example.com/test");
      vi.stubEnv("MAKI_API_URL", "http://maki.test:1337");
      vi.stubGlobal(
        "fetch",
        vi.fn(
          async () =>
            new Response("contents", {
              headers: { "content-type": "application/pdf" },
            }),
        ),
      );
    });

    afterEach(() => {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    });

    it("shares a private chat's file with its two participants only", async () => {
      const f = await fixture();
      const direct = await open(f, f.alice, f.bob);
      const body = await upload(f, f.alice, direct.id);

      const finalized = await f.as(f.alice)(
        filesPath(f, direct.id),
        "POST",
        body,
      );
      expect(finalized.status).toBe(200);
      const file = (await finalized.json()) as { id: string; url: string };
      const path = `/chat/${f.workspaceId}/files/${file.id}`;
      expect(file.url).toBe(`http://maki.test:1337/api${path}`);

      for (const user of [f.alice, f.bob]) {
        const download = await f.as(user)(path);
        expect(download.status).toBe(200);
        expect(await download.text()).toBe("contents");
        expect(download.headers.get("content-disposition")).toContain(
          'attachment; filename="Q3 plan.pdf"',
        );
      }

      await db
        .update(schema.userTable)
        .set({ role: "admin" })
        .where(eq(schema.userTable.id, f.outsider.id));
      expect((await f.as(f.carol)(path)).status).toBe(404);
      expect((await f.as(f.outsider)(path)).status).toBe(403);
      expect((await f.as(null)(path)).status).toBe(401);
      // A participant cannot reach it through another workspace either.
      expect(
        (await f.as(f.bob)(`/chat/${f.bobWorkspaceId}/files/${file.id}`))
          .status,
      ).toBe(404);
      // The project file route does not know about it.
      expect((await f.as(f.alice)(`/asset/${file.id}`)).status).toBe(404);

      await leave(f.workspaceId, f.bob.id);
      expect((await f.as(f.bob)(path)).status).toBe(403);
      expect((await f.as(f.alice)(path)).status).toBe(200);
      const late = await f.as(f.alice)(
        `${filesPath(f, direct.id)}/upload`,
        "POST",
        details,
      );
      expect(late.status).toBe(403);
    });

    it("records a retried upload once and rejects other people's paths", async () => {
      const f = await fixture();
      const { shared } = await list(f, f.alice);
      const direct = await open(f, f.alice, f.bob);
      const body = await upload(f, f.alice, shared.id);

      const ids = [];
      for (let attempt = 0; attempt < 2; attempt++) {
        const response = await f.as(f.alice)(
          filesPath(f, shared.id),
          "POST",
          body,
        );
        ids.push(((await response.json()) as { id: string }).id);
      }
      expect(ids[0]).toBe(ids[1]);
      expect(await db.select().from(schema.chatFileTable)).toHaveLength(1);

      const finalize = (user: User, conversationId: string, filePath: string) =>
        f.as(user)(filesPath(f, conversationId), "POST", { ...body, filePath });
      expect((await finalize(f.bob, shared.id, body.filePath)).status).toBe(
        409,
      );
      expect((await finalize(f.alice, direct.id, body.filePath)).status).toBe(
        400,
      );
      const folder = body.filePath.slice(0, body.filePath.lastIndexOf("/"));
      expect(
        (await finalize(f.alice, shared.id, `${folder}/../secret.pdf`)).status,
      ).toBe(400);
      expect((await finalize(f.carol, direct.id, body.filePath)).status).toBe(
        404,
      );
    });

    it("explains unusable files and missing storage settings", async () => {
      const f = await fixture();
      const { shared } = await list(f, f.alice);
      const request = (change: object) =>
        f.as(f.alice)(`${filesPath(f, shared.id)}/upload`, "POST", {
          ...details,
          ...change,
        });

      expect((await request({ size: 0 })).status).toBe(400);
      expect((await request({ size: 50 * 1024 * 1024 })).status).toBe(400);
      expect((await request({ filename: "a\0.pdf" })).status).toBe(400);
      vi.stubEnv("IMAGEKIT_PRIVATE_KEY", "");
      expect((await request({})).status).toBe(503);
    });
  });

  it("delivers identifiers only to the people allowed to read them", async () => {
    const f = await fixture();
    await initializeWebSocketAdapter();
    const room = (await list(f, f.alice)).shared.id;
    const { id } = await open(f, f.alice, f.bob);
    const [alice, bob, carol, outsider] = [
      f.alice,
      f.bob,
      f.carol,
      f.outsider,
    ].map((user) => listen(user.id));

    await send(f, f.alice, id, "Private text");
    await vi.waitFor(() => {
      expect(alice.events()).toHaveLength(1);
      expect(bob.events()).toHaveLength(1);
    });
    await send(f, f.bob, room, "Room text");
    await vi.waitFor(() => expect(carol.events()).toHaveLength(1));
    expect(carol.events()[0].conversationId).toBe(room);
    expect(outsider.events()).toHaveLength(0);
    for (const socket of [alice, bob, carol]) {
      expect(socket.raw()).not.toContain("text");
    }
    expect(carol.raw()).not.toContain(id);

    // Bob's socket stays open after removal but receives nothing more.
    await leave(f.workspaceId, f.bob.id);
    const before = bob.events().length;
    await send(f, f.alice, room, "After removal");
    await vi.waitFor(() => expect(carol.events()).toHaveLength(2));
    await publishEvent("chat.message_created", {
      workspaceId: f.workspaceId,
      conversationId: id,
      messageId: "late",
      senderId: f.alice.id,
      createdAt: new Date().toISOString(),
    });
    await vi.waitFor(() =>
      expect(alice.events().some((e) => e.messageId === "late")).toBe(true),
    );
    expect(bob.events()).toHaveLength(before);

    for (const socket of [alice, bob, carol, outsider]) socket.close();
  });
});
