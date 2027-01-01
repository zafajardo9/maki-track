import {
  apiRouter,
  type BaseVariables,
  createRoute,
  errorResponse,
  jsonResponse,
} from "../openapi";
import { requireWorkspacePermission } from "../utils/require-workspace-permission";
import { workspaceAccess } from "../utils/workspace-access-middleware";
import { requireChatMember } from "./access";
import {
  getConversation,
  getConversations,
} from "./controllers/get-conversations";
import listMessages from "./controllers/list-messages";
import markConversationRead from "./controllers/mark-conversation-read";
import openDirectConversation from "./controllers/open-direct-conversation";
import sendMessage from "./controllers/send-message";
import {
  chatConversationListSchema,
  chatConversationSchema,
  chatMessagePageSchema,
  chatMessageSchema,
  chatReadSchema,
} from "./response";
import {
  chatConversationParam,
  chatWorkspaceParam,
  listChatMessagesQuery,
  markChatReadBody,
  openDirectConversationBody,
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
    "Get the workspace's shared room and the caller's own direct conversations. Other people's direct conversations are never included, whatever the caller's role.",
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
  description: "Get the shared room or one of the caller's direct chats.",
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
    "Send a plain-text message as the caller. Safe to retry with the same requestId.",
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
