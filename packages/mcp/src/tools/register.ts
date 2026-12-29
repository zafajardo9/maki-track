import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { MakiClient } from "../maki/client.js";
import { buildFullTaskUpdateBody } from "../maki/task-helpers.js";
import {
  createOneTask,
  createTasks,
  findSimilarTasks,
  getProjectBrief,
  getTaskContext,
  searchMaki,
  summarizeBoard,
  tagTasks,
  toolAnnotations,
} from "../maki/task-workflows.js";
import { errorResult, textResult } from "../utils/mcp-result.js";

const prioritySchema = z.enum([
  "no-priority",
  "low",
  "medium",
  "high",
  "urgent",
]);

const nonEmptyString = z.string().trim().min(1);
const optionalNonEmptyString = nonEmptyString.optional();
const nullableOptionalNonEmptyString = nonEmptyString.nullable().optional();
const isoDateTimeSchema = z.string().datetime({ offset: true });
const optionalIsoDateTimeSchema = isoDateTimeSchema.optional();
const nullableOptionalIsoDateTimeSchema = isoDateTimeSchema
  .nullable()
  .optional();
const hexColorSchema = z
  .string()
  .regex(
    /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/,
    "Expected a hex color like #FF6600",
  );

const tagNamesSchema = z.array(nonEmptyString).min(1).max(10);
const summarySchema = z
  .boolean()
  .optional()
  .describe(
    "Return compact tasks without descriptions. Use when scanning a board.",
  );
const newTaskShape = {
  title: nonEmptyString.describe(
    'Consistent title such as "(Website) Fix login error after password reset"',
  ),
  description: z
    .string()
    .optional()
    .describe("Markdown: why, what needs to happen, and when it is done"),
  priority: prioritySchema.optional(),
  status: optionalNonEmptyString.describe("Target column slug"),
  startDate: optionalIsoDateTimeSchema,
  dueDate: optionalIsoDateTimeSchema,
  userId: optionalNonEmptyString,
  tags: tagNamesSchema
    .optional()
    .describe("Project tag names. Missing tags are created."),
  links: z
    .array(
      z.object({
        taskId: nonEmptyString,
        type: z.enum(["related", "subtask_of", "blocks", "blocked_by"]),
      }),
    )
    .max(10)
    .optional()
    .describe(
      "Existing tasks to link. Use related for a bug, retest, redo, or next phase.",
    ),
  allowDuplicate: z
    .boolean()
    .optional()
    .describe(
      "Create even when an unlinked task has the same title. Only when the user wants that.",
    ),
};

function run(fn: () => Promise<unknown>): Promise<CallToolResult> {
  return fn()
    .then((data) => textResult(data))
    .catch((e: unknown) =>
      errorResult(e instanceof Error ? e.message : String(e)),
    );
}

