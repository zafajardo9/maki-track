import { client } from "@maki/libs";
import { HttpError } from "@/lib/http-error";

export default async function getWorkspaceMembers(workspaceId: string) {
  const response = await client.workspace[":workspaceId"].members.$get({
    param: { workspaceId },
  });
  if (!response.ok) {
    throw new HttpError(response.status, await response.text());
  }
  return response.json();
}
