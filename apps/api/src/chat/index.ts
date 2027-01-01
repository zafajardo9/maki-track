import { requireEntitlement } from "../billing/require-entitlement-middleware";
import {
  apiRouter,
  type BaseVariables,
  createRoute,
  errorResponse,
  jsonResponse,
} from "../openapi";
import { imageUploadSchema } from "../task/response";
import { normalizeApiServerUrl } from "../utils/openapi-spec";
import { requireWorkspacePermission } from "../utils/require-workspace-permission";
import { workspaceAccess } from "../utils/workspace-access-middleware";
import { requireChatMember } from "./access";
import {
  createFileUpload,
  downloadFile,
  finalizeFileUpload,
} from "./controllers/files";
import {
  getConversation,
  getConversations,
} from "./controllers/get-conversations";
import {
  addGroupMembers,
  createGroup,
  removeGroupMember,
  renameGroup,
} from "./controllers/groups";
import listMessages from "./controllers/list-messages";
import markConversationRead from "./controllers/mark-conversation-read";
import openDirectConversation from "./controllers/open-direct-conversation";
import sendMessage from "./controllers/send-message";
import {
  chatConversationListSchema,
  chatConversationSchema,
  chatFileSchema,
  chatGroupMemberRemovedSchema,
  chatMessagePageSchema,
  chatMessageSchema,
  chatReadSchema,
} from "./response";
import {
  addChatGroupMembersBody,
  chatConversationParam,
  chatFileParam,
  chatFileUploadBody,
  chatGroupMemberParam,
  chatWorkspaceParam,
  createChatGroupBody,
  finalizeChatFileBody,
  listChatMessagesQuery,
  markChatReadBody,
  openDirectConversationBody,
  renameChatGroupBody,
  sendChatMessageBody,
} from "./schema";

// Every built-in role, including viewer, has workspace:read, so chat needs no
// project rights. Membership is checked separately because admins bypass both.
const chatMiddleware = [
  workspaceAccess.fromParam("workspaceId"),
  requireChatMember,
  requireWorkspacePermission({ workspace: ["read"] }),
] as const;

const forbidden = errorResponse("Not a current member of the workspace");
const notFound = errorResponse(
  "No such conversation, or the caller is not a participant",
);

const listConversationsRoute = createRoute({
  method: "get",
  operationId: "listChatConversations",
  path: "/{workspaceId}/conversations",
  tags: ["Chat"],
  summary: "List chat conversations",
  description:
    "Get the workspace's shared room, the rooms of projects the caller can access, and the caller's own groups and direct conversations. Other people's private conversations are never included, whatever the caller's role.",
  middleware: [...chatMiddleware] as const,
  request: { params: chatWorkspaceParam },
  responses: {
    200: jsonResponse("Conversations", chatConversationListSchema),
    403: forbidden,
  },
});

const getConversationRoute = createRoute({
  method: "get",
  operationId: "getChatConversation",
  path: "/{workspaceId}/conversations/{conversationId}",
  tags: ["Chat"],
  summary: "Get a chat conversation",
  description: "Get any conversation the caller can read.",
  middleware: [...chatMiddleware] as const,
  request: { params: chatConversationParam },
  responses: {
    200: jsonResponse("The conversation", chatConversationSchema),
    403: forbidden,
    404: notFound,
  },
});

const openDirectConversationRoute = createRoute({
  method: "post",
  operationId: "openDirectChatConversation",
  path: "/{workspaceId}/direct",
  tags: ["Chat"],
  summary: "Open a direct conversation",
  description:
    "Start or resume the private conversation between the caller and another current member. The same pair always gets the same conversation within a workspace.",
  middleware: [...chatMiddleware] as const,
  request: {
    params: chatWorkspaceParam,
    body: {
      required: true,
      content: { "application/json": { schema: openDirectConversationBody } },
    },
  },
  responses: {
    200: jsonResponse("The direct conversation", chatConversationSchema),
    400: errorResponse("The caller cannot message themselves"),
    403: forbidden,
    404: errorResponse("That person is not a member of the workspace"),
  },
});

const createGroupRoute = createRoute({
  method: "post",
  operationId: "createChatGroup",
  path: "/{workspaceId}/groups",
  tags: ["Chat"],
  summary: "Create a group chat",
  description:
    "Start a named private group with other current members. The caller is always included.",
  middleware: [...chatMiddleware] as const,
  request: {
    params: chatWorkspaceParam,
    body: {
      required: true,
      content: { "application/json": { schema: createChatGroupBody } },
    },
  },
  responses: {
    200: jsonResponse("The new group", chatConversationSchema),
    400: errorResponse("Invalid name or list of people"),
    403: forbidden,
    404: errorResponse("Someone chosen is not a member of the workspace"),
  },
});

