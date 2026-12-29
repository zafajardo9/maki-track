import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type McpToolRegistrar,
  registerMcpTools,
} from "../../apps/api/src/mcp/tools";

type ToolCallback = (args: unknown) => Promise<{
  content: Array<{ text: string }>;
  isError?: boolean;
}>;

function collectTools() {
  const tools = new Map<string, ToolCallback>();
  const registrar: McpToolRegistrar = {
    registerTool: (name, _config, callback) => tools.set(name, callback),
  };
  registerMcpTools(registrar, "http://api.test", "test-token");
  return tools;
}

const tools = collectTools();

function call(name: string, args: unknown = {}) {
  const tool = tools.get(name);
  if (!tool) throw new Error(`Tool ${name} is not registered`);
  return tool(args);
}

let apiFetch: ReturnType<typeof vi.fn>;

beforeEach(() => {
  apiFetch = vi.fn(async () => Response.json({ ok: true }));
  vi.stubGlobal("fetch", apiFetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function lastRequest() {
  const [input, init] = apiFetch.mock.calls.at(-1) as [
    RequestInfo | URL,
    RequestInit | undefined,
  ];
  return {
    url: String(input),
    method: init?.method ?? "GET",
    body: init?.body ? JSON.parse(String(init.body)) : undefined,
    auth: new Headers(init?.headers).get("authorization"),
  };
}

describe("MCP tool catalog", () => {
  it("returns a project and a bounded recent board using authenticated reads", async () => {
    const project = { id: "p 1", name: "Website" };
    const board = { columns: [], pagination: { totalPages: 2 } };
    apiFetch
      .mockResolvedValueOnce(Response.json(project))
      .mockResolvedValueOnce(Response.json(board));

    const result = await call("get_project_brief", { projectId: "p 1" });

    expect(JSON.parse(result.content[0].text)).toEqual({ project, board });
    expect(apiFetch.mock.calls.map(([url]) => url)).toEqual([
      "http://api.test/api/project/p%201",
      "http://api.test/api/task/tasks/p%201?page=1&limit=20&sortBy=createdAt&sortOrder=desc",
    ]);
    expect(lastRequest()).toMatchObject({
      method: "GET",
      auth: "Bearer test-token",
    });
  });

  it("does not return a partial project brief when the board is inaccessible", async () => {
    apiFetch
      .mockResolvedValueOnce(Response.json({ name: "Website" }))
      .mockResolvedValueOnce(
        Response.json({ message: "No access" }, { status: 403 }),
      );

    const result = await call("get_project_brief", { projectId: "p1" });

    expect(result.isError).toBe(true);
    expect(JSON.parse(result.content[0].text)).toEqual({
      error: expect.stringContaining("No access"),
    });
  });

  it("filters accessible projects by name or slug", async () => {
    const matches = [{ id: "p1", name: "Website", slug: "launch" }];
    apiFetch.mockResolvedValueOnce(
      Response.json([...matches, { id: "p2", name: "Support", slug: "help" }]),
    );

    const result = await call("list_projects", {
      workspaceId: "ws 1",
      query: "LAUNCH",
    });

    expect(lastRequest().url).toBe(
      "http://api.test/api/project?workspaceId=ws+1",
    );
    expect(JSON.parse(result.content[0].text)).toEqual(matches);
  });

  it("resolves workspace members", async () => {
    await call("list_workspace_members", { workspaceId: "ws 1" });

    const request = lastRequest();
    expect(request.url).toBe("http://api.test/api/workspace/ws%201/members");
    expect(request.auth).toBe("Bearer test-token");
  });

  it("rejects a search limit above the API maximum", async () => {
    const result = await call("search", { q: "x", limit: 500 });

    expect(result.isError).toBe(true);
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("lists the columns whose slugs are valid task statuses", async () => {
    await call("list_project_columns", { projectId: "p1" });

    expect(lastRequest().url).toBe("http://api.test/api/column/p1");
  });

  it("deletes a task", async () => {
    await call("delete_task", { taskId: "t1" });

    expect(lastRequest()).toMatchObject({
      url: "http://api.test/api/task/t1",
      method: "DELETE",
    });
  });

  it("assigns and unassigns a task", async () => {
    await call("update_task_assignee", { taskId: "t1", userId: "u1" });
    expect(lastRequest()).toMatchObject({
      url: "http://api.test/api/task/assignee/t1",
      method: "PUT",
      body: { userId: "u1" },
    });

    await call("update_task_assignee", { taskId: "t1", userId: null });
    expect(lastRequest().body).toEqual({ userId: null });
  });

  it("rejects an empty assignee id rather than sending it", async () => {
    const result = await call("update_task_assignee", {
      taskId: "t1",
      userId: "",
    });

    expect(result.isError).toBe(true);
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("sets and clears a due date", async () => {
    await call("update_task_due_date", {
      taskId: "t1",
      dueDate: "2026-09-01T10:00:00Z",
    });
    expect(lastRequest()).toMatchObject({
      url: "http://api.test/api/task/due-date/t1",
      method: "PUT",
      body: { dueDate: "2026-09-01T10:00:00Z" },
    });

    await call("update_task_due_date", { taskId: "t1" });
    expect(lastRequest().body).toEqual({});
  });

  it("rejects a due date that is not an ISO date-time", async () => {
    const result = await call("update_task_due_date", {
      taskId: "t1",
      dueDate: "next tuesday",
    });

    expect(result.isError).toBe(true);
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("reads time entries for a task and by id", async () => {
    await call("list_task_time_entries", { taskId: "t1" });
    expect(lastRequest().url).toBe("http://api.test/api/time-entry/task/t1");

    await call("get_time_entry", { id: "te1" });
    expect(lastRequest().url).toBe("http://api.test/api/time-entry/te1");
  });

  it("creates a running time entry when endTime is omitted", async () => {
    await call("create_time_entry", {
      taskId: "t1",
      startTime: "2026-08-10T09:00:00Z",
    });

    expect(lastRequest()).toMatchObject({
      url: "http://api.test/api/time-entry",
      method: "POST",
      body: { taskId: "t1", startTime: "2026-08-10T09:00:00Z" },
    });
    expect(lastRequest().body).not.toHaveProperty("endTime");
  });

  it("updates a time entry", async () => {
    await call("update_time_entry", {
      id: "te1",
      startTime: "2026-08-10T09:00:00Z",
      endTime: "2026-08-10T10:30:00Z",
      description: "pairing",
    });

    expect(lastRequest()).toMatchObject({
      url: "http://api.test/api/time-entry/te1",
      method: "PUT",
      body: {
        startTime: "2026-08-10T09:00:00Z",
        endTime: "2026-08-10T10:30:00Z",
        description: "pairing",
      },
    });
  });

  it("reads task activity and notifications", async () => {
    await call("list_task_activity", { taskId: "t1" });
    expect(lastRequest().url).toBe("http://api.test/api/activity/t1");

    await call("list_notifications");
    expect(lastRequest().url).toBe("http://api.test/api/notification");
  });

  it("surfaces an API failure as a tool error", async () => {
    apiFetch.mockResolvedValueOnce(
      Response.json({ message: "Task not found" }, { status: 404 }),
    );

    const result = await call("delete_task", { taskId: "missing" });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("Task not found");
  });
});

describe("project tag tools", () => {
  it("lists the tags of a project", async () => {
    await call("list_project_tags", { projectId: "p 1" });

    const request = lastRequest();
    expect(request.url).toBe("http://api.test/api/tag/project/p%201");
    expect(request.method).toBe("GET");
    expect(request.auth).toBe("Bearer test-token");
  });

  it("creates a tag with name, color, and projectId", async () => {
    await call("create_tag", {
      name: "bug",
      color: "#FF6600",
      projectId: "p1",
    });

    expect(lastRequest()).toMatchObject({
      url: "http://api.test/api/tag",
      method: "POST",
      body: { name: "bug", color: "#FF6600", projectId: "p1" },
    });
  });

  it("rejects a tag color that is not a hex color", async () => {
    const result = await call("create_tag", {
      name: "bug",
      color: "red",
      projectId: "p1",
    });

    expect(result.isError).toBe(true);
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("attaches a tag to a task", async () => {
    await call("attach_tag_to_task", { tagId: "tag 1", taskId: "t1" });

    expect(lastRequest()).toMatchObject({
      url: "http://api.test/api/tag/tag%201/task",
      method: "PUT",
      body: { taskId: "t1" },
    });
  });

  it("detaches a tag from its task without a body", async () => {
    await call("detach_tag_from_task", { tagId: "tag1" });

    const request = lastRequest();
    expect(request.url).toBe("http://api.test/api/tag/tag1/task");
    expect(request.method).toBe("DELETE");
    expect(request.body).toBeUndefined();
  });

  it("deletes a palette tag without a task-association guard", async () => {
    await call("delete_tag", { tagId: "tag1" });

    expect(lastRequest()).toMatchObject({
      url: "http://api.test/api/tag/tag1",
      method: "DELETE",
    });
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });
});

type FakeTask = {
  id: string;
  number: number;
  title: string;
  status: string;
  description?: string;
  labels?: Array<{ name: string }>;
};

/** Answers by URL, so tests do not depend on the order of parallel requests. */
function stubApi({
  tasks = [],
  tags = [],
  columns = ["to-do", "done"],
  fail = () => false,
}: {
  tasks?: FakeTask[];
  tags?: Array<{ id: string; name: string; taskId: string | null }>;
  columns?: string[];
  fail?: (method: string, path: string, body: unknown) => boolean;
} = {}) {
  let nextId = 100;
  apiFetch.mockImplementation(async (input: string, init?: RequestInit) => {
    const { pathname } = new URL(input);
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    if (fail(method, pathname, body)) {
      return Response.json({ message: "Forbidden" }, { status: 403 });
    }
    if (pathname === "/api/task/tasks/p1") {
      return Response.json({
        data: {
          id: "p1",
          name: "Maki",
          slug: "MAK",
          workspaceId: "ws1",
          columns: columns.map((slug) => ({
            slug,
            name: slug,
            isFinal: slug === "done",
            tasks: tasks.filter((task) => task.status === slug),
          })),
          archivedTasks: tasks.filter((task) => task.status === "archived"),
          plannedTasks: tasks.filter((task) => task.status === "planned"),
        },
        pagination: { total: tasks.length },
      });
    }
    if (pathname === "/api/tag/project/p1") return Response.json(tags);
    if (method === "POST" && pathname === "/api/task/p1") {
      nextId += 1;
      return Response.json({ id: `t${nextId}`, number: nextId, ...body });
    }
    if (method === "POST" && pathname === "/api/tag") {
      return Response.json({ id: `new-${body.name}`, taskId: null, ...body });
    }
    return Response.json({ ok: true });
  });
}

function writes() {
  return apiFetch.mock.calls
    .filter(([, init]) => init?.method && init.method !== "GET")
    .map(([url, init]) => ({
      method: init.method,
      path: new URL(url).pathname,
      body: init.body ? JSON.parse(init.body) : undefined,
    }));
}

async function callJson(name: string, args: unknown) {
  const result = await call(name, args);
  return { isError: result.isError, data: JSON.parse(result.content[0].text) };
}

const chatTask = {
  id: "t17",
  number: 17,
  title: "(Maki) Chatting system",
  status: "to-do",
};

describe("task creation", () => {
  it("creates a minimal task in the first board column", async () => {
    stubApi({ columns: ["intake", "done"] });

    const { isError } = await callJson("create_task", {
      projectId: "p1",
      title: "Draft the rollout plan",
    });

    expect(isError).toBe(false);
    expect(writes()).toEqual([
      {
        method: "POST",
        path: "/api/task/p1",
        body: {
          title: "Draft the rollout plan",
          description: "",
          priority: "no-priority",
          status: "intake",
        },
      },
    ]);
  });

  it("does not attempt creation when a project has no columns", async () => {
    stubApi({ columns: [] });

    const { isError, data } = await callJson("create_task", {
      projectId: "p1",
      title: "Plan",
    });

    expect(isError).toBe(true);
    expect(data.error).toContain("no columns");
    expect(writes()).toEqual([]);
  });

  it.each(["to-do", "done", "archived", "planned"])(
    "refuses an unlinked duplicate of a %s task",
    async (status) => {
      stubApi({ tasks: [{ ...chatTask, status }] });

      const { isError, data } = await callJson("create_task", {
        projectId: "p1",
        title: "chatting  System!",
      });

      expect(isError).toBe(true);
      expect(data.error).toContain("#17");
      expect(writes()).toEqual([]);
    },
  );

  it.each([
    ["(Maki) Chatting system", "(Forge) Chatting system"],
    ["Convert PDF to DOCX", "Convert DOCX to PDF"],
    ["Build phase 1", "Build phase 2"],
    ["Add C# support", "Add C++ support"],
  ])("does not treat %s and %s as the same task", async (existing, title) => {
    stubApi({ tasks: [{ ...chatTask, title: existing }] });

    const { isError, data } = await callJson("create_task", {
      projectId: "p1",
      title,
    });

    expect(isError).toBe(false);
    expect(data.similarTasks[0]).toMatchObject({
      number: 17,
      sameTitle: false,
    });
  });

  it("allows a same-title task when asked explicitly", async () => {
    stubApi({ tasks: [chatTask] });

    const { isError } = await callJson("create_task", {
      projectId: "p1",
      title: chatTask.title,
      allowDuplicate: true,
    });

    expect(isError).toBe(false);
    expect(writes()[0]?.body).not.toHaveProperty("allowDuplicate");
  });

  it("links a follow-up in the right direction for each link type", async () => {
    stubApi({ tasks: [chatTask] });

    const { isError } = await callJson("create_task", {
      projectId: "p1",
      title: chatTask.title,
      links: [
        { taskId: "a", type: "related" },
        { taskId: "b", type: "subtask_of" },
        { taskId: "c", type: "blocks" },
        { taskId: "d", type: "blocked_by" },
      ],
    });

    expect(isError).toBe(false);
    const relations = writes()
      .filter(({ path }) => path === "/api/task-relation")
      .map(({ body }) => body);
    expect(relations).toEqual([
      { sourceTaskId: "t101", targetTaskId: "a", relationType: "related" },
      { sourceTaskId: "b", targetTaskId: "t101", relationType: "subtask" },
      { sourceTaskId: "t101", targetTaskId: "c", relationType: "blocks" },
      { sourceTaskId: "d", targetTaskId: "t101", relationType: "blocks" },
    ]);
  });

  it("reuses palette tags by name and creates each missing tag once", async () => {
    stubApi({
      tags: [
        { id: "copy", name: "bug", taskId: "other" },
        { id: "palette-bug", name: "Bug", taskId: null },
      ],
    });

    const { data } = await callJson("create_tasks", {
      projectId: "p1",
      tasks: [
        { title: "First", tags: ["bug", "Testing"] },
        { title: "Second", tags: ["BUG", "testing"] },
      ],
    });

    expect(data.createdTags).toEqual(["Testing"]);
    expect(writes().filter(({ path }) => path === "/api/tag")).toEqual([
      {
        method: "POST",
        path: "/api/tag",
        body: { name: "Testing", color: "#F59E0B", projectId: "p1" },
      },
    ]);
    expect(
      writes()
        .filter(({ path }) => path.endsWith("/task"))
        .map(({ path, body }) => [path, body.taskId]),
    ).toEqual([
      ["/api/tag/palette-bug/task", "t101"],
      ["/api/tag/new-Testing/task", "t101"],
      ["/api/tag/palette-bug/task", "t102"],
      ["/api/tag/new-Testing/task", "t102"],
    ]);
  });

  it("reports tag and link failures without hiding the created task", async () => {
    stubApi({
      fail: (_method, path) =>
        path.startsWith("/api/tag") || path === "/api/task-relation",
    });

    const { isError, data } = await callJson("create_task", {
      projectId: "p1",
      title: "Plan",
      tags: ["Bug"],
      links: [{ taskId: "a", type: "related" }],
    });

    expect(isError).toBe(false);
    expect(data.id).toBe("t101");
    expect(data.warnings).toHaveLength(2);
  });

  it("reports each task of a batch and continues after a failure", async () => {
    stubApi({
      tasks: [chatTask],
      fail: (_method, path, body) =>
        path === "/api/task/p1" &&
        (body as { title: string }).title === "Broken",
    });

    const { data } = await callJson("create_tasks", {
      projectId: "p1",
      tasks: [
        { title: "New work" },
        { title: "Broken" },
        { title: "(Maki) Chatting system" },
        { title: "new work" },
        { title: "Last" },
      ],
    });

    expect(
      data.results.map(({ outcome }: { outcome: string }) => outcome),
    ).toEqual(["created", "failed", "duplicate", "duplicate", "created"]);
  });

  it("does not create anything when the board cannot be checked", async () => {
    stubApi({ fail: (_method, path) => path === "/api/task/tasks/p1" });

    const { isError } = await callJson("create_task", {
      projectId: "p1",
      title: "Plan",
    });

    expect(isError).toBe(true);
    expect(writes()).toEqual([]);
  });
});

describe("board reading", () => {
  it("finds similar wording across the whole board", async () => {
    stubApi({
      tasks: [
        chatTask,
        {
          id: "t18",
          number: 18,
          title:
            "Having a workspace chatting or messenger in the system to chat with co workers.",
          status: "archived",
        },
        {
          id: "t9",
          number: 9,
          title: "(Maki) Export in features",
          status: "done",
        },
      ],
    });

    const { data } = await callJson("find_similar_tasks", {
      projectId: "p1",
      titles: ["(Maki) Add chat system", "Rotate API keys"],
    });

    expect(data.checkedTasks).toBe(3);
    expect(
      data.results[0].matches.map(({ number }: { number: number }) => number),
    ).toEqual([17, 18]);
    expect(data.results[1].matches).toEqual([]);
  });

  it("leaves descriptions out of a summary and does not forward the flag", async () => {
    stubApi({
      tasks: [
        {
          ...chatTask,
          description: "A very long description",
          labels: [{ name: "Feature" }],
        },
      ],
    });

    const { data } = await callJson("list_tasks", {
      projectId: "p1",
      limit: 5,
      summary: true,
    });

    expect(lastRequest().url).toBe("http://api.test/api/task/tasks/p1?limit=5");
    expect(data.tasks).toEqual([
      {
        id: "t17",
        number: 17,
        title: "(Maki) Chatting system",
        status: "to-do",
        tags: ["Feature"],
        hasDescription: true,
      },
    ]);
  });

  it("does not repeat every task inside the brief's project", async () => {
    apiFetch
      .mockResolvedValueOnce(Response.json({ id: "p1", tasks: [{ id: "t1" }] }))
      .mockResolvedValueOnce(Response.json({ data: {} }));

    const { data } = await callJson("get_project_brief", { projectId: "p1" });

    expect(data.project).toEqual({ id: "p1" });
  });

  it("reads a task with its labels, comments, and relations", async () => {
    apiFetch.mockImplementation(async (url: string) =>
      Response.json(new URL(url).pathname),
    );

    const { data } = await callJson("get_task", {
      taskId: "t1",
      includeContext: true,
    });

    expect(data).toEqual({
      task: "/api/task/t1",
      labels: "/api/label/task/t1",
      comments: "/api/comment/t1",
      relations: "/api/task-relation/t1",
    });
  });
});

describe("tag_tasks", () => {
  it("tags each task once and reports the ones that failed", async () => {
    stubApi({
      tags: [{ id: "bug", name: "Bug", taskId: null }],
      fail: (method, _path, body) =>
        method === "PUT" && (body as { taskId: string }).taskId === "bad",
    });

    const { data } = await callJson("tag_tasks", {
      projectId: "p1",
      taskIds: ["a", "bad", "a"],
      tags: ["bug", "Bug"],
    });

    expect(data.tagged).toEqual(["a"]);
    expect(data.failed).toMatchObject([{ taskId: "bad" }]);
    expect(writes()).toHaveLength(2);
  });
});

describe("search", () => {
  const params = () =>
    Object.fromEntries(new URL(lastRequest().url).searchParams);

  it("passes only the filters that were supplied", async () => {
    await call("search", { q: "login bug", workspaceId: "ws1" });
    expect(params()).toEqual({ q: "login bug", workspaceId: "ws1" });
  });

  it("finds the workspace of a project", async () => {
    stubApi();
    await call("search", {
      q: "login",
      type: "tasks",
      projectId: "p1",
      limit: 5,
    });
    expect(params()).toEqual({
      q: "login",
      type: "tasks",
      projectId: "p1",
      limit: "5",
      workspaceId: "ws1",
    });
  });

  it("searches every workspace when none is given", async () => {
    apiFetch.mockImplementation(async (url: string) => {
      const { pathname, searchParams } = new URL(url);
      if (pathname === "/api/auth/organization/list") {
        return Response.json([{ id: "low" }, { id: "high" }]);
      }
      const id = searchParams.get("workspaceId");
      return Response.json({
        results: [{ id, relevanceScore: id === "high" ? 3 : 1 }],
      });
    });

    const { data } = await callJson("search", { q: "login" });

    expect(data.results.map(({ id }: { id: string }) => id)).toEqual([
      "high",
      "low",
    ]);
  });
});

describe("shared behavior", () => {
  it("marks reads as read-only and overwrites as destructive", () => {
    const hints = new Map<string, unknown>();
    registerMcpTools(
      {
        registerTool: (name, config) => hints.set(name, config.annotations),
      },
      "http://api.test",
      "test-token",
    );

    const read = { readOnlyHint: true, destructiveHint: false };
    const add = { readOnlyHint: false, destructiveHint: false };
    const change = { readOnlyHint: false, destructiveHint: true };
    expect(hints.get("find_similar_tasks")).toEqual(read);
    expect(hints.get("search")).toEqual(read);
    expect(hints.get("create_tasks")).toEqual(add);
    expect(hints.get("tag_tasks")).toEqual(add);
    expect(hints.get("update_task")).toEqual(change);
    expect(hints.get("delete_task")).toEqual(change);
    expect(hints.get("attach_label_to_task")).toEqual(change);
  });

  it("keeps the HTTP and stdio workflow copies identical", () => {
    const read = (path: string) =>
      readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
    expect(read("packages/mcp/src/maki/task-workflows.ts")).toBe(
      read("apps/api/src/mcp/task-workflows.ts"),
    );
  });
});
