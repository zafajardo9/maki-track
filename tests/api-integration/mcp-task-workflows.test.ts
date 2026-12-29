import { beforeEach, describe, expect, it, vi } from "vitest";
import db, { schema } from "../../apps/api/src/database";
import { createApp } from "../../apps/api/src/index";
import {
  type McpToolRegistrar,
  registerMcpTools,
} from "../../apps/api/src/mcp/tools";
import { mockAuthenticatedSession } from "./helpers/auth";
import { resetTestDatabase } from "./helpers/database";
import {
  createProjectFixture,
  createWorkspaceMember,
} from "./helpers/fixtures";

/** MCP tools whose HTTP calls go to the real app instead of the network. */
async function setup() {
  const member = await createWorkspaceMember();
  const { project } = await createProjectFixture({
    workspaceId: member.workspace.id,
  });
  mockAuthenticatedSession(member.user);
  const { app } = createApp();
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const { pathname, search } = new URL(String(input));
    return app.request(`${pathname}${search}`, init);
  });

  type Callback = Parameters<McpToolRegistrar["registerTool"]>[2];
  const tools = new Map<string, Callback>();
  registerMcpTools(
    { registerTool: (name, _config, callback) => tools.set(name, callback) },
    "http://api.test",
    "test-token",
  );

  return {
    projectId: project.id,
    call: async (name: string, args: unknown) => {
      const result = await tools.get(name)?.(args);
      if (!result) throw new Error(`Tool ${name} is not registered`);
      return {
        isError: Boolean(result.isError),
        data: JSON.parse(result.content[0].text),
      };
    },
  };
}

describe("API integration: MCP task workflows", () => {
  beforeEach(async () => {
    await resetTestDatabase();
  });

  it("creates, tags, and links a plan, then refuses to repeat it", async () => {
    const { projectId, call } = await setup();

    const original = await call("create_task", {
      projectId,
      title: "(Maki) Add workspace chat",
      tags: ["Feature"],
    });
    expect(original.isError).toBe(false);
    expect(original.data.warnings).toBeUndefined();

    const plan = await call("create_tasks", {
      projectId,
      tasks: [
        {
          title: "(Maki) Fix chat scrolling",
          description: "Follow-up",
          tags: ["bug", "feature"],
          links: [{ taskId: original.data.id, type: "related" }],
        },
        {
          title: "(Maki) Design chat window",
          links: [{ taskId: original.data.id, type: "subtask_of" }],
        },
        { title: "(maki) add WORKSPACE chat!" },
      ],
    });
    expect(
      plan.data.results.map((result: { outcome: string }) => result.outcome),
    ).toEqual(["created", "created", "duplicate"]);
    expect(
      plan.data.results.flatMap(
        (result: { warnings?: string[] }) => result.warnings ?? [],
      ),
    ).toEqual([]);
    expect(plan.data.createdTags).toEqual(["bug"]);

    const [fix, design] = plan.data.results.map(
      (result: { task?: { id: string } }) => result.task?.id,
    );
    const relations = await db.select().from(schema.taskRelationTable);
    expect(relations).toHaveLength(2);
    expect(relations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          sourceTaskId: fix,
          targetTaskId: original.data.id,
          relationType: "related",
        }),
        expect.objectContaining({
          sourceTaskId: original.data.id,
          targetTaskId: design,
          relationType: "subtask",
        }),
      ]),
    );

    const tagged = await call("tag_tasks", {
      projectId,
      taskIds: [original.data.id, design],
      tags: ["Research"],
    });
    expect(tagged.data.failed).toEqual([]);

    const board = await call("list_tasks", { projectId, summary: true });
    expect(
      Object.fromEntries(
        board.data.tasks.map((task: { title: string; tags: string[] }) => [
          task.title,
          [...task.tags].sort(),
        ]),
      ),
    ).toEqual({
      "(Maki) Add workspace chat": ["Feature", "Research"],
      "(Maki) Fix chat scrolling": ["Feature", "bug"],
      "(Maki) Design chat window": ["Research"],
    });

    const context = await call("get_task", {
      taskId: fix,
      includeContext: true,
    });
    expect(context.data.task.title).toBe("(Maki) Fix chat scrolling");
    expect(context.data.labels).toHaveLength(2);
    expect(context.data.relations).toHaveLength(1);
  });

  it("checks archived tasks and searches with only a project ID", async () => {
    const { projectId, call } = await setup();
    const { data: task } = await call("create_task", {
      projectId,
      title: "Export reports",
    });
    await call("update_task_status", { taskId: task.id, status: "archived" });

    const similar = await call("find_similar_tasks", {
      projectId,
      titles: ["Export report"],
    });
    expect(similar.data.results[0].matches).toMatchObject([
      { id: task.id, status: "archived" },
    ]);

    const repeat = await call("create_task", {
      projectId,
      title: "export reports",
    });
    expect(repeat.isError).toBe(true);

    const search = await call("search", {
      q: "export",
      type: "tasks",
      projectId,
    });
    expect(search.isError).toBe(false);
    expect(search.data.results).toMatchObject([{ id: task.id }]);
  });
});
