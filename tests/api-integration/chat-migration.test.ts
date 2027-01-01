import { randomUUID } from "node:crypto";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";
import { expect, it } from "vitest";

const CHAT_MIGRATION = 50;

it("adds chat without changing any existing row", async () => {
  const url = new URL(process.env.DATABASE_URL ?? "");
  if (!url.pathname.endsWith("_test"))
    throw new Error("Test database required");
  const name = `maki_chat_${randomUUID().replaceAll("-", "")}_test`;
  url.pathname = "/postgres";
  const admin = new Client({ connectionString: url.toString() });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${name}"`);
  url.pathname = `/${name}`;
  const client = new Client({ connectionString: url.toString() });
  const temporary = await mkdtemp(resolve(tmpdir(), "maki-chat-migration-"));
  try {
    await client.connect();
    const source = resolve(import.meta.dirname, "../../apps/api/drizzle");
    await mkdir(resolve(temporary, "meta"));
    const journal = JSON.parse(
      await readFile(resolve(source, "meta/_journal.json"), "utf8"),
    );
    journal.entries = journal.entries.filter(
      (entry: { idx: number }) => entry.idx < CHAT_MIGRATION,
    );
    await writeFile(
      resolve(temporary, "meta/_journal.json"),
      JSON.stringify(journal),
    );
    for (const file of await readdir(source))
      if (file.endsWith(".sql") && Number(file.slice(0, 4)) < CHAT_MIGRATION)
        await copyFile(resolve(source, file), resolve(temporary, file));
    await migrate(drizzle(client), { migrationsFolder: temporary });
    await client.query(`
      INSERT INTO "user" (id, name, email, email_verified) VALUES ('u', 'User', 'u@example.com', true);
      INSERT INTO workspace (id, name, slug, created_at) VALUES ('w', 'Workspace', 'workspace', now());
      INSERT INTO workspace_member (id, workspace_id, user_id, role, joined_at) VALUES ('m', 'w', 'u', 'owner', now());
      INSERT INTO project (id, workspace_id, name, slug) VALUES ('p', 'w', 'Project', 'PRJ');
      INSERT INTO task (id, project_id, title, status, number) VALUES ('t', 'p', 'Task', 'to-do', 1);
      INSERT INTO activity (id, task_id, type, user_id, content) VALUES ('a', 't', 'comment', 'u', 'Keep me');`);

    const tables = (
      await client.query<{ table_name: string }>(
        "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1",
      )
    ).rows.map((row) => row.table_name);
    const snapshot = async () => {
      const contents: Record<string, unknown[]> = {};
      for (const table of tables)
        contents[table] = (
          await client.query(
            `SELECT to_jsonb(row) AS value FROM "${table}" row ORDER BY 1`,
          )
        ).rows;
      return contents;
    };

    const before = await snapshot();
    expect(before.activity).toHaveLength(1);
    await migrate(drizzle(client), { migrationsFolder: source });
    expect(await snapshot()).toEqual(before);
    expect(
      (await client.query("SELECT count(*)::int AS n FROM chat_conversation"))
        .rows,
    ).toEqual([{ n: 0 }]);
  } finally {
    await client.end();
    await admin.query(`DROP DATABASE "${name}"`);
    await admin.end();
    await rm(temporary, { recursive: true, force: true });
  }
});
