import { createRequire } from "node:module";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { AuthService } from "./auth/auth-service.js";
import { MakiClient } from "./maki/client.js";
import { MCP_INSTRUCTIONS } from "./maki/task-workflows.js";
import { registerTools } from "./tools/register.js";
import { normalizeBaseUrl } from "./utils/normalize-base-url.js";

const require = createRequire(import.meta.url);
const { version: packageVersion } = require("../package.json") as {
  version: string;
};

export function createMcpServer(): McpServer {
  const baseUrl = normalizeBaseUrl(
    process.env.MAKI_API_URL || "https://maki.buildvault.live",
  );
  const clientId = process.env.MAKI_MCP_CLIENT_ID || "maki-mcp";
  const apiKey = process.env.MAKI_API_KEY || undefined;
  const auth = new AuthService({ baseUrl, clientId, apiKey });
  const client = new MakiClient({ baseUrl, auth });
  const server = new McpServer(
    {
      name: "maki-mcp",
      version: packageVersion,
    },
    { instructions: MCP_INSTRUCTIONS },
  );
  registerTools(server, { client });
  return server;
}
