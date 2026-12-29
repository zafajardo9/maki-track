---
name: maki
description: Work with Maki projects and tasks through the Maki MCP server. Use when the user wants to find a Maki workspace or project, review a board, plan work, write or improve task titles and details, tag tasks, find duplicate tasks, log a bug, retest or follow-up, or create, update, move, assign, label, or comment on Maki tasks.
---

# Working with Maki

Maki is a self-hosted project-management app. Its MCP server (`maki`) acts as
the signed-in user, so every call is limited to the workspaces and projects
that user can access. If no `maki` tools are available, tell the user to
connect the server first (see "Connecting" below).

Every task you create should have a consistent title, useful details, the right
tags, and no unlinked duplicate.

## 1. Load the project once

1. `list_workspaces`, then `list_projects` with `workspaceId` (and `query` to
   filter by name or slug). Ask if several match. Never guess IDs.
2. In parallel: `get_project_brief` with `summary: true` (column slugs, recent
   tasks) and `list_project_tags`.

Use `summary: true` on `list_tasks` too when scanning a board. It leaves out
descriptions, so it is much faster to read. To read one task fully, call
`get_task` with `includeContext: true`: it adds tags, comments, and linked tasks.

Reuse these results for the rest of the conversation. Do not fetch them again
for each task.

## 2. Check for an existing task

Do this before every `create_task`, including when the user gives exact wording.

- Call `find_similar_tasks` with all proposed titles at once. It compares them
  with every task in the project, including done and archived ones.
- It compares **words, not meaning**: it won't match "messenger" to "chat". Also
  read the titles from `list_tasks` with `summary: true` and no `limit`. On a
  very large board, `search` for two or three synonyms instead.
- Compare what the work achieves, not just the title. Check the items in your
  own plan against each other too.

| What you find | What to do |
| --- | --- |
| Same work, still open | Don't create. Add the new details to that task and tell the user its number. |
| Same work, done or archived, and nothing new to do | Don't create. Tell the user it exists. |
| Finished work that needs a bug fix, retest, redo, or next phase | Create a follow-up and link it (below). |
| Part of a larger open task | Create it and link it as `subtask_of`. |
| Similar, but you can't tell | Show the user the match and ask. |

### Linking a follow-up

A follow-up must have both:

- A link, passed as `links` when creating it:
  - `related`: bug, retest, redo, or next phase of the original task.
  - `subtask_of`: the new task is part of the linked task.
  - `blocks` / `blocked_by`: one must finish before the other.
- A line in its description naming the original and why this is separate, e.g.
  `Follow-up to #12: export fails for files over 10 MB.`

Both tasks must be in the same workspace. To link two existing tasks, use
`create_task_relation`.

Maki refuses to create a task whose title already exists unless you pass `links`
or `allowDuplicate: true`. Set `allowDuplicate` only when the user has said they
want a separate task, never just to get past the error.

## 3. Write the title

Format: `(Name) Action and outcome`

- **Name** is the product, site, or component the work belongs to. Use the
  project name when the project covers one product: `(Maki)`. When it covers
  several, use the specific one: `(Brand Website)`.
- Reuse a name already on the board with identical spelling and capitals. Don't
  invent a variant such as `(maki app)`.
- Start with a verb, use sentence case, and aim for under 70 characters.
- One outcome per task. Split a title that needs "and" for unrelated work.
- Leave out priority, status, dates, and assignees. Those have their own fields.
- Follow-ups say what kind they are: `(Maki) Fix …`, `(Maki) Retest …`.

| Rough | Better |
| --- | --- |
| Export in features | (Maki) Export tasks to CSV, PDF, DOCX and Excel |
| chatting system | (Maki) Add workspace chat for coworkers |
| login broken again | (Maki) Fix login error after password reset |

If the project clearly uses another format throughout, follow that and mention
it.

## 4. Write the details

Use plain language and only the sections that help:

```markdown
## Why
The problem or need, and who it affects.

## What needs to happen
- Concrete steps or scope

## Done when
- [ ] A result someone can check

## Open questions
- Anything the user hasn't decided
```

