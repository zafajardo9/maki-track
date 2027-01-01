import { and, asc, desc, eq, type SQL, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db, { schema } from "../../database";
import { assertConversationVisible } from "../access";

const { chatMessageTable: message, userTable } = schema;

export function selectMessages(
  userId: string,
  executor: Pick<typeof db, "select"> = db,
) {
  return executor
    .select({
      id: message.id,
      conversationId: message.conversationId,
      senderId: message.senderId,
      senderName: sql<string>`coalesce(${userTable.name}, ${message.senderName})`,
      senderImage: userTable.image,
      body: message.body,
      requestId: sql<
        string | null
      >`case when ${message.senderId} = ${userId} then ${message.requestId} end`,
      createdAt: message.createdAt,
    })
    .from(message)
    .leftJoin(userTable, eq(userTable.id, message.senderId));
}

async function listMessages({
  userId,
  workspaceId,
  conversationId,
  before,
  after,
  limit,
}: {
  userId: string;
  workspaceId: string;
  conversationId: string;
  before?: string;
  after?: string;
  limit: number;
}) {
  await assertConversationVisible(userId, workspaceId, conversationId);

  const cursorId = before ?? after;
  let range: SQL | undefined;
  if (cursorId) {
    const [cursor] = await db
      .select({ id: message.id })
      .from(message)
      .where(
        and(
          eq(message.id, cursorId),
          eq(message.conversationId, conversationId),
        ),
      )
      .limit(1);
    if (!cursor) {
      throw new HTTPException(400, { message: "Unknown message cursor" });
    }
    range = sql`(${message.createdAt}, ${message.id}) ${sql.raw(before ? "<" : ">")} (
      select edge.created_at, edge.id from chat_message edge where edge.id = ${cursorId}
    )`;
  }

  const direction = after ? asc : desc;
  const rows = await selectMessages(userId)
    .where(and(eq(message.conversationId, conversationId), range))
    .orderBy(direction(message.createdAt), direction(message.id))
    .limit(limit + 1);

  const page = rows.slice(0, limit);
  return {
    messages: after ? page : page.reverse(),
    hasMore: rows.length > limit,
  };
}

export default listMessages;