export function registerTools(
  mcpServer: McpServer,
  ctx: { client: MakiClient },
): void {
  const { client } = ctx;
  const registerTool: McpServer["registerTool"] = (name, config, callback) =>
    mcpServer.registerTool(
      name,
      { ...config, annotations: toolAnnotations(name) },
      callback,
    );

  registerTool(
    "whoami",
    {
      description:
        "Return the current Maki session and user for the cached device token.",
      inputSchema: z.object({}),
    },
    async () =>
      run(() => client.json("/api/auth/get-session", { method: "GET" })),
  );

  registerTool(
    "list_workspaces",
    {
      description:
        "List workspaces (Better Auth organizations) the signed-in user can access.",
      inputSchema: z.object({}),
    },
    async () =>
      run(() => client.json("/api/auth/organization/list", { method: "GET" })),
  );

  registerTool(
    "list_projects",
    {
      description:
        "Browse projects the caller can access in a workspace. Get workspaceId from list_workspaces, optionally filter by name or slug, then use the returned project ID with list_tasks or create_task.",
      inputSchema: z.object({
        workspaceId: nonEmptyString.describe("Workspace ID"),
        query: optionalNonEmptyString.describe(
          "Filter by project name or slug, case-insensitive",
        ),
        includeArchived: z
          .boolean()
          .optional()
          .describe("Include archived projects"),
      }),
    },
    async (args) => {
      const { workspaceId, includeArchived } = args;
      const qs = new URLSearchParams({ workspaceId });
      if (includeArchived === true) {
        qs.set("includeArchived", "true");
      }
      return run(async () => {
        const projects = await client.json<
          Array<{ name: string; slug: string }>
        >(`/api/project?${qs.toString()}`, { method: "GET" });
        const query = args.query?.toLowerCase();
        return query
          ? projects.filter(
              (project) =>
                project.name.toLowerCase().includes(query) ||
                project.slug.toLowerCase().includes(query),
            )
          : projects;
      });
    },
  );

  registerTool(
    "get_project",
    {
      description: "Get a single project by ID.",
      inputSchema: z.object({ id: nonEmptyString }),
    },
    async (args) =>
      run(() => client.json(`/api/project/${encodeURIComponent(args.id)}`)),
  );

  registerTool(
    "create_project",
    {
      description: "Create a project in a workspace.",
      inputSchema: z.object({
        name: nonEmptyString,
        workspaceId: nonEmptyString,
        icon: nonEmptyString,
        slug: nonEmptyString,
      }),
    },
    async (args) =>
      run(() =>
        client.json("/api/project", {
          method: "POST",
          body: JSON.stringify({
            name: args.name,
            workspaceId: args.workspaceId,
            icon: args.icon,
            slug: args.slug,
          }),
        }),
      ),
  );

  registerTool(
    "update_project",
    {
      description:
        "Update project metadata (PATCH-style: only provided fields are changed).",
      inputSchema: z.object({
        id: nonEmptyString,
        name: optionalNonEmptyString,
        icon: z.string().optional(),
        slug: optionalNonEmptyString,
        description: z.string().optional(),
        isPublic: z.boolean().optional(),
      }),
    },
    async (args) => {
      const { id, ...patch } = args;
      return run(async () => {
        const existing = (await client.json(
          `/api/project/${encodeURIComponent(id)}`,
          { method: "GET" },
        )) as Record<string, unknown>;
        const name =
          patch.name ??
          (typeof existing.name === "string" ? existing.name : "");
        if (!name) {
          throw new Error("Cannot update project: missing name.");
        }
        const icon =
          patch.icon !== undefined
            ? patch.icon
            : typeof existing.icon === "string"
              ? existing.icon
              : "Layout";
        const slug =
          patch.slug ??
          (typeof existing.slug === "string" ? existing.slug : "");
        if (!slug) {
          throw new Error("Cannot update project: missing slug.");
        }
        const description =
          patch.description !== undefined
            ? patch.description
            : typeof existing.description === "string"
              ? existing.description
              : "";
        const isPublic =
          patch.isPublic !== undefined
            ? patch.isPublic
            : typeof existing.isPublic === "boolean"
              ? existing.isPublic
              : false;

        const body = { name, icon, slug, description, isPublic };

        return client.json(`/api/project/${encodeURIComponent(id)}`, {
          method: "PUT",
          body: JSON.stringify(body),
        });
      });
    },
  );

  const listTasksSchema = z.object({
    projectId: nonEmptyString,
    status: optionalNonEmptyString,
    priority: prioritySchema.optional(),
    assigneeId: optionalNonEmptyString,
    page: z.number().int().positive().optional(),
    limit: z
      .number()
      .int()
      .min(1)
      .max(100)
      .optional()
      .describe("Tasks per page, 1 to 100"),
    sortBy: z
      .enum(["createdAt", "priority", "dueDate", "position", "title", "number"])
      .optional(),
    sortOrder: z.enum(["asc", "desc"]).optional(),
    dueBefore: optionalIsoDateTimeSchema,
    dueAfter: optionalIsoDateTimeSchema,
    summary: summarySchema,
  });

  registerTool(
    "list_tasks",
    {
      description:
        "List tasks for a project (optionally filtered/sorted), including done and archived ones. Pass summary: true unless you need every description. Omit page and limit to get all tasks.",
      inputSchema: listTasksSchema,
    },
    async (args) => {
      const { projectId, summary, ...rest } = args;
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(rest)) {
        if (v === undefined || v === null) {
          continue;
        }
        qs.set(k, String(v));
      }
      const q = qs.toString();
      const path = `/api/task/tasks/${encodeURIComponent(projectId)}${q ? `?${q}` : ""}`;
      return run(async () => {
        if (!summary) return client.json(path, { method: "GET" });
        return summarizeBoard(await client.json(path, { method: "GET" }));
      });
    },
  );

  registerTool(
    "get_project_brief",
    {
      description:
        "Read a project's details and a page of recent tasks before drafting a plan. The board includes column slugs for task placement and pagination. Use list_tasks for targeted filters or more pages.",
      inputSchema: z.object({
        projectId: nonEmptyString.describe("Project ID from list_projects"),
        limit: z
          .number()
          .int()
          .min(1)
          .max(50)
          .optional()
          .describe("Number of recent tasks to include, default 20"),
        summary: summarySchema,
      }),
    },
    async ({ projectId, limit = 20, summary = false }) =>
      run(() => getProjectBrief(client, projectId, limit, summary)),
  );

  registerTool(
    "get_task",
    {
      description:
        "Get a task by ID. Pass includeContext: true to also get its tags, labels, comments, and linked tasks.",
      inputSchema: z.object({
        taskId: nonEmptyString,
        includeContext: z.boolean().optional(),
      }),
    },
    async ({ taskId, includeContext }) =>
      run(() =>
        includeContext
          ? getTaskContext(client, taskId)
          : client.json(`/api/task/${encodeURIComponent(taskId)}`, {
              method: "GET",
            }),
      ),
  );

  registerTool(
    "find_similar_tasks",
    {
      description:
        "Check proposed task titles against every task in a project, including done and archived ones. Call this before creating tasks. It compares words, so also scan the board for the same work described differently.",
      inputSchema: z.object({
        projectId: nonEmptyString,
        titles: z.array(nonEmptyString).min(1).max(25),
      }),
    },
    async ({ projectId, titles }) =>
      run(() => findSimilarTasks(client, projectId, titles)),
  );

  registerTool(
    "create_task",
    {
      description:
        "Create one task from an actionable plan item, with its tags and links. Refuses when a task with the same title exists, unless links or allowDuplicate is set. Use a project ID from list_projects. Pass a column slug from list_project_columns to choose placement, or omit status to use the first column in board order.",
      inputSchema: z.object({ projectId: nonEmptyString, ...newTaskShape }),
    },
    async ({ projectId, ...task }) =>
      run(() => createOneTask(client, projectId, task)),
  );

  registerTool(
    "create_tasks",
    {
      description:
        "Create up to 25 tasks from a plan the user approved, in order, with their tags and links. Each result is created, duplicate (skipped), or failed. Retry only the failed ones, after checking they were not created.",
      inputSchema: z.object({
        projectId: nonEmptyString,
        tasks: z.array(z.object(newTaskShape)).min(1).max(25),
      }),
    },
    async ({ projectId, tasks }) =>
      run(() => createTasks(client, projectId, tasks)),
  );

  registerTool(
    "tag_tasks",
    {
      description:
        "Add tags by name to up to 50 existing tasks in one project. Missing tags are created. Existing tags on the tasks are kept.",
      inputSchema: z.object({
        projectId: nonEmptyString,
        taskIds: z.array(nonEmptyString).min(1).max(50),
        tags: tagNamesSchema,
      }),
    },
    async ({ projectId, taskIds, tags }) =>
      run(() => tagTasks(client, projectId, taskIds, tags)),
  );

  const updateTaskSchema = z.object({
    taskId: nonEmptyString,
    title: optionalNonEmptyString,
    description: z.string().nullable().optional(),
    status: optionalNonEmptyString,
    priority: prioritySchema.optional(),
    position: z.number().optional(),
    startDate: nullableOptionalIsoDateTimeSchema,
    dueDate: nullableOptionalIsoDateTimeSchema,
    userId: nullableOptionalNonEmptyString,
  });

  registerTool(
    "update_task",
    {
      description:
        "Update a task's fields. Only provided fields change; pass null to clear description, startDate, dueDate, or userId. Use move_task to move a task to another project.",
      inputSchema: updateTaskSchema,
    },
    async (args) => {
      const { taskId, ...patch } = args;
      return run(async () => {
        const existing = (await client.json(
          `/api/task/${encodeURIComponent(taskId)}`,
          { method: "GET" },
        )) as Record<string, unknown>;
        const body = buildFullTaskUpdateBody(existing, patch);
        return client.json(`/api/task/${encodeURIComponent(taskId)}`, {
          method: "PUT",
          body: JSON.stringify(body),
        });
      });
    },
  );

  registerTool(
    "move_task",
    {
      description:
        "Move a task to another project (and optional column status).",
      inputSchema: z.object({
        taskId: nonEmptyString,
        destinationProjectId: nonEmptyString,
        destinationStatus: optionalNonEmptyString,
      }),
    },
    async (args) =>
      run(() =>
        client.json(`/api/task/move/${encodeURIComponent(args.taskId)}`, {
          method: "PUT",
          body: JSON.stringify({
            destinationProjectId: args.destinationProjectId,
            ...(args.destinationStatus !== undefined
              ? { destinationStatus: args.destinationStatus }
              : {}),
          }),
        }),
      ),
  );

  registerTool(
    "update_task_status",
    {
      description: "Update only the status (column) of a task.",
      inputSchema: z.object({
        taskId: nonEmptyString,
        status: nonEmptyString,
      }),
    },
    async (args) =>
      run(() =>
        client.json(`/api/task/status/${encodeURIComponent(args.taskId)}`, {
          method: "PUT",
          body: JSON.stringify({ status: args.status }),
        }),
      ),
  );

  registerTool(
    "list_task_comments",
    {
      description: "List comments on a task.",
      inputSchema: z.object({ taskId: nonEmptyString }),
    },
    async (args) =>
      run(() =>
        client.json(`/api/comment/${encodeURIComponent(args.taskId)}`, {
          method: "GET",
        }),
      ),
  );

  registerTool(
    "create_task_comment",
    {
      description: "Add a comment to a task.",
      inputSchema: z.object({
        taskId: nonEmptyString,
        content: nonEmptyString,
      }),
    },
    async (args) =>
      run(() =>
        client.json(`/api/comment/${encodeURIComponent(args.taskId)}`, {
          method: "POST",
          body: JSON.stringify({ content: args.content }),
        }),
      ),
  );

  registerTool(
    "update_task_comment",
    {
      description: "Update one of your comments on a task.",
      inputSchema: z.object({
        commentId: nonEmptyString,
        content: nonEmptyString,
      }),
    },
    async (args) =>
      run(() =>
        client.json(`/api/comment/${encodeURIComponent(args.commentId)}`, {
          method: "PUT",
          body: JSON.stringify({ content: args.content }),
        }),
      ),
  );

  registerTool(
    "delete_task_comment",
    {
      description: "Delete one of your comments from a task.",
      inputSchema: z.object({ commentId: nonEmptyString }),
    },
    async (args) =>
      run(() =>
        client.json(`/api/comment/${encodeURIComponent(args.commentId)}`, {
          method: "DELETE",
        }),
      ),
  );

  registerTool(
    "list_workspace_labels",
    {
      description: "List labels defined in a workspace.",
      inputSchema: z.object({ workspaceId: nonEmptyString }),
    },
    async (args) =>
      run(() =>
        client.json(
          `/api/label/workspace/${encodeURIComponent(args.workspaceId)}`,
          { method: "GET" },
        ),
      ),
  );

  registerTool(
    "create_label",
    {
      description:
        "Create a label in a workspace (optionally attach to a task).",
      inputSchema: z.object({
        name: nonEmptyString,
        color: hexColorSchema,
        workspaceId: nonEmptyString,
        taskId: optionalNonEmptyString,
      }),
    },
    async (args) =>
      run(() =>
        client.json("/api/label", {
          method: "POST",
          body: JSON.stringify({
            name: args.name,
            color: args.color,
            workspaceId: args.workspaceId,
            ...(args.taskId !== undefined ? { taskId: args.taskId } : {}),
          }),
        }),
      ),
  );

  registerTool(
    "attach_label_to_task",
    {
      description:
        "Attach a workspace label to a task. Use an entry from list_workspace_labels whose taskId is null; a label that is already on a task is moved off it.",
      inputSchema: z.object({
        labelId: nonEmptyString,
        taskId: nonEmptyString,
      }),
    },
    async (args) =>
      run(() =>
        client.json(`/api/label/${encodeURIComponent(args.labelId)}/task`, {
          method: "PUT",
          body: JSON.stringify({ taskId: args.taskId }),
        }),
      ),
  );

  registerTool(
    "detach_label_from_task",
    {
      description: "Detach a label from its current task.",
      inputSchema: z.object({ labelId: nonEmptyString }),
    },
    async (args) =>
      run(() =>
        client.json(`/api/label/${encodeURIComponent(args.labelId)}/task`, {
          method: "DELETE",
        }),
      ),
  );

  registerTool(
    "list_project_tags",
    {
      description:
        "List tags defined in a project. Tags are project-scoped labels: they behave like workspace labels but belong to one project and never sync to GitHub or Gitea.",
      inputSchema: z.object({ projectId: nonEmptyString }),
    },
    async (args) =>
      run(() =>
        client.json(`/api/tag/project/${encodeURIComponent(args.projectId)}`, {
          method: "GET",
        }),
      ),
  );

  registerTool(
    "create_tag",
    {
      description:
        "Create a tag in a project. Tags are project-scoped labels and never sync to GitHub or Gitea.",
      inputSchema: z.object({
        name: nonEmptyString,
        color: hexColorSchema,
        projectId: nonEmptyString,
      }),
    },
    async (args) =>
      run(() =>
        client.json("/api/tag", {
          method: "POST",
          body: JSON.stringify({
            name: args.name,
            color: args.color,
            projectId: args.projectId,
          }),
        }),
      ),
  );

  registerTool(
    "attach_tag_to_task",
    {
      description:
        "Attach an existing project tag to a task. The tag and the task must belong to the same project.",
      inputSchema: z.object({
        tagId: nonEmptyString,
        taskId: nonEmptyString,
      }),
    },
    async (args) =>
      run(() =>
        client.json(`/api/tag/${encodeURIComponent(args.tagId)}/task`, {
          method: "PUT",
          body: JSON.stringify({ taskId: args.taskId }),
        }),
      ),
  );

  registerTool(
    "detach_tag_from_task",
    {
      description: "Detach a tag from its current task.",
      inputSchema: z.object({ tagId: nonEmptyString }),
    },
    async (args) =>
      run(() =>
        client.json(`/api/tag/${encodeURIComponent(args.tagId)}/task`, {
          method: "DELETE",
        }),
      ),
  );

  registerTool(
    "delete_tag",
    {
      description:
        "Delete a project tag by ID, including its copies on tasks in that project. Unlike workspace labels, palette tags are deletable because the blast radius is one project.",
      inputSchema: z.object({ tagId: nonEmptyString }),
    },
    async (args) =>
      run(() =>
        client.json(`/api/tag/${encodeURIComponent(args.tagId)}`, {
          method: "DELETE",
        }),
      ),
  );

  registerTool(
    "create_task_relation",
    {
      description:
        "Create a relation between two tasks. relationType: 'subtask' (sourceTaskId is the parent, targetTaskId the child), 'blocks' (sourceTaskId blocks targetTaskId), or 'related' (bidirectional).",
      inputSchema: z.object({
        sourceTaskId: nonEmptyString,
        targetTaskId: nonEmptyString,
        relationType: z.enum(["subtask", "blocks", "related"]),
      }),
    },
    async (args) =>
      run(() =>
        client.json("/api/task-relation", {
          method: "POST",
          body: JSON.stringify({
            sourceTaskId: args.sourceTaskId,
            targetTaskId: args.targetTaskId,
            relationType: args.relationType,
          }),
        }),
      ),
  );

  registerTool(
    "get_task_relations",
    {
      description:
        "List all relations (subtask/blocks/related) involving a task.",
      inputSchema: z.object({ taskId: nonEmptyString }),
    },
    async (args) =>
      run(() =>
        client.json(`/api/task-relation/${encodeURIComponent(args.taskId)}`, {
          method: "GET",
        }),
      ),
  );

  registerTool(
    "delete_task_relation",
    {
      description: "Delete a task relation by its relation ID.",
      inputSchema: z.object({ id: nonEmptyString }),
    },
    async (args) =>
      run(() =>
        client.json(`/api/task-relation/${encodeURIComponent(args.id)}`, {
          method: "DELETE",
        }),
      ),
  );

  registerTool(
    "delete_label",
    {
      description:
        "Delete a label by ID. Only task-associated labels can be deleted; workspace-level labels (taskId null) are rejected by the API.",
      inputSchema: z.object({ id: nonEmptyString }),
    },
    async (args) =>
      run(async () => {
        const label = (await client.json(
          `/api/label/${encodeURIComponent(args.id)}`,
          { method: "GET" },
        )) as { taskId?: string | null };
        if (!label?.taskId) {
          throw new Error(
            "Label is not associated with a task and cannot be deleted (workspace-level labels are not deletable via this endpoint).",
          );
        }
        return client.json(`/api/label/${encodeURIComponent(args.id)}`, {
          method: "DELETE",
        });
      }),
  );

  registerTool(
    "list_workspace_members",
    {
      description:
        "List the members of a workspace. Use this to resolve the user ID an assignee tool expects.",
      inputSchema: z.object({ workspaceId: nonEmptyString }),
    },
    async (args) =>
      run(() =>
        client.json(
          `/api/workspace/${encodeURIComponent(args.workspaceId)}/members`,
        ),
      ),
  );

  registerTool(
    "search",
    {
      description:
        "Search tasks, projects, workspaces, comments, and activities for exact text. Use short keywords. Searches every workspace unless workspaceId or projectId is given.",
      inputSchema: z.object({
        q: nonEmptyString.describe("Search query"),
        type: z
          .enum([
            "all",
            "tasks",
            "projects",
            "workspaces",
            "comments",
            "activities",
          ])
          .optional()
          .describe("Restrict results to one kind. Defaults to all."),
        workspaceId: optionalNonEmptyString.describe("Limit to one workspace"),
        projectId: optionalNonEmptyString.describe("Limit to one project"),
        limit: z
          .number()
          .int()
          .min(1)
          .max(50)
          .optional()
          .describe("Maximum results, 1 to 50. Defaults to 20."),
      }),
    },
    async (args) => run(() => searchMaki(client, args)),
  );

  registerTool(
    "list_project_columns",
    {
      description:
        "List a project's columns. Their slugs are the values update_task_status and create_task accept as a status.",
      inputSchema: z.object({ projectId: nonEmptyString }),
    },
    async (args) =>
      run(() =>
        client.json(`/api/column/${encodeURIComponent(args.projectId)}`),
      ),
  );

  registerTool(
    "delete_task",
    {
      description: "Delete a task by ID.",
      inputSchema: z.object({ taskId: nonEmptyString }),
    },
    async (args) =>
      run(() =>
        client.json(`/api/task/${encodeURIComponent(args.taskId)}`, {
          method: "DELETE",
        }),
      ),
  );

  registerTool(
    "update_task_assignee",
    {
      description:
        "Assign a task to a workspace member, or pass a null userId to unassign it.",
      inputSchema: z.object({
        taskId: nonEmptyString,
        userId: nonEmptyString
          .nullable()
          .describe("Member user ID, or null to unassign"),
      }),
    },
    async (args) =>
      run(() =>
        client.json(`/api/task/assignee/${encodeURIComponent(args.taskId)}`, {
          method: "PUT",
          body: JSON.stringify({ userId: args.userId }),
        }),
      ),
  );

  registerTool(
    "update_task_due_date",
    {
      description: "Set a task's due date. Omit dueDate to clear it.",
      inputSchema: z.object({
        taskId: nonEmptyString,
        dueDate: optionalIsoDateTimeSchema,
      }),
    },
    async (args) =>
      run(() =>
        client.json(`/api/task/due-date/${encodeURIComponent(args.taskId)}`, {
          method: "PUT",
          body: JSON.stringify(
            args.dueDate === undefined ? {} : { dueDate: args.dueDate },
          ),
        }),
      ),
  );

  registerTool(
    "list_task_time_entries",
    {
      description: "List the time entries logged against a task.",
      inputSchema: z.object({ taskId: nonEmptyString }),
    },
    async (args) =>
      run(() =>
        client.json(`/api/time-entry/task/${encodeURIComponent(args.taskId)}`),
      ),
  );

  registerTool(
    "get_time_entry",
    {
      description: "Get a single time entry by ID.",
      inputSchema: z.object({ id: nonEmptyString }),
    },
    async (args) =>
      run(() => client.json(`/api/time-entry/${encodeURIComponent(args.id)}`)),
  );

  registerTool(
    "create_time_entry",
    {
      description:
        "Log time against a task. Omit endTime to leave the entry running.",
      inputSchema: z.object({
        taskId: nonEmptyString,
        startTime: isoDateTimeSchema,
        endTime: optionalIsoDateTimeSchema,
        description: optionalNonEmptyString,
      }),
    },
    async (args) =>
      run(() =>
        client.json("/api/time-entry", {
          method: "POST",
          body: JSON.stringify({
            taskId: args.taskId,
            startTime: args.startTime,
            ...(args.endTime ? { endTime: args.endTime } : {}),
            ...(args.description ? { description: args.description } : {}),
          }),
        }),
      ),
  );

  registerTool(
    "update_time_entry",
    {
      description:
        "Update a time entry. startTime is required; omitting endTime keeps the stored one. startTime cannot be later than the end time.",
      inputSchema: z.object({
        id: nonEmptyString,
        startTime: isoDateTimeSchema,
        endTime: optionalIsoDateTimeSchema,
        description: optionalNonEmptyString,
      }),
    },
    async (args) =>
      run(() =>
        client.json(`/api/time-entry/${encodeURIComponent(args.id)}`, {
          method: "PUT",
          body: JSON.stringify({
            startTime: args.startTime,
            ...(args.endTime ? { endTime: args.endTime } : {}),
            ...(args.description ? { description: args.description } : {}),
          }),
        }),
      ),
  );

  registerTool(
    "list_task_activity",
    {
      description: "List a task's activity history.",
      inputSchema: z.object({ taskId: nonEmptyString }),
    },
    async (args) =>
      run(() =>
        client.json(`/api/activity/${encodeURIComponent(args.taskId)}`),
      ),
  );

  registerTool(
    "list_notifications",
    {
      description: "List the signed-in user's notifications.",
      inputSchema: z.object({}),
    },
    async () => run(() => client.json("/api/notification")),
  );
}
