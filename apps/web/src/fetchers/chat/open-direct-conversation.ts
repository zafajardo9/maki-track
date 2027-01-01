import { client } from "@maki/libs";
import { HttpError } from "@/lib/http-error";

export default async function openDirectConversation({
  workspaceId,
  userId,
}: {
  workspaceId: string;
  userId: string;
}) {
  const response = await client.chat[":workspaceId"].direct.$post({
    param: { workspaceId },
    json: { userId },
  });
  if (!response.ok) {
    throw new HttpError(response.status, await response.text());
  }
  return response.json();
}
