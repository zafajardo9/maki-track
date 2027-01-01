import { client } from "@maki/libs";
import { HttpError } from "@/lib/http-error";

export default async function sendChatMessage({
  workspaceId,
  conversationId,
  body,
  requestId,
}: {
  workspaceId: string;
  conversationId: string;
  body: string;
  requestId: string;
}) {
  const response = await client.chat[":workspaceId"].conversations[
    ":conversationId"
  ].messages.$post({
    param: { workspaceId, conversationId },
    json: { body, requestId },
  });
  if (!response.ok) {
    throw new HttpError(response.status, await response.text());
  }
  return response.json();
}
