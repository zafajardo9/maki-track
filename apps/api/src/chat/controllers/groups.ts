import { and, eq, inArray, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db, { schema } from "../../database";
import { publishEvent } from "../../events";
import {
  conversationNotFound,
  getConversationAudience,
  visibleConversation,
} from "../access";
import { getConversation } from "./get-conversations";

const {
  chatConversationTable: conversation,
  chatMemberTable: member,
  workspaceUserTable,
} = schema;

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type GroupTarget = {
  userId: string;
  workspaceId: string;
  conversationId: string;
};

async function insertMembers(
  tx: Transaction,
  workspaceId: string,
  conversationId: string,
  userIds: string[],
) {
  const wanted = [...new Set(userIds)];
  // Locked so that nobody leaves the workspace between this check and the
  // insert.
  const found = await tx
    .select({ id: workspaceUserTable.id, userId: workspaceUserTable.userId })
    .from(workspaceUserTable)
    .where(
      and(
        eq(workspaceUserTable.workspaceId, workspaceId),
        inArray(workspaceUserTable.userId, wanted),
      ),
    )
    .for("key share");
  const seats = new Map(found.map((row) => [row.userId, row.id]));
  if (seats.size !== wanted.length) {
    throw new HTTPException(404, {
      message: "Someone you chose is not a member of this workspace",
    });
  }

  await tx
    .insert(member)
    .values(
      [...seats.values()].map((workspaceMemberId) => ({
        conversationId,
        workspaceMemberId,
        // The database clock in UTC, like message times, which it is compared
        // with to decide what is new.
        joinedAt: sql`clock_timestamp() at time zone 'utc'`,
      })),
    )
    .onConflictDoNothing();
}

/** Runs a change on a group the caller belongs to, one change at a time. */
async function changeGroup(
  { userId, workspaceId, conversationId }: GroupTarget,
  change: (tx: Transaction) => Promise<void>,
) {
  const visible = await visibleConversation(userId, workspaceId);
  await db.transaction(async (tx) => {
    const [group] = await tx
      .select({ id: conversation.id })
      .from(conversation)
      .where(
        and(
          eq(conversation.id, conversationId),
          eq(conversation.kind, "group"),
          visible,
        ),
      )
      .for("update");
    if (!group) throw conversationNotFound();
    await change(tx);
  });
}

// Tells the people concerned to fetch their own list again. It carries no
// names, and nobody else learns that the group exists.
async function announce(workspaceId: string, userIds: string[]) {
  await publishEvent("chat.access_changed", { workspaceId, userIds });
}

export async function createGroup({
  userId,
  workspaceId,
  name,
  userIds,
}: {
  userId: string;
  workspaceId: string;
  name: string;
  userIds: string[];
}) {
  const id = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(conversation)
      .values({ workspaceId, kind: "group", name })
      .returning({ id: conversation.id });
    if (!created) throw conversationNotFound();
    await insertMembers(tx, workspaceId, created.id, [userId, ...userIds]);
    return created.id;
  });
  await announce(workspaceId, await getConversationAudience(id));
  return getConversation(userId, workspaceId, id);
}

export async function renameGroup(target: GroupTarget, name: string) {
  const { userId, workspaceId, conversationId } = target;
  await changeGroup(target, async (tx) => {
    await tx
      .update(conversation)
      .set({ name })
      .where(eq(conversation.id, conversationId));
  });
  await announce(workspaceId, await getConversationAudience(conversationId));
  return getConversation(userId, workspaceId, conversationId);
}

export async function addGroupMembers(target: GroupTarget, userIds: string[]) {
  const { userId, workspaceId, conversationId } = target;
  await changeGroup(target, (tx) =>
    insertMembers(tx, workspaceId, conversationId, userIds),
  );
  await announce(workspaceId, await getConversationAudience(conversationId));
  return getConversation(userId, workspaceId, conversationId);
}

/** Removes someone, or lets the caller leave. */
export async function removeGroupMember(
  target: GroupTarget,
  removedUserId: string,
) {
  const { workspaceId, conversationId } = target;
  await changeGroup(target, async (tx) => {
    await tx.delete(member).where(
      and(
        eq(member.conversationId, conversationId),
        inArray(
          member.workspaceMemberId,
          tx
            .select({ id: workspaceUserTable.id })
            .from(workspaceUserTable)
            .where(
              and(
                eq(workspaceUserTable.workspaceId, workspaceId),
                eq(workspaceUserTable.userId, removedUserId),
              ),
            ),
        ),
      ),
    );
    // Nobody could ever open an empty group again.
    const left = await tx.$count(
      member,
      eq(member.conversationId, conversationId),
    );
    if (left === 0) {
      await tx.delete(conversation).where(eq(conversation.id, conversationId));
    }
  });
  await announce(workspaceId, [
    removedUserId,
    ...(await getConversationAudience(conversationId)),
  ]);
  return { success: true as const };
}
