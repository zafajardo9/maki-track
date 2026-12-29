/**
 * Multi-step task workflows behind the MCP tools.
 *
 * The HTTP server (apps/api/src/mcp) and the published stdio package
 * (packages/mcp/src/maki) each ship a copy, because the package cannot depend on
 * the private API. The copies must stay identical; tests/api/mcp-tools.test.ts
 * fails when they drift.
 */

type JsonClient = {
  json<T = unknown>(path: string, init?: RequestInit): Promise<T>;
};

type BoardTask = {
  id: string;
  number: number | null;
  title: string;
  description?: string | null;
  status: string;
  priority?: string | null;
  startDate?: string | null;
  dueDate?: string | null;
  assigneeName?: string | null;
  labels?: Array<{ name: string }>;
};

type Board = {
  data: {
    id: string;
    name: string;
    slug: string;
    workspaceId: string;
    columns: Array<{
      slug: string;
      name: string;
      isFinal: boolean;
      tasks: BoardTask[];
    }>;
    archivedTasks: BoardTask[];
    plannedTasks: BoardTask[];
  };
  pagination: unknown;
};

type Tag = { id: string; name: string; taskId: string | null };

export type TaskLink = {
  taskId: string;
  type: "related" | "subtask_of" | "blocks" | "blocked_by";
};

export type NewTask = {
  title: string;
  description?: string;
  priority?: string;
  status?: string;
  startDate?: string;
  dueDate?: string;
  userId?: string;
  tags?: string[];
  links?: TaskLink[];
  allowDuplicate?: boolean;
};

/** Sent to every client on connect, so agents without the Maki skill get the rules too. */
export const MCP_INSTRUCTIONS = `Maki is a project-management app. Tools act as the signed-in user.

Reading: list_workspaces, then list_projects, then get_project_brief. Pass summary: true to list_tasks and get_project_brief when scanning a board; use get_task with includeContext: true to read one task fully. Never guess IDs.

Before creating: call find_similar_tasks, and also scan the board for the same work in different words. If the work is already open, update that task instead. Create a bug fix, retest, redo, or next phase as a new task with links to the original.

Creating: title tasks "(Name) Action and outcome", where Name is the product or component, spelled as on the board. Describe why, what needs to happen, and how to tell it is done. Do not invent facts. Pass tags by name, reusing list_project_tags. For several tasks, show the plan, wait for approval, then use create_tasks. Use tag_tasks to tag many existing tasks.

Ask the user before deleting anything or making bulk changes. update_task replaces the whole description, so keep existing content.`;

