import {
  and,
  asc,
  desc,
  eq,
  isNotNull,
  isNull,
  ne,
  notExists,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import db, { schema } from "../../database";
import { conversationNotFound, visibleConversation } from "../access";

const {
  chatConversationTable: conversation,
  chatReadTable: read,
  projectTable: project,
  userTable,
} = schema;

type Member = { id: string; name: string; image: string | null };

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
      name: conversation.name,
      project: { id: project.id, name: project.name, icon: project.icon },
      members: sql<Member[]>`case when ${conversation.kind} = 'group' then (
        select coalesce(
          json_agg(
            json_build_object('id', person.id, 'name', person.name, 'image', person.image)
            order by lower(person.name), person.id
          ), '[]'::json)
        from chat_member member
        join workspace_member seat on seat.id = member.workspace_member_id
        join "user" person on person.id = seat.user_id
        where member.conversation_id = ${conversation.id}
      ) else '[]'::json end`,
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
            (select member.joined_at from chat_member member
             join workspace_member seat on seat.id = member.workspace_member_id
             where member.conversation_id = ${conversation.id}
               and seat.user_id = ${userId}
             limit 1),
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
    .leftJoin(project, eq(project.id, conversation.projectId))
    .where(and(await visibleConversation(userId, workspaceId), filter))
    // Project rooms follow the sidebar's order. The rest have no project, so
    // they fall through to recent activity, with brand-new groups first.
    .orderBy(
      asc(project.position),
      asc(project.createdAt),
      desc(conversation.lastMessageAt),
      conversation.id,
    );

  return rows.map((row) => ({
    id: row.id,
    workspaceId: row.workspaceId,
    kind: row.kind,
    name: row.name,
    project: row.project,
    members: row.members,
    peer:
      row.kind === "direct"
        ? {
            id: row.peerId,
            name: row.peerName ?? row.peerNameSnapshot ?? "",
            image: row.peerImage,
          }
        : null,
    canSend: row.kind !== "direct" || row.peerIsMember,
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

/**
 * Rooms are created on first use, which covers existing and new workspaces and
 * projects alike. Unique indexes settle simultaneous first visits.
 */
async function createMissingRooms(workspaceId: string) {
  const [[shared], projects] = await Promise.all([
    db
      .select({ id: conversation.id })
      .from(conversation)
      .where(
        and(
          eq(conversation.workspaceId, workspaceId),
          eq(conversation.kind, "shared"),
        ),
      ),
    db
      .select({ id: project.id })
      .from(project)
      .where(
        and(
          eq(project.workspaceId, workspaceId),
          isNull(project.archivedAt),
          notExists(
            db
              .select({ one: sql`1` })
              .from(conversation)
              .where(eq(conversation.projectId, project.id)),
          ),
        ),
      ),
  ]);

  const missing: (typeof conversation.$inferInsert)[] = projects.map(
    ({ id }) => ({ workspaceId, kind: "project", projectId: id }),
  );
  if (!shared) missing.push({ workspaceId, kind: "shared" });
  if (missing.length > 0) {
    await db.insert(conversation).values(missing).onConflictDoNothing();
  }
}

export async function getConversations(userId: string, workspaceId: string) {
  await createMissingRooms(workspaceId);

  const all = await selectConversations(
    userId,
    workspaceId,
    and(
      // A direct thread stays out of the list until someone writes, so opening
      // one and leaving does not notify the other person.
      or(
        ne(conversation.kind, "direct"),
        isNotNull(conversation.lastMessageAt),
      ),
      isNull(project.archivedAt),
    ),
  );

  const shared = all.find((item) => item.kind === "shared");
  if (!shared) throw conversationNotFound();

  return {
    shared,
    projects: all.filter((item) => item.kind === "project"),
    groups: all.filter((item) => item.kind === "group"),
    direct: all.filter((item) => item.kind === "direct"),
  };
}
