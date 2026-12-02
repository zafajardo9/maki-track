import type { Metadata } from "next";
import { Footer } from "@/components/landing/footer";
import { Navbar } from "@/components/landing/navbar";
import { MAKI_API_URL } from "@/lib/maki-app-url";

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
          <h2 className="font-medium text-2xl">Connect a local MCP client</h2>
          <p className="mt-3 text-muted-foreground leading-relaxed">
            If your client launches MCP servers as local processes, use the
            standalone stdio package. With Node.js 24 or newer, run the
            interactive installer in a terminal and select your client or
            configuration file.
          </p>
          <pre className="mt-4 overflow-x-auto rounded-xl border bg-card p-4 text-sm">
            <code>npx @maki/mcp</code>
          </pre>
          <p className="mt-4 text-muted-foreground text-sm leading-relaxed">
            Set the server’s <code>MAKI_API_URL</code> to your instance’s API
            origin. On the first tool call, follow the device sign-in prompt and
            approve access in Maki.
          </p>
        </section>
      </main>
      <Footer />
    </>
  );
}