export function toolAnnotations(name: string): {
  readOnlyHint: boolean;
  destructiveHint: boolean;
} {
  const readOnly = /^(list_|get_|find_|search$|whoami$)/.test(name);
  const additive = /^(create_|tag_tasks$|attach_tag_to_task$)/.test(name);
  return { readOnlyHint: readOnly, destructiveHint: !readOnly && !additive };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function boardTasks({ data }: Board): BoardTask[] {
  return [
    ...data.columns.flatMap((column) => column.tasks),
    ...data.plannedTasks,
    ...data.archivedTasks,
  ];
}

function loadBoard(client: JsonClient, projectId: string): Promise<Board> {
  // Without page or limit the API returns every task, done and archived included.
  return client.json<Board>(`/api/task/tasks/${encodeURIComponent(projectId)}`);
}

/** Board without descriptions, positions, or avatars, for scanning many tasks. */
export function summarizeBoard({ data, pagination }: Board) {
  return {
    project: {
      id: data.id,
      name: data.name,
      slug: data.slug,
      workspaceId: data.workspaceId,
    },
    columns: data.columns.map(({ slug, name, isFinal }) => ({
      slug,
      name,
      isFinal,
    })),
    tasks: boardTasks({ data, pagination }).map((task) => ({
      id: task.id,
      number: task.number,
      title: task.title,
      status: task.status,
      priority: task.priority,
      ...(task.startDate ? { startDate: task.startDate } : {}),
      ...(task.dueDate ? { dueDate: task.dueDate } : {}),
      ...(task.assigneeName ? { assignee: task.assigneeName } : {}),
      tags: (task.labels ?? []).map((label) => label.name),
      hasDescription: Boolean(task.description?.trim()),
    })),
    pagination,
  };
}

const STOP_WORDS = new Set(
  "a an and are as at be by for from have having in is it of or our that the their this to we with".split(
    " ",
  ),
);

function stem(word: string): string {
  if (word.length < 5) return word;
  const base = word.replace(/(?:ing|ed|es|s|e)$/, "");
  if (base.length < 3) return word;
  return base.replace(/([bdgmnprt])\1$/, "$1");
}

function parseTitle(title: string) {
  const normalized = title.normalize("NFKC").toLowerCase().trim();
  const match = normalized.match(/^\(([^)]*)\)\s*(.+)$/);
  const text = match?.[2] ?? normalized;
  // Keep + and # so "C++" and "C#" stay different.
  const words = text.match(/[\p{L}\p{M}\p{N}+#]+/gu) ?? [];
  return {
    name: match?.[1]?.trim(),
    // Order is kept: "PDF to DOCX" is not "DOCX to PDF".
    key: words.join(" ") || text,
    tokens: new Set(words.filter((word) => !STOP_WORDS.has(word)).map(stem)),
  };
}

/** Same title apart from case, punctuation, and a missing "(Name)" prefix. */
function isSameTitle(a: string, b: string): boolean {
  const left = parseTitle(a);
  const right = parseTitle(b);
  if (left.key !== right.key) return false;
  return !left.name || !right.name || left.name === right.name;
}

function similarity(a: string, b: string): number {
  const left = parseTitle(a).tokens;
  const right = parseTitle(b).tokens;
  const shared = [...left].filter((token) => right.has(token)).length;
  if (shared === 0) return 0;
  const overlap = shared / Math.min(left.size, right.size);
  const jaccard = shared / (left.size + right.size - shared);
  return 0.6 * overlap + 0.4 * jaccard;
}

function rankSimilar(tasks: BoardTask[], title: string, limit = 10) {
  return tasks
    .map((task) => {
      const sameTitle = isSameTitle(task.title, title);
      return {
        id: task.id,
        number: task.number,
        title: task.title,
        status: task.status,
        sameTitle,
        score: sameTitle
          ? 1
          : Math.round(similarity(task.title, title) * 100) / 100,
      };
    })
    .filter((match) => match.score >= 0.4)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export async function findSimilarTasks(
  client: JsonClient,
  projectId: string,
  titles: string[],
) {
  const tasks = boardTasks(await loadBoard(client, projectId));
  return {
    checkedTasks: tasks.length,
    results: titles.map((title) => ({
      title,
      matches: rankSimilar(tasks, title),
    })),
    note: "Matches share words in the title. The same work described in different words is not detected.",
  };
}

const TAG_COLORS: Record<string, string> = {
  feature: "#3B82F6",
  improvement: "#10B981",
  bug: "#EF4444",
  testing: "#F59E0B",
  research: "#8B5CF6",
  docs: "#6366F1",
};

/** Resolves tag names to palette IDs, creating each missing tag once. */
function createTagResolver(client: JsonClient, projectId: string) {
  let palette: Promise<Map<string, string>> | undefined;
  const createdTags: string[] = [];

  async function loadPalette() {
    const tags = await client.json<Tag[]>(
      `/api/tag/project/${encodeURIComponent(projectId)}`,
    );
    return new Map(
      tags
        .filter((tag) => tag.taskId === null)
        .map((tag) => [tag.name.trim().toLowerCase(), tag.id]),
    );
  }

  async function resolve(name: string): Promise<string> {
    palette ??= loadPalette();
    const ids = await palette;
    const key = name.trim().toLowerCase();
    const existing = ids.get(key);
    if (existing) return existing;
    const tag = await client.json<Tag>("/api/tag", {
      method: "POST",
      body: JSON.stringify({
        name: name.trim(),
        color: TAG_COLORS[key] ?? "#6B7280",
        projectId,
      }),
    });
    ids.set(key, tag.id);
    createdTags.push(name.trim());
    return tag.id;
  }

  /** Attaches every tag it can and returns a message for each one it could not. */
  async function attach(taskId: string, names: string[]): Promise<string[]> {
    const warnings: string[] = [];
    const seen = new Set<string>();
    for (const name of names) {
      const key = name.trim().toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      try {
        const tagId = await resolve(name);
        await client.json(`/api/tag/${encodeURIComponent(tagId)}/task`, {
          method: "PUT",
          body: JSON.stringify({ taskId }),
        });
      } catch (error) {
        warnings.push(`Tag "${name}" was not attached: ${errorMessage(error)}`);
      }
    }
    return warnings;
  }

  return { attach, createdTags };
}

function relationBody(taskId: string, link: TaskLink) {
  switch (link.type) {
    case "subtask_of":
      return {
        sourceTaskId: link.taskId,
        targetTaskId: taskId,
        relationType: "subtask",
      };
    case "blocked_by":
      return {
        sourceTaskId: link.taskId,
        targetTaskId: taskId,
        relationType: "blocks",
      };
    default:
      return {
        sourceTaskId: taskId,
        targetTaskId: link.taskId,
        relationType: link.type,
      };
  }
}

async function linkTask(
  client: JsonClient,
  taskId: string,
  links: TaskLink[],
): Promise<string[]> {
  const warnings: string[] = [];
  for (const link of links) {
    try {
      await client.json("/api/task-relation", {
        method: "POST",
        body: JSON.stringify(relationBody(taskId, link)),
      });
    } catch (error) {
      warnings.push(
        `Link to task ${link.taskId} was not created: ${errorMessage(error)}`,
      );
    }
  }
  return warnings;
}

type Similar = ReturnType<typeof rankSimilar>;

export type CreateTaskResult =
  | {
      outcome: "created";
      task: BoardTask;
      similarTasks?: Similar;
      warnings?: string[];
    }
  | { outcome: "duplicate"; title: string; duplicates: Similar }
  | { outcome: "failed"; title: string; error: string };

/**
 * Creates tasks in order. A task whose title already exists is skipped unless it
 * links to another task or sets allowDuplicate. Tag and link failures become
 * warnings because the task itself already exists by then.
 */
export async function createTasks(
  client: JsonClient,
  projectId: string,
  newTasks: NewTask[],
): Promise<{ results: CreateTaskResult[]; createdTags: string[] }> {
  const board = await loadBoard(client, projectId);
  const known = boardTasks(board);
  const firstColumn = board.data.columns[0]?.slug;
  const tagResolver = createTagResolver(client, projectId);
  const results: CreateTaskResult[] = [];

  for (const newTask of newTasks) {
    const { tags = [], links = [], allowDuplicate, ...fields } = newTask;
    const similar = rankSimilar(known, fields.title, 5);
    const duplicates = similar.filter((match) => match.sameTitle);
    if (duplicates.length > 0 && links.length === 0 && !allowDuplicate) {
      results.push({ outcome: "duplicate", title: fields.title, duplicates });
      continue;
    }

    let task: BoardTask;
    try {
      const status = fields.status ?? firstColumn;
      if (!status) {
        throw new Error(
          "This project has no columns. Add a column before creating a task.",
        );
      }
      task = await client.json<BoardTask>(
        `/api/task/${encodeURIComponent(projectId)}`,
        {
          method: "POST",
          body: JSON.stringify({
            ...fields,
            description: fields.description ?? "",
            priority: fields.priority ?? "no-priority",
            status,
          }),
        },
      );
    } catch (error) {
      results.push({
        outcome: "failed",
        title: fields.title,
        error: errorMessage(error),
      });
      continue;
    }

    known.push(task);
    const warnings = (
      await Promise.all([
        tagResolver.attach(task.id, tags),
        linkTask(client, task.id, links),
      ])
    ).flat();
    results.push({
      outcome: "created",
      task,
      ...(similar.length > 0 ? { similarTasks: similar } : {}),
      ...(warnings.length > 0 ? { warnings } : {}),
    });
  }

  return { results, createdTags: tagResolver.createdTags };
}

/** Single-task form: returns the task itself, and throws when none was created. */
export async function createOneTask(
  client: JsonClient,
  projectId: string,
  newTask: NewTask,
) {
  const { results } = await createTasks(client, projectId, [newTask]);
  const result = results[0];
  if (result?.outcome === "created") {
    const { task, similarTasks, warnings } = result;
    return {
      ...task,
      ...(similarTasks ? { similarTasks } : {}),
      ...(warnings ? { warnings } : {}),
    };
  }
  if (result?.outcome === "duplicate") {
    const matches = result.duplicates
      .map((match) => `#${match.number} "${match.title}" (${match.status})`)
      .join(", ");
    throw new Error(
      `Not created: this task already exists as ${matches}. Update that task, pass links if this is a follow-up, or pass allowDuplicate: true if the user wants a separate task.`,
    );
  }
  throw new Error(result?.error ?? "Task was not created.");
}

export async function tagTasks(
  client: JsonClient,
  projectId: string,
  taskIds: string[],
  tags: string[],
) {
  const tagResolver = createTagResolver(client, projectId);
  const tagged: string[] = [];
  const failed: Array<{ taskId: string; warnings: string[] }> = [];
  for (const taskId of new Set(taskIds)) {
    const warnings = await tagResolver.attach(taskId, tags);
    if (warnings.length > 0) failed.push({ taskId, warnings });
    else tagged.push(taskId);
  }
  return { tagged, failed, createdTags: tagResolver.createdTags };
}

export async function getTaskContext(client: JsonClient, taskId: string) {
  const id = encodeURIComponent(taskId);
  const [task, labels, comments, relations] = await Promise.all([
    client.json(`/api/task/${id}`),
    client.json(`/api/label/task/${id}`),
    client.json(`/api/comment/${id}`),
    client.json(`/api/task-relation/${id}`),
  ]);
  return { task, labels, comments, relations };
}

export async function getProjectBrief(
  client: JsonClient,
  projectId: string,
  limit: number,
  summary: boolean,
) {
  const id = encodeURIComponent(projectId);
  const [{ tasks: _tasks, ...project }, board] = await Promise.all([
    // This endpoint embeds every task in full, which the board already covers.
    client.json<Record<string, unknown>>(`/api/project/${id}`),
    client.json<Board>(
      `/api/task/tasks/${id}?page=1&limit=${limit}&sortBy=createdAt&sortOrder=desc`,
    ),
  ]);
  return { project, board: summary ? summarizeBoard(board) : board };
}

type SearchArgs = {
  q: string;
  type?: string;
  workspaceId?: string;
  projectId?: string;
  limit?: number;
};

type SearchResponse = {
  results: Array<{ relevanceScore: number }>;
  totalCount: number;
  searchQuery: string;
};

/** The search API needs a workspace, so find it when the caller gave none. */
export async function searchMaki(client: JsonClient, args: SearchArgs) {
  const { workspaceId, ...filters } = args;

  const searchWorkspace = (id: string) => {
    const query = new URLSearchParams({ workspaceId: id });
    for (const [key, value] of Object.entries(filters)) {
      if (value !== undefined) query.set(key, String(value));
    }
    return client.json<SearchResponse>(`/api/search?${query.toString()}`);
  };

  if (workspaceId) return searchWorkspace(workspaceId);

  if (args.projectId) {
    const board = await client.json<Board>(
      `/api/task/tasks/${encodeURIComponent(args.projectId)}?page=1&limit=1`,
    );
    return searchWorkspace(board.data.workspaceId);
  }

  const workspaces = await client.json<Array<{ id: string }>>(
    "/api/auth/organization/list",
  );
  const responses = await Promise.all(
    workspaces.map((workspace) => searchWorkspace(workspace.id)),
  );
  const results = responses
    .flatMap((response) => response.results)
    .sort((a, b) => b.relevanceScore - a.relevanceScore)
    .slice(0, args.limit ?? 20);
  return { results, totalCount: results.length, searchQuery: args.q };
}
