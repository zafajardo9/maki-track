import { nullableResponseTimestamp, responseTimestamp, z } from "../openapi";

export const chatConversationSchema = z
  .object({
    id: z.string(),
    workspaceId: z.string(),
    kind: z.enum(["shared", "direct", "group", "project"]),
    name: z
      .string()
      .nullable()
      .openapi({ description: "The group's name, or null for other kinds." }),
    project: z
      .object({
        id: z.string(),
        name: z.string(),
        icon: z.string().nullable(),
      })
      .nullable()
      .openapi({
        description: "The project this room belongs to, or null otherwise.",
      }),
    members: z
      .array(
        z.object({
          id: z.string(),
          name: z.string(),
          image: z.string().nullable(),
        }),
      )
      .openapi({
        description:
          "Everyone in a group, including the caller. Empty for other kinds.",
      }),
    peer: z
      .object({
        id: z.string().nullable().openapi({
          description: "Null when the coworker's account was deleted.",
        }),
        name: z.string(),
        image: z.string().nullable(),
      })
      .nullable()
      .openapi({
        description:
          "The other participant in a direct chat, or null otherwise.",
      }),
    canSend: z.boolean().openapi({
      description:
        "False when the other participant is no longer a workspace member.",
    }),
    hasUnread: z.boolean(),
    lastMessageAt: nullableResponseTimestamp,
  })
  .openapi("ChatConversation");

export const chatConversationListSchema = z
  .object({
    shared: chatConversationSchema,
    projects: z.array(chatConversationSchema).openapi({
      description:
        "One room per active project the caller can access, in sidebar order.",
    }),
    groups: z.array(chatConversationSchema).openapi({
      description:
        "Groups the caller belongs to, most recent first. Groups without messages come first.",
    }),
    direct: z.array(chatConversationSchema).openapi({
      description:
        "The caller's direct conversations that have messages, most recent first.",
    }),
  })
  .openapi("ChatConversationList");

export const chatMessageSchema = z
  .object({
    id: z.string(),
    conversationId: z.string(),
    senderId: z.string().nullable().openapi({
      description: "Null when the sender's account was deleted.",
    }),
    senderName: z.string(),
    senderImage: z.string().nullable(),
    body: z.string(),
    requestId: z.string().nullable().openapi({
      description: "The send request ID, only on the caller's own messages.",
    }),
    createdAt: responseTimestamp,
  })
  .openapi("ChatMessage");

export const chatMessagePageSchema = z
  .object({
    messages: z
      .array(chatMessageSchema)
      .openapi({ description: "Messages in chronological order." }),
    hasMore: z.boolean().openapi({
      description: "Whether more messages exist in the requested direction.",
    }),
  })
  .openapi("ChatMessagePage");

export const chatFileSchema = z
  .object({
    id: z.string(),
    url: z.string().openapi({
      description:
        "Where the conversation's readers can download the file. Reference it from a message body.",
    }),
  })
  .openapi("ChatFile");

export const chatReadSchema = z
  .object({ success: z.literal(true) })
  .openapi("ChatReadResult");

export const chatGroupMemberRemovedSchema = z
  .object({ success: z.literal(true) })
  .openapi("ChatGroupMemberRemoved");
