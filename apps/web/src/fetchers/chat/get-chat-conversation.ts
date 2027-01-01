import { client } from "@maki/libs";
import { HttpError } from "@/lib/http-error";

export default async function getChatConversation(param: {
  workspaceId: string;
  conversationId: string;
}) {
  const response = await client.chat[":workspaceId"].conversations[
    ":conversationId"
  ].$get({ param });
  if (!response.ok) {
    throw new HttpError(response.status, await response.text());
  }
  return response.json();
}