const renameGroupRoute = createRoute({
  method: "patch",
  operationId: "renameChatGroup",
  path: "/{workspaceId}/groups/{conversationId}",
  tags: ["Chat"],
  summary: "Rename a group chat",
  description: "Any member of the group can rename it.",
  middleware: [...chatMiddleware] as const,
  request: {
    params: chatConversationParam,
    body: {
      required: true,
      content: { "application/json": { schema: renameChatGroupBody } },
    },
  },
  responses: {
    200: jsonResponse("The renamed group", chatConversationSchema),
    400: errorResponse("Invalid name or list of people"),
    403: forbidden,
    404: notFound,
  },
});

const addGroupMembersRoute = createRoute({
  method: "post",
  operationId: "addChatGroupMembers",
  path: "/{workspaceId}/groups/{conversationId}/members",
  tags: ["Chat"],
  summary: "Add people to a group chat",
  description:
    "Any member of the group can add current workspace members. They can read its earlier messages.",
  middleware: [...chatMiddleware] as const,
  request: {
    params: chatConversationParam,
    body: {
      required: true,
      content: { "application/json": { schema: addChatGroupMembersBody } },
    },
  },
  responses: {
    200: jsonResponse("The updated group", chatConversationSchema),
    400: errorResponse("Invalid name or list of people"),
    403: forbidden,
    404: notFound,
  },
});

const removeGroupMemberRoute = createRoute({
  method: "delete",
  operationId: "removeChatGroupMember",
  path: "/{workspaceId}/groups/{conversationId}/members/{userId}",
  tags: ["Chat"],
  summary: "Remove someone from a group chat",
  description:
    "Any member of the group can remove someone, or leave by passing their own ID. The group and its messages are deleted when the last person leaves.",
  middleware: [...chatMiddleware] as const,
  request: {
    params: chatGroupMemberParam,
  },
  responses: {
    200: jsonResponse("Person removed", chatGroupMemberRemovedSchema),
    403: forbidden,
    404: notFound,
  },
});

const listMessagesRoute = createRoute({
  method: "get",
  operationId: "listChatMessages",
  path: "/{workspaceId}/conversations/{conversationId}/messages",
  tags: ["Chat"],
  summary: "List chat messages",
  description:
    "Get the most recent messages in chronological order. Pass before to page into older history, or after to fetch messages missed since a known one.",
  middleware: [...chatMiddleware] as const,
  request: { params: chatConversationParam, query: listChatMessagesQuery },
  responses: {
    200: jsonResponse("A page of messages", chatMessagePageSchema),
    400: errorResponse("Invalid cursor or limit"),
    403: forbidden,
    404: notFound,
  },
});

const sendMessageRoute = createRoute({
  method: "post",
  operationId: "sendChatMessage",
  path: "/{workspaceId}/conversations/{conversationId}/messages",
  tags: ["Chat"],
  summary: "Send a chat message",
  description:
    "Send a Markdown message as the caller. Safe to retry with the same requestId.",
  middleware: [...chatMiddleware] as const,
  request: {
    params: chatConversationParam,
    body: {
      required: true,
      content: { "application/json": { schema: sendChatMessageBody } },
    },
  },
  responses: {
    200: jsonResponse("The stored message", chatMessageSchema),
    400: errorResponse("Empty or too long message"),
    403: errorResponse(
      "The caller or the other participant is not a current member",
    ),
    404: notFound,
    409: errorResponse("The requestId was used for a different message"),
  },
});

const createFileUploadRoute = createRoute({
  method: "post",
  operationId: "createChatFileUpload",
  path: "/{workspaceId}/conversations/{conversationId}/files/upload",
  tags: ["Chat"],
  summary: "Create a chat file upload",
  description:
    "Get signed upload parameters for a file to share in a conversation. POST the bytes to ImageKit with them, then finalize.",
  middleware: [...chatMiddleware, requireEntitlement] as const,
  request: {
    params: chatConversationParam,
    body: {
      required: true,
      content: { "application/json": { schema: chatFileUploadBody } },
    },
  },
  responses: {
    200: jsonResponse("The signed upload parameters", imageUploadSchema),
    400: errorResponse("Invalid file details, or the file is too large"),
    403: errorResponse(
      "The caller or the other participant is not a current member",
    ),
    404: notFound,
    503: errorResponse("File uploads are not configured on this instance"),
  },
});

const finalizeFileRoute = createRoute({
  method: "post",
  operationId: "finalizeChatFile",
  path: "/{workspaceId}/conversations/{conversationId}/files",
  tags: ["Chat"],
  summary: "Finalize a chat file upload",
  description:
    "Record an uploaded file and return the URL to reference in a message. Only people who can read the conversation can download it. Safe to retry.",
  middleware: [...chatMiddleware, requireEntitlement] as const,
  request: {
    params: chatConversationParam,
    body: {
      required: true,
      content: { "application/json": { schema: finalizeChatFileBody } },
    },
  },
  responses: {
    200: jsonResponse("The stored file", chatFileSchema),
    400: errorResponse(
      "Invalid file details, or the path does not belong to this conversation",
    ),
    403: errorResponse(
      "The caller or the other participant is not a current member",
    ),
    404: notFound,
    409: errorResponse("The path was already recorded by someone else"),
  },
});

