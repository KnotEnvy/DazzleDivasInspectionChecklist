import { DAZZLE_TOOLS } from "@dazzle/shared";
import { getFunctionName, type DefaultFunctionArgs, type PublicHttpAction, type RegisteredAction, type RegisteredMutation, type RegisteredQuery } from "convex/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { ActionCtx, MutationCtx, QueryCtx } from "./_generated/server";
import { executeToolInternal, proposeToolInternal, readToolInternal, writeToolInternal } from "./dazzleTools";
import http from "./http";
import { verifyBearerToken } from "./lib/mcpGatewayAuth";
import { MAX_TOOL_ROUNDS, runCopilotLoop } from "./lib/opsCopilotLoop";
import { readProviderStatus } from "./lib/opsCopilotProviders";
import { sendMessage } from "./opsCopilot";
import { confirmPendingAction } from "./opsCopilotQueries";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const actorId = "admin" as Id<"users">;
const threadId = "thread" as Id<"opsAgentThreads">;
const messageId = "message" as Id<"opsAgentMessages">;
const pendingActionId = "pending" as Id<"opsAgentPendingActions">;
const actor = { _id: actorId, role: "ADMIN", isActive: true, name: "Admin" };
const identity = { subject: `${actorId}|session`, issuer: "https://example.test", tokenIdentifier: `${actorId}|session` };
const nextDay = { scheduledStart: Date.parse("2026-07-02T17:00:00Z"), scheduledEnd: Date.parse("2026-07-02T19:00:00Z") };
const proposalContext = () => ({ threadId, messageId, pendingSince: 0, deadline: Date.now() + 20_000 });

function httpHandler(action: PublicHttpAction) {
  return (action as unknown as { _handler: (ctx: ActionCtx, request: Request) => Promise<Response> })._handler;
}

function actionHandler<Args extends DefaultFunctionArgs, Result>(action: RegisteredAction<"public" | "internal", Args, Result>) {
  return (action as unknown as { _handler: (ctx: ActionCtx, args: Args) => Result })._handler;
}

function mutationHandler<Args extends DefaultFunctionArgs, Result>(mutation: RegisteredMutation<"public" | "internal", Args, Result>) {
  return (mutation as unknown as { _handler: (ctx: MutationCtx, args: Args) => Result })._handler;
}

function queryHandler<Args extends DefaultFunctionArgs, Result>(query: RegisteredQuery<"public" | "internal", Args, Result>) {
  return (query as unknown as { _handler: (ctx: QueryCtx, args: Args) => Result })._handler;
}

