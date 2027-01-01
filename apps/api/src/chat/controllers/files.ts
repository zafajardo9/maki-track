import { and, eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db, { schema } from "../../database";
import {
  createFolderUploadAuth,
  isFileInFolder,
  isImageKitConfigured,
  normalizeImageKitFilePath,
  sanitizePathSegment,
  validateTaskAssetUploadInput,
} from "../../storage/imagekit";
import { streamStoredFile } from "../../storage/stream-stored-file";
import { visibleConversation } from "../access";
import { getConversation } from "./get-conversations";

const { chatConversationTable: conversation, chatFileTable: file } = schema;

type Upload = {
  userId: string;
  workspaceId: string;
  conversationId: string;
  filename: string;
  contentType: string;
  size: number;
};

const conversationFolder = (upload: Upload) =>
  `workspace/${sanitizePathSegment(upload.workspaceId)}/chat/${upload.conversationId}`;

async function assertCanUpload(upload: Upload) {
  const { canSend } = await getConversation(
    upload.userId,
    upload.workspaceId,
    upload.conversationId,
  );
  if (!canSend) {
    throw new HTTPException(403, {
      message: "That person is no longer a member of this workspace",
    });
  }

  try {
    validateTaskAssetUploadInput(upload.contentType, upload.size);
  } catch (error) {
    throw new HTTPException(400, {
      message: error instanceof Error ? error.message : "Invalid file",
    });
  }
}

export async function createFileUpload(upload: Upload) {
  await assertCanUpload(upload);
  if (!isImageKitConfigured()) {
    throw new HTTPException(503, {
      message: "File uploads are not configured on this instance",
    });
  }
  return createFolderUploadAuth(conversationFolder(upload), upload.filename);
}

export async function finalizeFileUpload(
  upload: Upload & { filePath: string; fileId: string },
): Promise<string> {
  await assertCanUpload(upload);

  const objectKey = normalizeImageKitFilePath(upload.filePath);
  if (!isFileInFolder(objectKey, conversationFolder(upload))) {
    throw new HTTPException(400, {
      message: "The file path does not belong to this conversation",
    });
  }

  const [created] = await db
    .insert(file)
    .values({
      conversationId: upload.conversationId,
      objectKey,
      imageKitFileId: upload.fileId,
      filename: upload.filename,
      mimeType: upload.contentType,
      size: upload.size,
      createdBy: upload.userId,
    })
    .onConflictDoNothing({ target: file.objectKey })
    .returning({ id: file.id });
  if (created) return created.id;

  // A retry gets its own record back. Nobody can take over another's file.
  const [existing] = await db
    .select({ id: file.id })
    .from(file)
    .where(
      and(eq(file.objectKey, objectKey), eq(file.createdBy, upload.userId)),
    );
  if (!existing) {
    throw new HTTPException(409, { message: "This file already exists" });
  }
  return existing.id;
}

export async function downloadFile({
  userId,
  workspaceId,
  fileId,
}: {
  userId: string;
  workspaceId: string;
  fileId: string;
}) {
  const [stored] = await db
    .select({
      objectKey: file.objectKey,
      mimeType: file.mimeType,
      filename: file.filename,
    })
    .from(file)
    .innerJoin(conversation, eq(file.conversationId, conversation.id))
    .where(
      and(eq(file.id, fileId), await visibleConversation(userId, workspaceId)),
    );

  // The same answer for a missing file and for one in someone else's chat.
  if (!stored) throw new HTTPException(404, { message: "File not found" });

  return streamStoredFile(stored, { cacheControl: "private, max-age=120" });
}
