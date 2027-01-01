import { client } from "@maki/libs";
import { HttpError } from "@/lib/http-error";

export default async function getChatConversations(workspaceId: string) {
  const response = await client.chat[":workspaceId"].conversations.$get({
    param: { workspaceId },
  });
  if (!response.ok) {
    throw new HttpError(response.status, await response.text());
  }
  return response.json();
}
