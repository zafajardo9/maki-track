import { and, eq, or, type SQL } from "drizzle-orm";
import type { Context, Next } from "hono";
import { HTTPException } from "hono/http-exception";
import db, { schema } from "../database";

const { chatConversationTable, workspaceUserTable } = schema;

/**
 * Chat is readable by current members only. `workspaceAccess` lets instance
 * admins into every workspace, which must not extend to conversations.
 */
export async function requireChatMember(c: Context, next: Next) {
  const [member] = await db
    .select({ id: workspaceUserTable.id })
    .from(workspaceUserTable)
    .where(
      and(
        eq(workspaceUserTable.workspaceId, c.get("workspaceId")),
        eq(workspaceUserTable.userId, c.get("userId")),
      ),
    )
    .limit(1);

  if (!member) {
    throw new HTTPException(403, {
      message: "Only workspace members can use chat",
    });
  }

  return next();
}

/**
 * The shared room, or a direct conversation the user takes part in. Every chat
 * query goes through this so that no role or guessed ID opens a private chat.
 */
export function visibleConversation(
  userId: string,
  workspaceId: string,
): SQL | undefined {
  return and(
    eq(chatConversationTable.workspaceId, workspaceId),
    or(
      eq(chatConversationTable.kind, "shared"),
      eq(chatConversationTable.participantAId, userId),
      eq(chatConversationTable.participantBId, userId),
    ),
  );
}

// The same 404 covers missing and private conversations, so the response does
// not reveal that someone else's conversation exists.
export function conversationNotFound() {
  return new HTTPException(404, { message: "Conversation not found" });
}

export async function assertConversationVisible(
  userId: string,
  workspaceId: string,
  conversationId: string,
) {
  const [conversation] = await db
    .select({ id: chatConversationTable.id })
    .from(chatConversationTable)
    .where(
      and(
        eq(chatConversationTable.id, conversationId),
        visibleConversation(userId, workspaceId),
      ),
    )
    .limit(1);

  if (!conversation) throw conversationNotFound();
}

/** Current members who may know about activity in a conversation. */
export async function getConversationAudience(
  conversationId: string,
): Promise<string[]> {
  const rows = await db
    .selectDistinct({ userId: workspaceUserTable.userId })
    .from(chatConversationTable)
    .innerJoin(
      workspaceUserTable,
      and(
        eq(workspaceUserTable.workspaceId, chatConversationTable.workspaceId),
        or(
          eq(chatConversationTable.kind, "shared"),
          eq(workspaceUserTable.userId, chatConversationTable.participantAId),
          eq(workspaceUserTable.userId, chatConversationTable.participantBId),
        ),
      ),
    )
    .where(eq(chatConversationTable.id, conversationId));

  return rows.map((row) => row.userId);
}
