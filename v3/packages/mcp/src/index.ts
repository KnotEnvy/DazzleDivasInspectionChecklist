#!/usr/bin/env bun

import { DAZZLE_TOOLS, type DazzleTool } from "@dazzle/shared";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { createGatewayClient, gatewayConfigFromEnv } from "./gatewayClient";

type ToolProperties<Tool> = Tool extends DazzleTool ? Tool["inputSchema"]["properties"][keyof Tool["inputSchema"]["properties"]] : never;
type DazzleField = ToolProperties<DazzleTool>;

function zodField(field: DazzleField): z.ZodType {
  switch (field.type) {
    case "string": {
      if ("enum" in field) return z.enum(field.enum);
      let schema = z.string();
      if ("minLength" in field) schema = schema.min(field.minLength);
      if ("maxLength" in field) schema = schema.max(field.maxLength);
      return schema;
    }
    case "boolean": return z.boolean();
    case "integer": return z.number().int().min(field.minimum).max(field.maximum);
    case "array": return z.array(z.string().min(field.items.minLength).max(field.items.maxLength)).max(field.maxItems);
  }
}

export function createMcpServer(callGateway: ReturnType<typeof createGatewayClient>) {
  const server = new McpServer({ name: "dazzle-divas", version: "0.1.0" });
  for (const tool of DAZZLE_TOOLS) {
    const required = new Set<string>(tool.inputSchema.required);
    const shape: Record<string, z.ZodType> = Object.fromEntries(Object.entries(tool.inputSchema.properties).map(([name, field]) => {
      const schema = zodField(field);
      return [name, required.has(name) ? schema : schema.optional()];
    }));
    server.registerTool(tool.name, {
      title: tool.title, description: tool.description, inputSchema: z.strictObject(shape), annotations: tool.annotations,
    }, async (args, { signal }) => {
      const response = await callGateway(tool.name, args, signal);
      if (!response.ok) return { isError: true, content: [{ type: "text", text: response.error }] };
      return { content: [{ type: "text", text: JSON.stringify(response.result) }] };
    });
  }
  return server;
}

async function main() {
  const server = createMcpServer(createGatewayClient(gatewayConfigFromEnv()));
  await server.connect(new StdioServerTransport());
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Dazzle MCP failed to start.");
    process.exitCode = 1;
  });
}
