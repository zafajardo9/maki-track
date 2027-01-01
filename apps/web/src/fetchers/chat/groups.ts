import { client } from "@maki/libs";
import { HttpError } from "@/lib/http-error";

type Group = { workspaceId: string; conversationId: string };

const groupsRoute = client.chat[":workspaceId"].groups;

export async function createChatGroup(
  workspaceId: string,
  json: { name: string; userIds: string[] },
) {
  const response = await groupsRoute.$post({ param: { workspaceId }, json });
  if (!response.ok) {
    throw new HttpError(response.status, await response.text());
  }
  return response.json();
}

export async function renameChatGroup(param: Group, name: string) {
  const response = await groupsRoute[":conversationId"].$patch({
    param,
    json: { name },
  });
  if (!response.ok) {
    throw new HttpError(response.status, await response.text());
  }
  return response.json();
}

export async function addChatGroupMembers(param: Group, userIds: string[]) {
  const response = await groupsRoute[":conversationId"].members.$post({
    param,
    json: { userIds },
  });
  if (!response.ok) {
    throw new HttpError(response.status, await response.text());
  }
  return response.json();
}

export async function removeChatGroupMember(param: Group, userId: string) {
  const response = await groupsRoute[":conversationId"].members[
    ":userId"
  ].$delete({ param: { ...param, userId } });
  if (!response.ok) {
    throw new HttpError(response.status, await response.text());
  }
  return response.json();
}
