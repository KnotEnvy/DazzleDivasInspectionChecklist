import { DAZZLE_TOOLS, parseDazzleCall, type DazzleToolName } from "@dazzle/shared";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createGatewayClient, gatewayConfigFromEnv } from "./gatewayClient";
import { createMcpServer } from "./index";

const config = { siteUrl: "https://dazzle.example", apiKey: "test-key", actorEmail: "admin@example.com" };
const samples = {
  dazzle_ops_overview: {},
  dazzle_list_schedule: { status: "IN_PROGRESS", includeCancelled: false },
  dazzle_find_available_staff: { startMs: 1, endMs: 2, role: "INSPECTOR" },
  dazzle_list_properties: { search: "Ocean", includeArchived: true },
  dazzle_get_property: { name: "Ocean", includeAccessDetails: false },
  dazzle_sync_mailboxes: { channel: "private-email" },
  dazzle_list_work_orders: { view: "history" },
  dazzle_decide_work_order: { updateId: "update", assigneeId: "cleaner" },
  dazzle_schedule_job: { propertyId: "property", jobType: "CLEANING", scheduledStart: 1, scheduledEnd: 2, assigneeIds: ["cleaner"] },
  dazzle_reassign_job: { jobId: "job", assigneeIds: [] },
  dazzle_reschedule_job: { jobId: "job", scheduledStart: 1, scheduledEnd: 2, isBackToBack: true },
  dazzle_list_checklists: { hasIssuesOnly: true, limit: 10 },
  dazzle_get_checklist_review: { inspectionId: "inspection" },
  dazzle_finance_summary: { fromMs: 1, toMs: 2 },
  dazzle_list_invoices: { status: "OPEN" },
} satisfies Record<DazzleToolName, Record<string, unknown>>;

const connections: Array<{ close: () => Promise<void> }> = [];

afterEach(async () => {
  await Promise.all(connections.splice(0).map((connection) => connection.close()));
});

async function connect(fetcher: typeof fetch) {
  const server = createMcpServer(createGatewayClient(config, fetcher));
  const client = new Client({ name: "test-client", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  connections.push(client, server);
  return client;
}

describe("Dazzle stdio server", () => {
  it("lists the 15 canonical tools and round-trips every schema over MCP", async () => {
    const fetcher = vi.fn<typeof fetch>(async (_request, init) => Response.json({ ok: true, result: JSON.parse(String(init?.body)) }));
    const client = await connect(fetcher);
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(15);

    for (const definition of DAZZLE_TOOLS) {
      const registered = tools.find((tool) => tool.name === definition.name);
      expect(registered).toMatchObject({ title: definition.title, description: definition.description, annotations: definition.annotations });
      expect(registered?.inputSchema.type).toBe("object");
      expect(registered?.inputSchema.additionalProperties).toBe(false);
      expect(Object.keys(registered?.inputSchema.properties ?? {})).toEqual(Object.keys(definition.inputSchema.properties));
      expect(registered?.inputSchema.required ?? []).toEqual(definition.inputSchema.required);
      const args = samples[definition.name];
      expect(parseDazzleCall(definition.name, args)).not.toBeNull();
      const result = await client.callTool({ name: definition.name, arguments: args });
      const { content } = result as { content: Array<{ type: string; text: string }> };
      expect(content[0]?.type).toBe("text");
      expect(JSON.parse(content[0].text)).toEqual({ tool: definition.name, args });
      expect(fetcher).toHaveBeenLastCalledWith(new URL("https://dazzle.example/api/mcp/call"), expect.objectContaining({
        method: "POST", redirect: "error",
        headers: { "Content-Type": "application/json", Authorization: "Bearer test-key", "X-Dazzle-Actor-Email": "admin@example.com" },
      }));
    }
    expect(fetcher).toHaveBeenCalledTimes(15);
  });

  it("rejects malformed schemas before forwarding", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const client = await connect(fetcher);
    for (const [name, args] of [
      ["dazzle_ops_overview", { unexpected: true }],
      ["dazzle_find_available_staff", { startMs: 1, endMs: 2, role: "ADMIN" }],
      ["dazzle_reassign_job", { jobId: "job", assigneeIds: Array(9).fill("worker") }],
      ["dazzle_schedule_job", { propertyId: "property" }],
    ] as const) {
      expect(parseDazzleCall(name, args)).toBeNull();
      await expect(client.callTool({ name, arguments: args })).resolves.toMatchObject({ isError: true });
    }
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("returns gateway failures as MCP tool errors", async () => {
    const client = await connect(vi.fn<typeof fetch>().mockResolvedValue(Response.json({ ok: false, error: "Unauthorized." }, { status: 401 })));
    await expect(client.callTool({ name: "dazzle_ops_overview", arguments: {} })).resolves.toMatchObject({
      isError: true, content: [{ type: "text", text: "Unauthorized." }],
    });
  });

  it("rejects insecure/malformed origins and does not leak transport errors", async () => {
    expect(() => gatewayConfigFromEnv({})).toThrow(/DAZZLE_CONVEX_SITE_URL/);
    for (const siteUrl of ["http://dazzle.example", "https://secret@dazzle.example", "https://dazzle.example/path"]) {
      expect(() => createGatewayClient({ ...config, siteUrl })).toThrow(/HTTPS origin/);
    }
    const gateway = createGatewayClient(config, vi.fn<typeof fetch>().mockRejectedValue(new Error("secret")));
    await expect(gateway("dazzle_ops_overview", {})).resolves.toEqual({ ok: false, error: "The Dazzle gateway could not be reached or returned invalid JSON." });
  });
});
