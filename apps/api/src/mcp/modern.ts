import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { MCP_INSTRUCTIONS } from "./task-workflows";
import { registerMcpTools, toMcpToolRegistrar } from "./tools";

/** Create a stateless MCP 2026 handler with a fresh server per request. */
export function createModernMcpHandler(token: string, apiUrl: string) {
  return createMcpHandler(
    () => {
      const server = new McpServer(
        {
          name: "maki-mcp",
          version: "1.0.0",
        },
        { instructions: MCP_INSTRUCTIONS },
      );
      registerMcpTools(toMcpToolRegistrar(server), apiUrl, token);
      return server;
    },
    { legacy: "reject" },
  );
}