describe("MCP gateway", () => {
  it("verifies fixed-size HMAC digests and rejects mismatches regardless of token length", async () => {
    const verify = vi.spyOn(crypto.subtle, "verify");
    try {
      expect(await verifyBearerToken("Bearer trusted-key", "trusted-key")).toBe(true);
      expect(await verifyBearerToken("bearer trustED-key", "trusted-key")).toBe(false);
      expect(await verifyBearerToken("Bearer short", "trusted-key")).toBe(false);
      expect(await verifyBearerToken("Basic trusted-key", "trusted-key")).toBe(false);
      expect(await verifyBearerToken(null, "trusted-key")).toBe(false);
      expect(verify.mock.calls.map(([, , digest]) => digest.byteLength)).toEqual([32, 32, 32]);
    } finally { verify.mockRestore(); }
  });

  it("authenticates every route, uses the actor header before the deployment default and dispatches calls", async () => {
    const runQuery = vi.fn().mockResolvedValue(actorId);
    const runAction = vi.fn().mockResolvedValue({ ok: true, result: { activeProperties: 4 } });
    const ctx = { runQuery, runAction } as unknown as ActionCtx;
    const health = httpHandler(http.lookup("/api/mcp/health", "GET")![0]);
    const tools = httpHandler(http.lookup("/api/mcp/tools", "GET")![0]);
    const call = httpHandler(http.lookup("/api/mcp/call", "POST")![0]);
    vi.stubEnv("DAZZLE_MCP_API_KEY", "");
    const unavailable = await health(ctx, new Request("https://example.test/api/mcp/health"));
    expect(unavailable.status).toBe(503);
    expect(await unavailable.json()).toEqual({ ok: false, error: "DAZZLE_MCP_API_KEY is not configured on this deployment." });
    vi.stubEnv("DAZZLE_MCP_API_KEY", "test-key");
    vi.stubEnv("DAZZLE_MCP_ACTOR_EMAIL", "default@example.test");
    const unauthed = await tools(ctx, new Request("https://example.test/api/mcp/tools"));
    expect(unauthed.status).toBe(401);
    expect(runQuery).not.toHaveBeenCalled();
    const headers = { Authorization: "Bearer test-key" };
    const list = await tools(ctx, new Request("https://example.test/api/mcp/tools", { headers }));
    expect(await list.json()).toMatchObject({ ok: true, tools: DAZZLE_TOOLS });
    expect(getFunctionName(runQuery.mock.calls[0][0])).toBe("users:getActiveIntakeAdmin");
    expect(runQuery.mock.calls[0][1]).toEqual({ email: "default@example.test" });
    const response = await call(ctx, new Request("https://example.test/api/mcp/call", {
      method: "POST", headers: { ...headers, "X-Dazzle-Actor-Email": "ADMIN@Example.Test" },
      body: JSON.stringify({ tool: "dazzle_ops_overview", args: {} }),
    }));
    expect(await response.json()).toEqual({ ok: true, result: { activeProperties: 4 } });
    expect(runQuery.mock.lastCall?.[1]).toEqual({ email: "admin@example.test" });
    expect(getFunctionName(runAction.mock.calls[0][0])).toBe("dazzleTools:executeToolInternal");
    expect(runAction.mock.calls[0][1]).toEqual({ actorId, source: "mcp", tool: "dazzle_ops_overview", args: {} });
    runQuery.mockResolvedValueOnce(null);
    expect((await health(ctx, new Request("https://example.test/api/mcp/health", { headers }))).status).toBe(403);
  });
});

