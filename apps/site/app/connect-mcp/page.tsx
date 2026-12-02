import type { Metadata } from "next";
import { Footer } from "@/components/landing/footer";
import { Navbar } from "@/components/landing/navbar";
import { MAKI_API_URL } from "@/lib/maki-app-url";

const MAKI_REPO = "zafajardo9/maki-track";
const MAKI_REPO_URL = `https://github.com/${MAKI_REPO}`;

export const metadata: Metadata = {
  title: "Connect your AI assistant to Maki",
  description:
    "Connect an MCP client to Maki to browse projects, review work, and create tasks with your account.",
  alternates: { canonical: "/connect-mcp" },
};

export default function ConnectMcpPage() {
  return (
    <>
      <Navbar />
      <main className="mx-auto w-full max-w-6xl px-6 py-14 md:py-20">
        <div className="max-w-3xl">
          <h1 className="text-balance font-medium text-4xl leading-tight md:text-5xl">
            Connect your AI assistant to Maki
          </h1>
          <p className="mt-5 max-w-2xl text-lg text-muted-foreground leading-relaxed">
            The Model Context Protocol (MCP) lets your assistant browse Maki
            projects, review existing tasks, and put an approved plan on your
            board.
          </p>
        </div>

        <div className="mt-10 grid items-start gap-10 border-border/50 border-t pt-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)]">
          <section className="min-w-0">
            <h2 className="font-medium text-2xl">Connect by URL</h2>
            <p className="mt-3 text-muted-foreground">
              Use an AI client that supports remote MCP over Streamable HTTP and
              OAuth.
            </p>
            <div className="mt-5 rounded-xl border bg-card p-4">
              <p className="font-medium text-sm">MCP server URL</p>
              <code className="mt-2 block break-all text-sm">
                {MAKI_API_URL}/api/mcp
              </code>
              <p className="mt-2 text-muted-foreground text-sm">
                For a different self-hosted instance, use its API origin
                followed by <code>/api/mcp</code>.
              </p>
            </div>
            <ol className="mt-5 list-decimal space-y-3 pl-5 text-foreground/85 leading-relaxed">
              <li>
                Open your AI client’s MCP settings and add a remote server.
              </li>
              <li>Name it Maki, enter the server URL, and connect.</li>
              <li>
                Sign in to Maki when the browser opens and approve access.
                Return to the client and check that it lists the Maki tools.
              </li>
            </ol>
            <p className="mt-5 text-muted-foreground text-sm leading-relaxed">
              Maki checks your account’s project and workspace permissions for
              tool requests. Start by asking the assistant to list the
              workspaces you can access.
            </p>
          </section>

          <section className="min-w-0 rounded-2xl border bg-card p-5 sm:p-7">
            <h2 className="font-medium text-2xl">Try your first workflow</h2>
            <blockquote className="mt-4 border-primary/40 border-l-2 pl-4 text-foreground/85 leading-relaxed">
              Find Website Refresh in my Product workspace. Review the board and
              propose a launch plan. Wait for my approval, then create one task
              per approved action in Backlog and tell me what you created.
            </blockquote>
            <p className="mt-5 text-muted-foreground text-sm leading-relaxed">
              Replace those names with your workspace, project, and column. If
              the assistant finds several matches, confirm the project before
              asking it to create tasks.
            </p>
          </section>
        </div>

        <section className="mt-10 max-w-3xl border-border/50 border-t pt-8">
          <h2 className="font-medium text-2xl">Install the Maki plugin</h2>
          <p className="mt-3 text-muted-foreground leading-relaxed">
            The plugin connects the Maki MCP server and adds a skill that
            teaches your assistant how to plan and create tasks in Maki. It is
            published from the{" "}
            <a
              className="underline underline-offset-4"
              href={MAKI_REPO_URL}
              rel="noreferrer"
              target="_blank"
            >
              Maki GitHub repository
            </a>
            .
          </p>

          <h3 className="mt-8 font-medium text-lg">Claude Code</h3>
          <p className="mt-2 text-muted-foreground text-sm">
            Run these inside Claude Code, then sign in when it asks.
          </p>
          <pre className="mt-3 overflow-x-auto rounded-xl border bg-card p-4 text-sm">
            <code>{`/plugin marketplace add ${MAKI_REPO}\n/plugin install maki@maki`}</code>
          </pre>

          <h3 className="mt-8 font-medium text-lg">Codex</h3>
          <p className="mt-2 text-muted-foreground text-sm">
            Add the marketplace, then install Maki from <code>/plugins</code> in
            a Codex session. Or add only the MCP server and sign in.
          </p>
          <pre className="mt-3 overflow-x-auto rounded-xl border bg-card p-4 text-sm">
            <code>{`codex plugin marketplace add ${MAKI_REPO}\n\n# or, MCP server only\ncodex mcp add maki --url ${MAKI_API_URL}/api/mcp\ncodex mcp login maki`}</code>
          </pre>

          <h3 className="mt-8 font-medium text-lg">Skill only, any agent</h3>
          <p className="mt-2 text-muted-foreground text-sm">
            Installs the Maki skill into Claude Code, Codex, Cursor, and other
            agents. Connect the MCP server URL above as well.
          </p>
          <pre className="mt-3 overflow-x-auto rounded-xl border bg-card p-4 text-sm">
            <code>{`npx skills add ${MAKI_REPO} --skill maki`}</code>
          </pre>
        </section>
      </main>
      <Footer />
    </>
  );
}
