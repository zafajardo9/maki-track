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

  it("creates a minimal task in the first board column", async () => {
    apiFetch.mockResolvedValueOnce(Response.json([{ slug: "intake" }]));

    const result = await call("create_task", {
      projectId: "p1",
      title: "Draft the rollout plan",
    });

    expect(result.isError).toBe(false);
    expect(apiFetch.mock.calls[0]?.[0]).toBe("http://api.test/api/column/p1");
    expect(lastRequest()).toMatchObject({
      url: "http://api.test/api/task/p1",
      method: "POST",
      body: {
        title: "Draft the rollout plan",
        description: "",
        priority: "no-priority",
        status: "intake",
      },
    });
  });

  it("does not attempt creation when a project has no columns", async () => {
    apiFetch.mockResolvedValueOnce(Response.json([]));

    const result = await call("create_task", {
      projectId: "p1",
      title: "Plan",
    });

    expect(result.isError).toBe(true);
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  it("resolves workspace members", async () => {
    await call("list_workspace_members", { workspaceId: "ws 1" });

    const request = lastRequest();
    expect(request.url).toBe("http://api.test/api/workspace/ws%201/members");
    expect(request.auth).toBe("Bearer test-token");
  });

  it("passes only the search filters that were supplied", async () => {
    await call("search", { q: "login bug" });
    expect(lastRequest().url).toBe("http://api.test/api/search?q=login+bug");

    await call("search", {
      q: "login bug",
      type: "tasks",
      projectId: "p1",
      limit: 5,
    });
    const url = new URL(lastRequest().url);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      q: "login bug",
      type: "tasks",
      projectId: "p1",
      limit: "5",
    });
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