describe("Copilot provider adapters", () => {
  it("reports both providers unconfigured without exposing an API key", () => {
    vi.stubEnv("ANTHROPIC_API_KEY", ""); vi.stubEnv("OPENAI_API_KEY", "");
    vi.stubEnv("ANTHROPIC_MODEL", ""); vi.stubEnv("OPENAI_MODEL", "");
    expect(readProviderStatus()).toMatchObject({
      anthropic: { configured: false, defaultModel: "claude-sonnet-4-5" }, openai: { configured: false, defaultModel: "gpt-4.1" },
    });
  });

  it("falls back from retired Claude Sonnet 4.5 and wires cached tools and tool results", async () => {
    const toolUse = { type: "tool_use", id: "toolu_1", name: "dazzle_ops_overview", input: {} };
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ stop_reason: "tool_use", content: [toolUse] }))
      .mockResolvedValueOnce(Response.json({ stop_reason: "end_turn", content: [{ type: "text", text: "4 active properties." }] }));
    const execute = vi.fn().mockResolvedValue({ ok: true, result: { activeProperties: 4 } });
    const result = await runCopilotLoop({ provider: "anthropic", model: "claude-sonnet-4-5", apiKey: "mock", history: [{ role: "user", content: "Overview?" }],
      execute, signal: AbortSignal.timeout(1000), fetcher });
    expect(result).toMatchObject({ ok: true, content: "4 active properties.", model: "claude-sonnet-5-5" });
    expect(fetcher.mock.calls[0][0]).toBe("https://api.anthropic.com/v1/messages");
    expect(fetcher.mock.calls[0][1]?.headers).toMatchObject({ "x-api-key": "mock", "anthropic-version": "2023-06-01" });
    const request = JSON.parse(String(fetcher.mock.calls[1][1]?.body));
    expect(request.model).toBe("claude-sonnet-5-5");
    expect(request.system[0].cache_control).toEqual({ type: "ephemeral" });
    expect(request.tools).toHaveLength(15);
    expect(request.tools[14].cache_control).toEqual({ type: "ephemeral" });
    expect(request.tools[0].input_schema).toEqual(DAZZLE_TOOLS[0].inputSchema);
    const followup = JSON.parse(String(fetcher.mock.calls[2][1]?.body));
    expect(followup.messages.slice(1)).toEqual([{ role: "assistant", content: [toolUse] }, { role: "user", content: [{
      type: "tool_result", tool_use_id: "toolu_1", content: '{"ok":true,"result":{"activeProperties":4}}', is_error: false,
    }] }]);
    expect(execute).toHaveBeenCalledExactlyOnceWith({ id: "toolu_1", name: "dazzle_ops_overview", args: {} });
  });

  it("falls back once from a retired OpenAI preset before any tool calls", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: "Ready." }] }] }));
    const execute = vi.fn();
    await expect(runCopilotLoop({ provider: "openai", model: "o4-mini", apiKey: "mock", history: [], execute,
      signal: AbortSignal.timeout(1000), fetcher })).resolves.toMatchObject({ ok: true, model: "gpt-5.6-terra" });
    expect(fetcher.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).model)).toEqual(["o4-mini", "gpt-5.6-terra"]);
    expect(execute).not.toHaveBeenCalled();
  });

  it("replays OpenAI Responses reasoning and function outputs across multiple rounds", async () => {
    const reasoning = { type: "reasoning", id: "rs_1", summary: [], encrypted_content: "opaque" };
    const firstCall = { type: "function_call", id: "fc_1", call_id: "call_1", name: "dazzle_list_schedule", arguments: '{"onlyUnassigned":true}', status: "completed" };
    const secondCall = { type: "function_call", id: "fc_2", call_id: "call_2", name: "dazzle_reassign_job", arguments: '{"jobId":"job","assigneeIds":[]}', status: "completed" };
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ status: "completed", output: [reasoning, firstCall] }))
      .mockResolvedValueOnce(Response.json({ status: "completed", output: [secondCall] }))
      .mockResolvedValueOnce(Response.json({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: "Proposal awaiting confirmation." }] }] }));
    const execute = vi.fn().mockResolvedValueOnce({ ok: true, result: [{ id: "job" }] })
      .mockResolvedValueOnce({ ok: true, result: { status: "PROPOSED_FOR_ADMIN_CONFIRMATION", pendingActionId } });
    const result = await runCopilotLoop({ provider: "openai", model: "gpt-5", apiKey: "mock", history: [{ role: "user", content: "Review crew" }],
      execute, signal: AbortSignal.timeout(1000), fetcher });
    expect(result).toMatchObject({ ok: true, content: "Proposal awaiting confirmation.", toolCallsSummary: [
      { toolName: firstCall.name, status: "ok" }, { toolName: secondCall.name, status: "proposed" },
    ] });
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe("https://api.openai.com/v1/responses");
    expect(init?.headers).toMatchObject({ Authorization: "Bearer mock" });
    const request = JSON.parse(String(init?.body));
    expect(request).toMatchObject({ model: "gpt-5", store: false, include: ["reasoning.encrypted_content"], tool_choice: "auto" });
    expect(request.tools).toHaveLength(15);
    expect(request.tools[0]).toEqual({ type: "function", name: DAZZLE_TOOLS[0].name, description: DAZZLE_TOOLS[0].description,
      parameters: DAZZLE_TOOLS[0].inputSchema, strict: false });
    const followup = JSON.parse(String(fetcher.mock.calls[2][1]?.body));
    expect(followup.input.slice(1)).toEqual([reasoning, firstCall, { type: "function_call_output", call_id: "call_1", output: '{"ok":true,"result":[{"id":"job"}]}' },
      secondCall, { type: "function_call_output", call_id: "call_2", output: `{"ok":true,"result":{"status":"PROPOSED_FOR_ADMIN_CONFIRMATION","pendingActionId":"${pendingActionId}"}}` }]);
    expect(execute).toHaveBeenNthCalledWith(2, { id: "call_2", name: secondCall.name, args: { jobId: "job", assigneeIds: [] } });
  });

  it("never executes more than six tool rounds and honors timeout", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ stop_reason: "tool_use", content: [{ type: "tool_use", id: "toolu", name: "dazzle_ops_overview", input: {} }] }));
    const execute = vi.fn().mockResolvedValue({ ok: true, result: {} });
    const options = { provider: "anthropic" as const, model: "claude-sonnet-4-5", apiKey: "mock", history: [], execute, fetcher };
    expect((await runCopilotLoop({ ...options, signal: AbortSignal.timeout(1000) })).ok).toBe(false);
    expect(execute).toHaveBeenCalledTimes(MAX_TOOL_ROUNDS);
    expect(JSON.parse(String(fetcher.mock.lastCall?.[1]?.body)).tools).toBeUndefined();
    expect(await runCopilotLoop({ ...options, signal: AbortSignal.abort() })).toMatchObject({ ok: false, content: expect.stringContaining("timed out") });
  });
});