- **Bug:** add steps to reproduce, expected result, and actual result.
- **Test or retest:** add what to test, where, and the pass condition.
- Keep a small task short. Two sentences and one "Done when" item can be enough.
- Never invent facts, causes, dates, or decisions. Put gaps under "Open
  questions". Ask first only if the answer changes what the task is.
- Set priority, due date, and assignee only when the user gave them or clearly
  implied them. You may suggest a priority in the plan.

## 5. Tag it

Give each task one **type** tag, plus one **area** tag if the project uses them.

Types: `Feature`, `Improvement`, `Bug`, `Testing`, `Research`, `Docs`, `Chore`.

- Reuse an existing tag that means the same thing, even if its name differs
  (`Fix` for `Bug`). Never create a second spelling.
- Use project **tags** by default. Use workspace **labels** when the project
  already relies on them or the user asks. Labels can sync to GitHub or Gitea.
- Pass tag **names** as `tags` when creating tasks. Names ignore capitals, and
  missing tags are created, so show new ones in the plan first.
- To tag tasks that already exist, use one `tag_tasks` call per set of tags.
- For your own colors, call `create_tag` first. The built-in ones
  are Feature `#3B82F6`, Improvement `#10B981`, Bug `#EF4444`, Testing
  `#F59E0B`, Research `#8B5CF6`, Docs `#6366F1`, and grey `#6B7280` for the rest.

**Workspace labels need care.** Attach only entries from `list_workspace_labels`
whose `taskId` is `null`. Attaching a copy that is already on a task takes it off
that task. To detach a tag or label, use the ID of the copy on that task.

## Planning workflow

1. Load the project and check for duplicates.
2. Show the plan and **wait for the user's approval**:

   | # | Title | Tags | Priority | Existing match |
   | --- | --- | --- | --- | --- |
   | 1 | (Maki) Fix login error after password reset | Bug | high | Follow-up to #12 |

   Below it, list matches you will update instead of creating, any new tags, and
   open questions.
3. Create the approved tasks with one `create_tasks` call, including their tags
   and links.
4. Check every result: `created`, `duplicate` (skipped), or `failed`. Read any
   `warnings`, because a task can be created while its tag or link failed. Before
   retrying a failed task, check that it wasn't created.
5. Report each task's number, title, tags, and links, plus anything that failed.

When the user directly asks for one clear task and there is no possible
duplicate, create it without a separate approval step.

## Improving existing tasks

When asked to clean up or improve tasks:

1. Read each task with `get_task` and `includeContext: true`.
2. Show the title before and after, a summary of the detail changes, and the
   tags to add. Wait for approval.
3. Apply with `update_task`, and `tag_tasks` for tags. `update_task` **replaces** the whole description, so keep the
   user's facts, checklists, links, images, and `<maki-attachment>` tags.
4. For duplicates, recommend which task to keep and what to merge into it. Don't
   delete the other without approval. Linking them as `related` is the safe
   option.

## Tool notes

- Older self-hosted servers may lack `find_similar_tasks`, `create_tasks`, and
  `tag_tasks`. If so, compare against `list_tasks`, use `create_task`, then
  `attach_tag_to_task` and `create_task_relation`. There, `search` needs a
  `workspaceId`.
- A task's `status` is a **column slug** from the project brief or
  `list_project_columns`. Without one, `create_task` uses the first column.
- Assignees are user IDs from `list_workspace_members`.
- Dates are ISO 8601 with a timezone, e.g. `2026-12-31T17:00:00Z`.
- For one field, prefer `update_task_status`, `update_task_assignee`, or
  `update_task_due_date`. In `update_task`, `null` clears the description,
  dates, or assignee.
- Use `move_task` to change project. Project tags don't move with the task, so
  tag it again from the new project's tags.
- Ask before destructive calls (`delete_task`, `delete_tag`, `delete_label`,
  `delete_task_comment`) and before bulk changes.

## Connecting

- Hosted Maki: `https://maki.buildvault.live/api/mcp`
- Self-hosted Maki: `<your API origin>/api/mcp`

The client opens a browser to sign in to Maki and approve access the first
time it connects. Setup for each client: https://maki.buildvault.live/connect-mcp
