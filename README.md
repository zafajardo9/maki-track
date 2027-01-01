# Maki

Maki is a fast, deliberately simple, self-hosted project-management platform. It covers projects, kanban boards, backlog planning, workflow rules, labels, priorities, task relations, comments, attachments, time tracking, workspace roles, notifications, and a documented public API.

- **Clean interface** that focuses on your work, not the tool
- **Self-hosted** so your data stays yours
- **Fast**, with performance and realtime updates taken seriously
- **Open source** under the permissive MIT license

## Quick start (Docker Compose)

```bash
cp .env.sample .env
# Set POSTGRES_PASSWORD and AUTH_SECRET (openssl rand -hex 32), and uncomment MAKI_CLIENT_URL=http://localhost:5173
docker compose up -d
```

Open [http://localhost:5173](http://localhost:5173). See [ENVIRONMENT_SETUP.md](ENVIRONMENT_SETUP.md) for the full environment-variable reference and troubleshooting.

## Deployment

- **Kubernetes** — official Helm chart in [charts/maki](charts/maki/README.md)
- **Coolify** — use the bundled [compose.coolify.yml](compose.coolify.yml)
- **Separate services** — the API and web images can be deployed independently (`apps/api/Dockerfile`, `apps/web/Dockerfile`)

## Development

See [ENVIRONMENT_SETUP.md](ENVIRONMENT_SETUP.md), then:

```bash
pnpm install
pnpm dev
```

## Project board

Work on this repository is tracked in the **Maki** project (`MAK`) in the **Work** workspace on the hosted instance:

- [Public board](https://maki.buildvault.live/public-project/s2zbjj5ucsrjx5f60en1yav7)
- [Signed-in board](https://maki.buildvault.live/dashboard/workspace/hzB265bPLMi4hy2sBEOSV292NpTjzyOz/project/s2zbjj5ucsrjx5f60en1yav7/board)

Agents connect to the same project through the Maki MCP endpoint at `https://maki.buildvault.live/api/mcp` (workspace `hzB265bPLMi4hy2sBEOSV292NpTjzyOz`, project `s2zbjj5ucsrjx5f60en1yav7`).

## MCP server

Every instance ships a built-in MCP endpoint at `/api/mcp`. The hosted one is `https://maki.buildvault.live/api/mcp`.

This repository is also a plugin marketplace. The `maki` plugin connects that endpoint and adds a skill for planning and creating tasks.

Claude Code:

```bash
/plugin marketplace add zafajardo9/maki-track
/plugin install maki@maki
```

Codex (then install Maki from `/plugins`):

```bash
codex plugin marketplace add zafajardo9/maki-track
```

Skill only, for any agent:

```bash
npx skills add zafajardo9/maki-track --skill maki
```

Self-hosting? Point the server URL in `plugins/maki/.mcp.json` (Claude) and `plugins/maki/mcp.json` (Codex) at your own `/api/mcp`. For stdio clients, the `@maki/mcp` package lives in `packages/mcp`.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT — see [LICENSE](LICENSE).