describe("Copilot proposal and confirmation barrier", () => {
  const changes = {
    dazzle_schedule_job: { propertyId: "property", jobType: "CLEANING", ...nextDay, notes: "sensitive-example" },
    dazzle_reassign_job: { jobId: "job", assigneeIds: ["cleaner-one", "cleaner-two"] },
    dazzle_reschedule_job: { jobId: "job", ...nextDay },
    dazzle_decide_work_order: { updateId: "update" },
  };

  it.each(Object.entries(changes))("routes %s to proposal only, with an audit record", async (tool, args) => {
    const runMutation = vi.fn(async (reference) => getFunctionName(reference).endsWith(":proposeToolInternal")
      ? { status: "PROPOSED_FOR_ADMIN_CONFIRMATION", pendingActionId, summary: "Proposed" } : undefined);
    const runQuery = vi.fn().mockResolvedValue(true);
    const ctx = { runMutation, runQuery } as unknown as ActionCtx;
    await expect(actionHandler(executeToolInternal)(ctx, { actorId, tool, args, source: "ops_copilot", proposal: proposalContext() }))
      .resolves.toMatchObject({ ok: true, result: { status: "PROPOSED_FOR_ADMIN_CONFIRMATION", pendingActionId } });
    expect(runMutation.mock.calls.map(([reference]) => getFunctionName(reference))).toEqual(["dazzleTools:proposeToolInternal", "dazzleTools:auditToolInternal"]);
  });

  it("blocks dispatch without proposal context or direct writes without a pending action", async () => {
    const runMutation = vi.fn().mockResolvedValue(undefined);
    const actionCtx = { runMutation, runQuery: vi.fn().mockResolvedValue(true) } as unknown as ActionCtx;
    const input = { actorId, source: "ops_copilot" as const, tool: "dazzle_schedule_job", args: changes.dazzle_schedule_job };
    await expect(actionHandler(executeToolInternal)(actionCtx, input)).resolves.toEqual({ ok: false, error: "A copilot write requires a proposal." });
    expect(runMutation.mock.calls.map(([reference]) => getFunctionName(reference))).toEqual(["dazzleTools:auditToolInternal"]);
    await expect(mutationHandler(writeToolInternal)({ db: { get: vi.fn().mockResolvedValue(actor) } } as unknown as MutationCtx, input))
      .rejects.toThrow("A copilot write requires admin confirmation.");
  });

  it("creates only a proposal, then confirms job creation and records redacted audit data", async () => {
    const records = new Map<string, unknown>([[actorId, actor], [threadId, { _id: threadId, adminUserId: actorId }],
      [messageId, { _id: messageId, threadId, role: "user" }], ["property", { _id: "property", name: "Test Beach", isActive: true, timezone: "America/Los_Angeles" }]]);
    const db = {
      get: vi.fn(async (id: string) => records.get(id) ?? null), normalizeId: vi.fn((_table, id) => id),
      query: vi.fn(() => ({ withIndex: () => ({ collect: async () => [] }) })),
      insert: vi.fn(async (table, row) => {
        if (table === "opsAgentPendingActions") { records.set(pendingActionId, { _id: pendingActionId, ...row }); return pendingActionId; }
        return "job";
      }), patch: vi.fn(async (id, patch) => records.set(id, { ...(records.get(id) as object), ...patch })),
    };
    const write = mutationHandler(writeToolInternal);
    const ctx = { db, auth: { getUserIdentity: async () => identity },
      runMutation: async (reference: unknown, args: unknown) => {
        expect(getFunctionName(reference as typeof internal.dazzleTools.writeToolInternal)).toBe("dazzleTools:writeToolInternal");
        return write(ctx, args as Parameters<typeof write>[1]);
      },
    } as unknown as MutationCtx;
    const args = { ...changes.dazzle_schedule_job, isBackToBack: true };
    await expect(mutationHandler(proposeToolInternal)(ctx, { actorId, source: "ops_copilot", tool: "dazzle_schedule_job", args,
      ...proposalContext() })).resolves.toMatchObject({ status: "PROPOSED_FOR_ADMIN_CONFIRMATION", pendingActionId });
    expect(db.insert.mock.calls.map(([table]) => table)).toEqual(["opsAgentPendingActions"]);
    expect(db.patch).not.toHaveBeenCalled();
    await expect(mutationHandler(confirmPendingAction)(ctx, { pendingActionId })).resolves.toMatchObject({ ok: true, status: "EXECUTED" });
    expect(db.insert).toHaveBeenCalledWith("jobs", expect.objectContaining({ isBackToBack: true, arrivalDeadline: Date.parse("2026-07-02T23:00:00Z") }));
    expect(db.insert).toHaveBeenCalledWith("jobEvents", expect.objectContaining({ eventType: "JOB_CREATED", actorId }));
    const audit = db.insert.mock.calls.find(([table]) => table === "mcpAuditLogs")?.[1];
    expect(audit).toMatchObject({ argsSummary: expect.stringContaining("notes"), outcome: "ok" });
    expect(JSON.stringify(audit)).not.toContain("sensitive-example");
    await expect(mutationHandler(confirmPendingAction)(ctx, { pendingActionId })).rejects.toThrow("already been resolved");
  });

  it("returns the unconfigured result without contacting a provider or tools", async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    const ctx = { auth: { getUserIdentity: async () => identity }, runQuery: vi.fn().mockResolvedValue(actor),
      runMutation: vi.fn().mockResolvedValue({ configured: false }), runAction: vi.fn() } as unknown as ActionCtx;
    await expect(actionHandler(sendMessage)(ctx, { threadId, content: "Overview" })).resolves.toEqual({ ok: false, configured: false,
      message: "Set ANTHROPIC_API_KEY or OPENAI_API_KEY on Convex to activate live AI responses." });
    expect(fetcher).not.toHaveBeenCalled();
    expect(ctx.runAction).not.toHaveBeenCalled();
  });

  it("wires sendMessage through the copilot dispatcher and saves an assistant message", async () => {
    vi.stubEnv("OPENAI_API_KEY", "mock");
    const call = { type: "function_call", call_id: "call_1", name: "dazzle_schedule_job", arguments: JSON.stringify(changes.dazzle_schedule_job) };
    vi.stubGlobal("fetch", vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ status: "completed", output: [call] }))
      .mockResolvedValueOnce(Response.json({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: "Awaiting approval." }] }] })));
    const assistantMessageId = "assistant" as Id<"opsAgentMessages">;
    const runMutation = vi.fn().mockResolvedValueOnce({ configured: true, provider: "openai", model: "gpt-4.1", history: [], messageId, createdAt: 0 })
      .mockResolvedValueOnce({ assistantMessageId, pendingActionIds: [pendingActionId] });
    const runAction = vi.fn().mockResolvedValue({ ok: true, result: { status: "PROPOSED_FOR_ADMIN_CONFIRMATION", pendingActionId } });
    const ctx = { auth: { getUserIdentity: async () => identity }, runQuery: vi.fn().mockResolvedValue(actor), runMutation, runAction } as unknown as ActionCtx;
    await expect(actionHandler(sendMessage)(ctx, { threadId, content: "Schedule a job" })).resolves.toMatchObject({
      ok: true, configured: true, content: "Awaiting approval.", assistantMessageId, pendingActionIds: [pendingActionId],
    });
    expect(getFunctionName(runAction.mock.calls[0][0])).toBe("dazzleTools:executeToolInternal");
    expect(runAction.mock.calls[0][1]).toMatchObject({ actorId, source: "ops_copilot", tool: call.name,
      proposal: { threadId, messageId, deadline: expect.any(Number) } });
    expect(runMutation.mock.calls.map(([reference]) => getFunctionName(reference))).toEqual([
      "opsCopilotQueries:beginTurnInternal", "opsCopilotQueries:finishTurnInternal",
    ]);
  });
});

