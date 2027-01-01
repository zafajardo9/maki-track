import { and, eq, inArray } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db, { schema } from "../../database";
import { getConversation } from "./get-conversations";

const { chatConversationTable, userTable, workspaceUserTable } = schema;

async function openDirectConversation(
  userId: string,
  workspaceId: string,
  peerId: string,
) {
  if (peerId === userId) {
    throw new HTTPException(400, { message: "You cannot message yourself" });
  }

  const members = await db
    .selectDistinct({ id: userTable.id, name: userTable.name })
    .from(workspaceUserTable)
    .innerJoin(userTable, eq(workspaceUserTable.userId, userTable.id))
    .where(
      and(
        eq(workspaceUserTable.workspaceId, workspaceId),
        inArray(workspaceUserTable.userId, [userId, peerId]),
      ),
    );

  // Code-unit order, matching the table's "C" collation check.
  const [a, b] = members.sort((x, y) => (x.id < y.id ? -1 : 1));
  if (!a || !b) {
    throw new HTTPException(404, {
      message: "That person is not a member of this workspace",
    });
  }

  await db
    .insert(chatConversationTable)
    .values({
      workspaceId,
      kind: "direct",
      participantAId: a.id,
      participantBId: b.id,
      participantAName: a.name,
      participantBName: b.name,
    })
    .onConflictDoNothing();

  const [conversation] = await db
    .select({ id: chatConversationTable.id })
    .from(chatConversationTable)
    .where(
      and(
        eq(chatConversationTable.workspaceId, workspaceId),
        eq(chatConversationTable.kind, "direct"),
        eq(chatConversationTable.participantAId, a.id),
        eq(chatConversationTable.participantBId, b.id),
      ),
    )
    .limit(1);

  return getConversation(userId, workspaceId, conversation?.id ?? "");
}

export default openDirectConversation;
