---
name: maki
description: Work with Maki projects and tasks through the Maki MCP server. Use when the user wants to find a Maki workspace or project, review a board, plan work, or create, update, move, assign, label, or comment on Maki tasks.
---

# Working with Maki

Maki is a self-hosted project-management app. Its MCP server (`maki`) acts as
the signed-in user, so every call is limited to the workspaces and projects
that user can access. If no `maki` tools are available, tell the user to
connect the server first (see "Connecting" below).

## Find things before changing them

1. `list_workspaces` → pick the workspace. Ask if several match.
2. `list_projects` with `workspaceId` (and `query` to filter by name or slug).
3. `get_project_brief` to read the project and its recent tasks in one call.
   Use `list_tasks` for filters (status, priority, assignee, due dates) or more
   pages, and `search` when you only know a word from the title or a comment.

Never guess IDs. Resolve them from these tools.

## Creating and updating tasks

- A task's `status` is a **column slug**. Get slugs from
  `list_project_columns`. If you omit `status` on `create_task`, the task goes
  into the first column.
- Assignees are user IDs from `list_workspace_members`.
- Dates are ISO 8601 with a timezone, e.g. `2026-12-31T17:00:00Z`.
- For one field, prefer the focused tools: `update_task_status`,
  `update_task_assignee`, `update_task_due_date`. Use `update_task` for several
  fields at once. Passing `null` there clears description, dates, or assignee.
- Use `move_task` to move a task to another project. `update_task` cannot.
- Workspace **labels** (`create_label`, `attach_label_to_task`) can sync to
  GitHub or Gitea. Project **tags** (`create_tag`, `attach_tag_to_task`) stay in
  one project. Colors are hex values like `#FF6600`.
- Link work with `create_task_relation` (`subtask`, `blocks`, `related`).

## Planning workflow

When asked to plan work into Maki:

1. Read the board with `get_project_brief` so the plan doesn't duplicate
   existing tasks.
2. Propose the plan as a list and **wait for the user's approval**.
3. Create one task per approved item, then report each task's number and title.

Ask before destructive calls (`delete_task`, `delete_tag`, `delete_label`,
`delete_task_comment`) and before bulk changes.

## Connecting

- Hosted Maki: `https://maki.buildvault.live/api/mcp`
- Self-hosted Maki: `<your API origin>/api/mcp`

The client opens a browser to sign in to Maki and approve access the first
time it connects. Setup for each client: https://maki.buildvault.live/connect-mcp
