import { and, eq, exists, or, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Context, Next } from "hono";
import { HTTPException } from "hono/http-exception";
import db, { schema } from "../database";
import {
  getProjectAudience,
  projectAccessCondition,
} from "../utils/project-access";

const {
  chatConversationTable,
  chatMemberTable,
  projectTable,
  workspaceUserTable,
} = schema;

// Aliased so it can sit inside a query that already reads workspace_member.
const groupMember = alias(workspaceUserTable, "group_member");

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

function isGroupMember(userId: string | typeof workspaceUserTable.userId) {
  return exists(
    db
      .select({ one: sql`1` })
      .from(chatMemberTable)
      .innerJoin(
        groupMember,
        eq(groupMember.id, chatMemberTable.workspaceMemberId),
      )
      .where(
        and(
          eq(chatMemberTable.conversationId, chatConversationTable.id),
          eq(groupMember.userId, userId),
        ),
      ),
  );
}

/**
 * The shared room, a direct conversation or group the user takes part in, or
 * the room of a project they can access. Every chat query goes through this so
 * that no role or guessed ID opens a private chat.
 */
export async function visibleConversation(
  userId: string,
  workspaceId: string,
): Promise<SQL | undefined> {
  const canAccessProject = await projectAccessCondition(userId);
  return and(
    eq(chatConversationTable.workspaceId, workspaceId),
    or(
      eq(chatConversationTable.kind, "shared"),
      eq(chatConversationTable.participantAId, userId),
      eq(chatConversationTable.participantBId, userId),
      and(eq(chatConversationTable.kind, "group"), isGroupMember(userId)),
      and(
        eq(chatConversationTable.kind, "project"),
        exists(
          db
            .select({ one: sql`1` })
            .from(projectTable)
            .where(
              and(
                eq(projectTable.id, chatConversationTable.projectId),
                canAccessProject,
              ),
            ),
        ),
      ),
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
        await visibleConversation(userId, workspaceId),
      ),
    )
    .limit(1);

  if (!conversation) throw conversationNotFound();
}

/** Current members who may know about activity in a conversation. */
export async function getConversationAudience(
  conversationId: string,
): Promise<string[]> {
  const [conversation] = await db
    .select({ projectId: chatConversationTable.projectId })
    .from(chatConversationTable)
    .where(eq(chatConversationTable.id, conversationId));
  if (!conversation) return [];
  if (conversation.projectId) return getProjectAudience(conversation.projectId);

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
          isGroupMember(workspaceUserTable.userId),
        ),
      ),
    )
    .where(eq(chatConversationTable.id, conversationId));

  return rows.map((row) => row.userId);
}
