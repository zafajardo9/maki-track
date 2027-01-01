import { z } from "../openapi";

// Keep in step with CHAT_MESSAGE_MAX_LENGTH in apps/web/src/lib/chat.ts.
export const CHAT_MESSAGE_MAX_LENGTH = 4000;

export const chatWorkspaceParam = z.object({ workspaceId: z.string() });

export const chatConversationParam = z.object({
  workspaceId: z.string(),
  conversationId: z.string(),
});

export const openDirectConversationBody = z.object({
  userId: z.string().min(1).openapi({
    description: "The coworker to message. Must be a current member.",
  }),
});

export const listChatMessagesQuery = z
  .object({
    before: z.string().min(1).optional().openapi({
      description: "Return messages older than this message ID.",
    }),
    after: z.string().min(1).optional().openapi({
      description:
        "Return messages newer than this message ID, oldest first. Use it to catch up after reconnecting.",
    }),
    limit: z
      .string()
      .optional()
      .default("50")
      .transform(Number)
      .pipe(
        z
          .number()
          .int("Limit must be an integer")
          .min(1, "Limit must be at least 1")
          .max(100, "Limit must not exceed 100"),
      ),
  })
  .refine((query) => !(query.before && query.after), {
    message: "Use either before or after, not both",
  });

export const sendChatMessageBody = z.object({
  body: z
    .string()
    .trim()
    .min(1, "Message cannot be empty")
    .max(
      CHAT_MESSAGE_MAX_LENGTH,
      `Message must not exceed ${CHAT_MESSAGE_MAX_LENGTH} characters`,
    )
    // PostgreSQL text cannot hold NUL.
    .refine((body) => !body.includes("\0"), "Message has invalid characters")
    .openapi({
      description: `Plain text, up to ${CHAT_MESSAGE_MAX_LENGTH} characters. Line breaks are kept; surrounding whitespace is removed.`,
    }),
  requestId: z.string().min(8).max(64).openapi({
    description:
      "Client-generated ID, unique per sender. Repeating a send with the same ID returns the stored message instead of creating another.",
  }),
});

export const markChatReadBody = z.object({
  messageId: z.string().min(1).openapi({
    description: "The newest message the caller has seen.",
  }),
});
