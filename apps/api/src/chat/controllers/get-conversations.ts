import { and, desc, eq, isNotNull, type SQL, sql } from "drizzle-orm";
import db, { schema } from "../../database";
import { conversationNotFound, visibleConversation } from "../access";

const {
  chatConversationTable: conversation,
  chatReadTable: read,
  userTable,
} = schema;

async function selectConversations(
  userId: string,
  workspaceId: string,
  filter: SQL | undefined,
) {
  const callerIsA = sql`${conversation.participantAId} = ${userId}`;

  const rows = await db
    .select({
      id: conversation.id,
      workspaceId: conversation.workspaceId,
      kind: conversation.kind,
      lastMessageAt: conversation.lastMessageAt,
      peerId: userTable.id,
      peerName: userTable.name,
      peerImage: userTable.image,
      peerNameSnapshot: sql<
        string | null
      >`case when ${callerIsA} then ${conversation.participantBName} else ${conversation.participantAName} end`,
      peerIsMember: sql<boolean>`exists (
        select 1 from workspace_member peer_member
        where peer_member.workspace_id = ${conversation.workspaceId}
          and peer_member.user_id = ${userTable.id}
      )`,
      // Without a saved position, only messages since joining count as new.
      hasUnread: sql<boolean>`exists (
        select 1 from chat_message message
        where message.conversation_id = ${conversation.id}
          and message.sender_id is distinct from ${userId}
          and message.created_at > coalesce(
            ${read.lastReadAt},
            (select min(me.joined_at) from workspace_member me
             where me.workspace_id = ${conversation.workspaceId}
               and me.user_id = ${userId})
          )
      )`,
    })
    .from(conversation)
    .leftJoin(
      userTable,
      and(
        eq(conversation.kind, "direct"),
        sql`${userTable.id} = case when ${callerIsA} then ${conversation.participantBId} else ${conversation.participantAId} end`,
      ),
    )
    .leftJoin(
      read,
      and(eq(read.conversationId, conversation.id), eq(read.userId, userId)),
    )
    .where(and(visibleConversation(userId, workspaceId), filter))
    .orderBy(desc(conversation.lastMessageAt), conversation.id);

  return rows.map((row) => ({
    id: row.id,
    workspaceId: row.workspaceId,
    kind: row.kind,
    peer:
      row.kind === "direct"
        ? {
            id: row.peerId,
            name: row.peerName ?? row.peerNameSnapshot ?? "",
            image: row.peerImage,
          }
        : null,
    canSend: row.kind === "shared" || row.peerIsMember,
    hasUnread: row.hasUnread,
    lastMessageAt: row.lastMessageAt,
  }));
}

export async function getConversation(
  userId: string,
  workspaceId: string,
  conversationId: string,
) {
  const [found] = await selectConversations(
    userId,
    workspaceId,
    eq(conversation.id, conversationId),
  );
  if (!found) throw conversationNotFound();
  return found;
}

export async function getConversations(userId: string, workspaceId: string) {
  // A direct thread stays out of the list until someone writes, so opening one
  // and leaving does not notify the other person.
  const listed = sql`(${conversation.kind} = 'shared' or ${isNotNull(conversation.lastMessageAt)})`;
  let all = await selectConversations(userId, workspaceId, listed);

  if (!all.some((item) => item.kind === "shared")) {
    // Created on first use, which covers existing and new workspaces alike. The
    // partial unique index settles simultaneous first visits.
    await db
      .insert(conversation)
      .values({ workspaceId, kind: "shared" })
      .onConflictDoNothing();
    all = await selectConversations(userId, workspaceId, listed);
  }

  const shared = all.find((item) => item.kind === "shared");
  if (!shared) throw conversationNotFound();

  return { shared, direct: all.filter((item) => item.kind === "direct") };
}
