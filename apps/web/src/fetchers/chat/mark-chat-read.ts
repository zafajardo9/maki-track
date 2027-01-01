import { client } from "@maki/libs";
import { HttpError } from "@/lib/http-error";

export default async function markChatRead({
  workspaceId,
  conversationId,
  messageId,
}: {
  workspaceId: string;
  conversationId: string;
  messageId: string;
}) {
  const response = await client.chat[":workspaceId"].conversations[
    ":conversationId"
  ].read.$put({
    param: { workspaceId, conversationId },
    json: { messageId },
  });
  if (!response.ok) {
    throw new HttpError(response.status, await response.text());
  }
  return response.json();
}
