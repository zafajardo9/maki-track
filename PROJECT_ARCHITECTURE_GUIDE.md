# Project Architecture Guide

Use this layout for products with a public website, a signed-in web app, and an API that can also serve integrations or AI clients. Maki is the reference implementation.

## Goals

- Keep authentication, authorization, and business rules in one backend so every client follows the same rules.
- Give the public site and the signed-in app separate builds so each can use the framework and deployment model that fits it.
- Make API changes easy to follow from input validation and permissions through persistence and client updates.
- Support a simple single-instance deployment, with the option to host the frontends and API separately.
- Add integrations and infrastructure as concrete needs arise.

## Repository layout

```text
my-product/
  apps/
    site/             Next.js public site and links into the product
    web/              React/Vite product UI, including sign-in and dashboards
    api/              Hono routes, Better Auth, domain logic, and database access
  packages/
    api-client/       Typed Hono client for application consumers
    permissions/      Shared permission vocabulary when multiple packages need it
    mcp/              Optional standalone MCP server for stdio clients
  tests/              Cross-package and database-backed integration tests
  deploy/             Deployment scripts and reverse-proxy configuration
  package.json        Root scripts and package manager version
  pnpm-workspace.yaml
  pnpm-lock.yaml
  turbo.json          Build, development, and check orchestration
```

Declare `apps/*` and `packages/*` in `pnpm-workspace.yaml`. Give each app
its own manifest and scripts. Link local dependencies with
`workspace:*` and commit one pnpm lockfile. Use Turbo to run tasks from
the root and build dependencies before their consumers.

## Ownership and request flow

| Surface | Responsibility |
|---|---|
| Next.js site | Public pages and navigation into the app. Use a static export when the site can be served as files. |
| React/Vite app | Sign-in screens, dashboards, and interactions. TanStack Router manages pages and TanStack Query manages API data and cache updates. |
| Hono API | Routes, validation, workspace permission checks, and feature controllers. Export the Hono route type for the shared API client. |
| Better Auth | Runs inside Hono under `/api/auth`. Its React client sends sign-in requests and the browser uses the resulting session for product requests. |
| PostgreSQL | Durable product and authentication data. Keep Drizzle schema and migrations with the API. |
| MCP | Tool adapters that call the same authenticated API as the product. Hosted HTTP can live inside the API. A separate package provides stdio when clients run a local process. |

Organize API code by feature. For example, put task routes in
`apps/api/src/task/index.ts`, request and response schemas beside them,
and the create operation in `controllers/create-task.ts`. Put the
matching browser fetcher in `apps/web/src/fetchers/task/`.

A user creates a task in the browser. The fetcher calls
`POST /api/task/{projectId}` through the typed client. The API verifies
the caller and project access, validates the input, and calls the
controller to persist the task. An MCP tool for the same action calls
that endpoint with the caller's credentials. If the product needs
realtime updates, publish an event after a successful write so connected
clients can refresh affected data.

## Build order for a new project

1. **Set up pnpm and the app boundaries.** Start with the API and web app.
   Add root scripts for development, builds, and checks.
2. **Build login and one protected operation.** Mount Better Auth in
   Hono, connect PostgreSQL, and add a Vite sign-in page. Create one
   endpoint with request validation and authorization. Verify that an
   allowed account succeeds and an account outside the workspace is denied.
3. **Connect the dashboard.** Export the API route type and create the
   shared typed client. Wire the first operation through a fetcher and
   verify that its result persists after refreshing.
4. **Build the public site and deploy both frontends.** Link the Next.js
   homepage to the Vite sign-in page. In a bundled deployment, serve
   public pages from the Next.js export, serve paths such as
   `/auth/sign-in` and `/dashboard` from Vite, and proxy `/api/*` to Hono.
   Test sign-in on the actual deployment URLs. For separate origins,
   configure trusted origins, credentialed requests, and session cookies
   for those hostnames.
5. **Add MCP when the product needs it.** Start with one tool, such as
   listing projects. Define its input schema and call the protected REST
   endpoint using the caller's credentials. Use hosted HTTP for clients
   that connect by URL and stdio for clients that launch a local server.
   Check that workspace permissions match the dashboard.

## Maki reference

Maki's earliest local commit, `7141c98`, already contains this stack.
Its README references Kaneo, which suggests a Kaneo-derived starting
snapshot. The order above is a build sequence for future projects.
Commit `b341c69` shows how Maki adapted its Docker build and Nginx
routing to deploy the complete application.

- Workspace and build orchestration. [pnpm workspace](pnpm-workspace.yaml) · [Turbo tasks](turbo.json)
- Public site and deployment routing. [Next.js export](apps/site/next.config.mjs) · [Nginx configuration](apps/web/nginx.maki.conf)
- Login. [Browser client](apps/web/src/lib/auth-client.ts) · [Server configuration](apps/api/src/auth.ts)
- Typed task flow. [Hono client](packages/libs/src/hono.ts) · [Web fetcher](apps/web/src/fetchers/task/create-task.ts) · [Task route](apps/api/src/task/index.ts) · [Controller](apps/api/src/task/controllers/create-task.ts)
- MCP transports. [Hosted HTTP](apps/api/src/mcp/index.ts) · [Standalone stdio](packages/mcp/src/server.ts)
