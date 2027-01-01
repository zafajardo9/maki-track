import { and, eq, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db, { schema } from "../../database";
import { assertConversationVisible } from "../access";

const { chatMessageTable, chatReadTable } = schema;

async function markConversationRead({
  userId,
  workspaceId,
  conversationId,
  messageId,
}: {
  userId: string;
  workspaceId: string;
  conversationId: string;
  messageId: string;
}) {
  await assertConversationVisible(userId, workspaceId, conversationId);

  const [seen] = await db
    .select({ createdAt: chatMessageTable.createdAt })
    .from(chatMessageTable)
    .where(
      and(
        eq(chatMessageTable.id, messageId),
        eq(chatMessageTable.conversationId, conversationId),
      ),
    )
    .limit(1);
  if (!seen) throw new HTTPException(404, { message: "Message not found" });

  await db
    .insert(chatReadTable)
    .values({ conversationId, userId, lastReadAt: seen.createdAt })
    .onConflictDoUpdate({
      target: [chatReadTable.conversationId, chatReadTable.userId],
      // Another tab may already be further ahead.
      set: {
        lastReadAt: sql`greatest(${chatReadTable.lastReadAt}, excluded.last_read_at)`,
      },
    });

  return { success: true as const };
}

export default markConversationRead;