const downloadFileRoute = createRoute({
  method: "get",
  operationId: "getChatFile",
  path: "/{workspaceId}/files/{fileId}",
  tags: ["Chat"],
  summary: "Download a chat file",
  description:
    "Download a file shared in a conversation the caller can read. Image types are served inline, everything else as an attachment.",
  middleware: [...chatMiddleware] as const,
  request: { params: chatFileParam },
  responses: {
    200: {
      description: "The file",
      content: { "*/*": { schema: { type: "string", format: "binary" } } },
    },
    403: forbidden,
    404: errorResponse("No such file, or the caller cannot read it"),
  },
});

const markReadRoute = createRoute({
  method: "put",
  operationId: "markChatConversationRead",
  path: "/{workspaceId}/conversations/{conversationId}/read",
  tags: ["Chat"],
  summary: "Mark a conversation as read",
  description:
    "Save how far the caller has read. Only the caller can see this position.",
  middleware: [...chatMiddleware] as const,
  request: {
    params: chatConversationParam,
    body: {
      required: true,
      content: { "application/json": { schema: markChatReadBody } },
    },
  },
  responses: {
    200: jsonResponse("Position saved", chatReadSchema),
    403: forbidden,
    404: errorResponse("No such conversation or message"),
  },
});

const chat = apiRouter<BaseVariables & { workspaceId: string }>()
  .openapi(listConversationsRoute, async (c) =>
    c.json(await getConversations(c.get("userId"), c.get("workspaceId")), 200),
  )
  .openapi(getConversationRoute, async (c) =>
    c.json(
      await getConversation(
        c.get("userId"),
        c.get("workspaceId"),
        c.req.valid("param").conversationId,
      ),
      200,
    ),
  )
  .openapi(openDirectConversationRoute, async (c) =>
    c.json(
      await openDirectConversation(
        c.get("userId"),
        c.get("workspaceId"),
        c.req.valid("json").userId,
      ),
      200,
    ),
  )
  .openapi(createGroupRoute, async (c) =>
    c.json(
      await createGroup({
        userId: c.get("userId"),
        workspaceId: c.get("workspaceId"),
        ...c.req.valid("json"),
      }),
      200,
    ),
  )
  .openapi(renameGroupRoute, async (c) =>
    c.json(
      await renameGroup(
        {
          userId: c.get("userId"),
          workspaceId: c.get("workspaceId"),
          conversationId: c.req.valid("param").conversationId,
        },
        c.req.valid("json").name,
      ),
      200,
    ),
  )
  .openapi(addGroupMembersRoute, async (c) =>
    c.json(
      await addGroupMembers(
        {
          userId: c.get("userId"),
          workspaceId: c.get("workspaceId"),
          conversationId: c.req.valid("param").conversationId,
        },
        c.req.valid("json").userIds,
      ),
      200,
    ),
  )
  .openapi(removeGroupMemberRoute, async (c) => {
    const { conversationId, userId } = c.req.valid("param");
    return c.json(
      await removeGroupMember(
        {
          userId: c.get("userId"),
          workspaceId: c.get("workspaceId"),
          conversationId,
        },
        userId,
      ),
      200,
    );
  })
  .openapi(listMessagesRoute, async (c) =>
    c.json(
      await listMessages({
        userId: c.get("userId"),
        workspaceId: c.get("workspaceId"),
        conversationId: c.req.valid("param").conversationId,
        ...c.req.valid("query"),
      }),
      200,
    ),
  )
  .openapi(sendMessageRoute, async (c) =>
    c.json(
      await sendMessage({
        userId: c.get("userId"),
        workspaceId: c.get("workspaceId"),
        conversationId: c.req.valid("param").conversationId,
        ...c.req.valid("json"),
      }),
      200,
    ),
  )
  .openapi(createFileUploadRoute, async (c) =>
    c.json(
      await createFileUpload({
        userId: c.get("userId"),
        workspaceId: c.get("workspaceId"),
        conversationId: c.req.valid("param").conversationId,
        ...c.req.valid("json"),
      }),
      200,
    ),
  )
  .openapi(finalizeFileRoute, async (c) => {
    const workspaceId = c.get("workspaceId");
    const id = await finalizeFileUpload({
      userId: c.get("userId"),
      workspaceId,
      conversationId: c.req.valid("param").conversationId,
      ...c.req.valid("json"),
    });
    const apiBaseUrl = normalizeApiServerUrl(
      process.env.MAKI_API_URL || new URL(c.req.url).origin,
    );
    return c.json(
      { id, url: `${apiBaseUrl}/chat/${workspaceId}/files/${id}` },
      200,
    );
  })
  .openapi(downloadFileRoute, async (c) =>
    downloadFile({
      userId: c.get("userId"),
      workspaceId: c.get("workspaceId"),
      fileId: c.req.valid("param").fileId,
    }),
  )
  .openapi(markReadRoute, async (c) =>
    c.json(
      await markConversationRead({
        userId: c.get("userId"),
        workspaceId: c.get("workspaceId"),
        conversationId: c.req.valid("param").conversationId,
        messageId: c.req.valid("json").messageId,
      }),
      200,
    ),
  );

export default chat;
