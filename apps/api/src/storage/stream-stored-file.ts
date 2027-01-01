import { HTTPException } from "hono/http-exception";
import { getPrivateObject } from "./imagekit";

const SAFE_INLINE_ASSET_TYPES = new Set([
  "image/apng",
  "image/avif",
  "image/gif",
  "image/heic",
  "image/heif",
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

function buildContentDisposition(filename: string, inline: boolean) {
  const normalized = filename
    .normalize("NFC")
    .replace(/[\r\n"]/g, "")
    .trim();
  const safeFilename = normalized || "file";
  const asciiFallback =
    safeFilename
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[\\/]/g, "-")
      .replace(/[^\x20-\x7E]+/g, "_")
      .replace(/\s+/g, " ")
      .trim() || "file";
  const encodedFilename = encodeURIComponent(safeFilename).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );

  const disposition = inline ? "inline" : "attachment";
  return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encodedFilename}`;
}

type StoredFile = { objectKey: string; mimeType: string; filename: string };

/** Streams a private file. The caller must have authorized the request. */
export async function streamStoredFile(
  file: StoredFile,
  { cacheControl }: { cacheControl: string },
) {
  try {
    const object = await getPrivateObject(file.objectKey);
    const storedContentType =
      (object.contentType || file.mimeType)
        .toLowerCase()
        .split(";")[0]
        ?.trim() ?? "";
    const inline = SAFE_INLINE_ASSET_TYPES.has(storedContentType);

    return new Response(object.body as BodyInit, {
      headers: {
        "Cache-Control": cacheControl,
        "Content-Disposition": buildContentDisposition(file.filename, inline),
        "Content-Length": object.contentLength?.toString() || "",
        "Content-Type": inline ? storedContentType : "application/octet-stream",
        "X-Content-Type-Options": "nosniff",
        ETag: object.etag || "",
        "Last-Modified": object.lastModified?.toUTCString() || "",
      },
    });
  } catch (error) {
    console.error("Failed to stream asset:", error);
    throw new HTTPException(404, { message: "Asset object not found" });
  }
}
