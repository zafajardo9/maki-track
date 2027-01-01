import { and, eq, inArray, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db, { schema } from "../../database";
import { publishEvent } from "../../events";
import { conversationNotFound, visibleConversation } from "../access";
import { selectMessages } from "./list-messages";

const {
  chatConversationTable: conversation,
  chatMessageTable: message,
  userTable,
  workspaceUserTable,
} = schema;

async function sendMessage({
  userId,
  workspaceId,
  conversationId,
  body,
  requestId,
}: {
  userId: string;
  workspaceId: string;
  conversationId: string;
  body: string;
  requestId: string;
}) {
  const { stored, created } = await db.transaction(async (tx) => {
    // Locking the conversation serializes its sends. Commit order then equals
    // timestamp order, so catching up from a cursor can never skip a message.
    const [target] = await tx
      .select({
        kind: conversation.kind,
        participantAId: conversation.participantAId,
        participantBId: conversation.participantBId,
      })
      .from(conversation)
      .where(
        and(
          eq(conversation.id, conversationId),
          visibleConversation(userId, workspaceId),
        ),
      )
      .for("update");
    if (!target) throw conversationNotFound();

    const peerId =
      target.participantAId === userId
        ? target.participantBId
        : target.participantAId;
    const required = peerId ? [userId, peerId] : [userId];

    // Recheck membership under a lock: a concurrent removal either happened
    // already and is seen here, or waits until this message is stored.
    const members = await tx
      .select({ userId: workspaceUserTable.userId })
      .from(workspaceUserTable)
      .where(
        and(
          eq(workspaceUserTable.workspaceId, workspaceId),
          inArray(workspaceUserTable.userId, required),
        ),
      )
      .for("key share");
    const isMember = (id: string) =>
      members.some((member) => member.userId === id);
    if (!isMember(userId)) {
      throw new HTTPException(403, {
        message: "Only workspace members can use chat",
      });
    }

    const reusedRequest = () =>
      new HTTPException(409, {
        message: "This request ID was already used for another message",
      });
    const [existing] = await selectMessages(userId, tx).where(
      and(eq(message.senderId, userId), eq(message.requestId, requestId)),
    );
    if (existing) {
      if (existing.conversationId !== conversationId || existing.body !== body)
        throw reusedRequest();
      return { stored: existing, created: false };
    }

    if (target.kind === "direct" && (!peerId || !isMember(peerId))) {
      throw new HTTPException(403, {
        message: "That person is no longer a member of this workspace",
      });
    }

    const [updated] = await tx
      .update(conversation)
      .set({
        // Strictly increasing per conversation, even if the clock steps back.
        lastMessageAt: sql`greatest(
          date_trunc('milliseconds', clock_timestamp() at time zone 'utc'),
          ${conversation.lastMessageAt} + interval '1 millisecond'
        )`,
      })
      .where(eq(conversation.id, conversationId))
      .returning({ lastMessageAt: conversation.lastMessageAt });
    const [sender] = await tx
      .select({ name: userTable.name })
      .from(userTable)
      .where(eq(userTable.id, userId));
    if (!updated?.lastMessageAt || !sender) throw conversationNotFound();

    const [inserted] = await tx
      .insert(message)
      .values({
        conversationId,
        senderId: userId,
        senderName: sender.name,
        body,
        requestId,
        createdAt: updated.lastMessageAt,
      })
      .onConflictDoNothing()
      .returning({ id: message.id });
    // Only a simultaneous send to another conversation can conflict here.
    if (!inserted) throw reusedRequest();

    const [saved] = await selectMessages(userId, tx).where(
      eq(message.id, inserted.id),
    );
    if (!saved) throw conversationNotFound();
    return { stored: saved, created: true };
  });

  if (created) {
    // Identifiers only. Recipients fetch the text through the authorized API.
    await publishEvent("chat.message_created", {
      workspaceId,
      conversationId,
      messageId: stored.id,
      senderId: userId,
      createdAt: stored.createdAt.toISOString(),
    });
  }

  return stored;
}

export default sendMessage;