describe("Operations dispatch safeguards", () => {
  it("requires an MCP opt-in before returning property access details and never sends them to the copilot", async () => {
    const property = { _id: "property", isActive: true, name: "Test Beach", accessInstructions: "door-code-example", entryMethod: "Keypad" };
    const db = { get: vi.fn().mockResolvedValue(actor), query: vi.fn(() => ({ withIndex: () => ({ collect: async () => [property] }) })) };
    const read = queryHandler(readToolInternal);
    const ctx = { db } as unknown as QueryCtx;
    const call = { actorId, tool: "dazzle_list_properties", args: {} };
    db.query.mockImplementation((table?: string) => ({ withIndex: () => ({ collect: async () => table === "properties" ? [property] : [] }) }));
    expect(JSON.stringify(await read(ctx, { ...call, source: "mcp" }))).not.toContain("door-code-example");
    await expect(read(ctx, { ...call, source: "mcp", args: { includeAccessDetails: true } })).resolves.toMatchObject([{ accessInstructions: "door-code-example" }]);
    await expect(read(ctx, { ...call, source: "ops_copilot", args: { includeAccessDetails: true } })).rejects.toThrow("not sent to AI providers");
  });

  it("reassigns an ordered multi-person crew and reschedules without losing it", async () => {
    const job = { _id: "job", propertyId: "property", status: "SCHEDULED", jobType: "CLEANING", ...nextDay };
    const property = { _id: "property", name: "Test Beach", isActive: true, timezone: "America/Los_Angeles" };
    const records = new Map<string, object>([[actorId, actor], [job._id, job], [property._id, property],
      ["cleaner-one", { _id: "cleaner-one", name: "First", role: "CLEANER", isActive: true }],
      ["cleaner-two", { _id: "cleaner-two", name: "Second", role: "CLEANER", isActive: true }],
      ["inspector", { _id: "inspector", name: "Inspector", role: "INSPECTOR", isActive: true }],
    ]);
    const db = { get: vi.fn(async (id: string) => records.get(id) ?? null), normalizeId: vi.fn((_table, id) => id),
      patch: vi.fn(async (id, patch) => records.set(id, { ...records.get(id), ...patch })), insert: vi.fn() };
    const ctx = { db } as unknown as MutationCtx;
    const write = mutationHandler(writeToolInternal);
    const input = { actorId, source: "mcp" as const, tool: "dazzle_reassign_job" };
    await expect(write(ctx, { ...input, args: { jobId: "job", assigneeIds: ["inspector"] } })).rejects.toThrow("active CLEANER");
    expect(db.patch).not.toHaveBeenCalled();
    await write(ctx, { ...input, args: { jobId: "job", assigneeIds: ["cleaner-two", "cleaner-one"] } });
    await write(ctx, { ...input, tool: "dazzle_reschedule_job", args: { jobId: "job", ...nextDay, isBackToBack: true } });
    expect(records.get("job")).toMatchObject({ ...nextDay, assigneeId: "cleaner-two", additionalAssigneeIds: ["cleaner-one"], isBackToBack: true });
    expect(db.insert).toHaveBeenCalledWith("jobEvents", expect.objectContaining({ eventType: "JOB_ASSIGNED" }));
    expect(db.insert).toHaveBeenCalledWith("jobEvents", expect.objectContaining({ eventType: "JOB_RESCHEDULED" }));
    records.set("job", { ...job, status: "CANCELLED" });
    await expect(write(ctx, { ...input, args: { jobId: "job", assigneeIds: [] } })).rejects.toThrow("Only open jobs can be edited");
  });
});
