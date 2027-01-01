import { client } from "@maki/libs";
import { HttpError } from "@/lib/http-error";

export default async function getChatMessages({
  workspaceId,
  conversationId,
  ...query
}: {
  workspaceId: string;
  conversationId: string;
  before?: string;
  after?: string;
}) {
  const response = await client.chat[":workspaceId"].conversations[
    ":conversationId"
  ].messages.$get({ param: { workspaceId, conversationId }, query });
  if (!response.ok) {
    throw new HttpError(response.status, await response.text());
  }
  return response.json();
}
