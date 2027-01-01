import {
  createChatFileUpload,
  finalizeChatFile,
} from "@/fetchers/chat/chat-file-upload";
import type { ChatTarget } from "@/lib/chat";
import {
  getImageAltText,
  isSupportedImageFile,
  postSignedUpload,
  type UploadedAsset,
} from "@/lib/upload-task-image";

/** Uploads a file that only the conversation's readers can download. */
export async function uploadChatFile(
  { workspaceId, conversationId }: ChatTarget,
  file: File,
): Promise<UploadedAsset> {
  const conversation = { workspaceId, conversationId };
  const details = {
    filename: file.name || "file",
    contentType: file.type || "application/octet-stream",
    size: file.size,
  };

  const signed = await createChatFileUpload(conversation, details);
  const { fileId, filePath } = await postSignedUpload(file, signed);
  const { url } = await finalizeChatFile(conversation, {
    ...details,
    fileId,
    filePath,
  });

  return {
    url,
    alt: getImageAltText(details.filename),
    filename: details.filename,
    kind: isSupportedImageFile(file) ? "image" : "attachment",
    mimeType: details.contentType,
    size: details.size,
  };
}
