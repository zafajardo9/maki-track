import { client } from "@maki/libs";
import { HttpError } from "@/lib/http-error";

type Conversation = { workspaceId: string; conversationId: string };
type FileDetails = { filename: string; contentType: string; size: number };

const filesRoute =
  client.chat[":workspaceId"].conversations[":conversationId"].files;

export async function createChatFileUpload(
  param: Conversation,
  json: FileDetails,
) {
  const response = await filesRoute.upload.$post({ param, json });
  if (!response.ok) {
    throw new HttpError(response.status, await response.text());
  }
  return response.json();
}

export async function finalizeChatFile(
  param: Conversation,
  json: FileDetails & { filePath: string; fileId: string },
) {
  const response = await filesRoute.$post({ param, json });
  if (!response.ok) {
    throw new HttpError(response.status, await response.text());
  }
  return response.json();
}
