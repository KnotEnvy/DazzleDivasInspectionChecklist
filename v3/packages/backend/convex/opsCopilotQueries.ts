import { getDazzleTool } from "@dazzle/shared";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type QueryCtx } from "./_generated/server";
import { auditTool, sanitizedToolError } from "./dazzleTools";
import { assertActiveAdmin } from "./lib/dazzleAccess";
import { defaultModel, readProviderStatus, validModel } from "./lib/opsCopilotProviders";
import { requireAdmin } from "./lib/permissions";

const providerValidator = v.union(v.literal("anthropic"), v.literal("openai"));
const toolSummary = v.object({ toolName: v.string(), status: v.string(), detail: v.string() });

async function ownedThread(ctx: QueryCtx, adminUserId: Id<"users">, threadId: Id<"opsAgentThreads">) {
  const thread = await ctx.db.get(threadId);
  if (!thread || thread.adminUserId !== adminUserId) throw new ConvexError("Copilot thread not found.");
  return thread;
}

async function pendingForAdmin(ctx: QueryCtx, adminUserId: Id<"users">, pendingActionId: Id<"opsAgentPendingActions">) {
  const pending = await ctx.db.get(pendingActionId);
  if (!pending || pending.adminUserId !== adminUserId) throw new ConvexError("Pending action not found.");
  await ownedThread(ctx, adminUserId, pending.threadId);
  if (pending.status !== "PENDING") throw new ConvexError("This action has already been resolved.");
  return pending;
}

export const providerStatus = query({
  args: {},
  handler: async (ctx) => { await requireAdmin(ctx); return readProviderStatus(); },
});

export const listThreads = query({
  args: {},
  handler: async (ctx) => {
    const admin = await requireAdmin(ctx);
    return ctx.db.query("opsAgentThreads").withIndex("by_admin_updated", (index) => index.eq("adminUserId", admin._id)).order("desc").take(100);
  },
});

export const getThread = query({
  args: { threadId: v.id("opsAgentThreads") },
  handler: async (ctx, { threadId }) => {
    const admin = await requireAdmin(ctx);
    const thread = await ownedThread(ctx, admin._id, threadId);
    const [messages, pendingActions] = await Promise.all([
      ctx.db.query("opsAgentMessages").withIndex("by_thread_created", (index) => index.eq("threadId", threadId)).collect(),
      ctx.db.query("opsAgentPendingActions").withIndex("by_thread", (index) => index.eq("threadId", threadId)).collect(),
    ]);
    return { thread, messages, pendingActions };
  },
});

export const createThread = mutation({
  args: { title: v.optional(v.string()), provider: providerValidator, model: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);
    const model = args.model?.trim() || defaultModel(args.provider);
    if (!validModel(args.provider, model)) throw new ConvexError("Invalid model for this provider.");
    const now = Date.now();
    return ctx.db.insert("opsAgentThreads", { adminUserId: admin._id, provider: args.provider, model,
      title: args.title?.trim().slice(0, 120) || "New operations thread", createdAt: now, updatedAt: now });
  },
});

export const deleteThread = mutation({
  args: { threadId: v.id("opsAgentThreads") },
  handler: async (ctx, { threadId }) => {
    const admin = await requireAdmin(ctx);
    await ownedThread(ctx, admin._id, threadId);
    const [messages, actions] = await Promise.all([
      ctx.db.query("opsAgentMessages").withIndex("by_thread_created", (index) => index.eq("threadId", threadId)).collect(),
      ctx.db.query("opsAgentPendingActions").withIndex("by_thread", (index) => index.eq("threadId", threadId)).collect(),
    ]);
    await Promise.all([...messages, ...actions].map(({ _id }) => ctx.db.delete(_id)));
    await ctx.db.delete(threadId);
    return { ok: true };
  },
});

export const confirmPendingAction = mutation({
  args: { pendingActionId: v.id("opsAgentPendingActions") },
  handler: async (ctx, { pendingActionId }): Promise<{ ok: boolean; status: "EXECUTED" | "FAILED"; resultSummary: string }> => {
    const admin = await requireAdmin(ctx);
    const pending = await pendingForAdmin(ctx, admin._id, pendingActionId);
    const startedAt = Date.now();
    let status: "EXECUTED" | "FAILED" = "FAILED";
    let resultSummary: string;
    let args: unknown;
    try {
      if (!getDazzleTool(pending.toolName)?.isMutating) throw new ConvexError("The proposed tool is no longer available.");
      args = JSON.parse(pending.argsJson);
      const result = await ctx.runMutation(internal.dazzleTools.writeToolInternal, {
        actorId: admin._id, source: "ops_copilot", tool: pending.toolName, args, pendingActionId,
      });
      if (result.state !== "stale") status = "EXECUTED";
      resultSummary = result.state === "stale" ? result.summary : result.jobId ? `Job ${result.jobId} updated successfully.` : "Work-order decision applied.";
    } catch (error) {
      resultSummary = sanitizedToolError(error);
    }
    await ctx.db.patch(pendingActionId, { status, resultSummary, resolvedAt: Date.now(), resolvedById: admin._id });
    await auditTool(ctx, { actorId: admin._id, tool: pending.toolName, args, source: "ops_copilot", startedAt,
      outcome: status === "EXECUTED" ? "ok" : "error", errorMessage: status === "FAILED" ? resultSummary : undefined });
    return { ok: status === "EXECUTED", status, resultSummary };
  },
});

export const rejectPendingAction = mutation({
  args: { pendingActionId: v.id("opsAgentPendingActions") },
  handler: async (ctx, { pendingActionId }) => {
    const admin = await requireAdmin(ctx);
    await pendingForAdmin(ctx, admin._id, pendingActionId);
    await ctx.db.patch(pendingActionId, { status: "REJECTED", resolvedAt: Date.now(), resolvedById: admin._id });
    return { ok: true, status: "REJECTED" as const };
  },
});

export const beginTurnInternal = internalMutation({
  args: { actorId: v.id("users"), threadId: v.id("opsAgentThreads"), content: v.string(), provider: v.optional(providerValidator), model: v.optional(v.string()) },
  handler: async (ctx, { actorId, threadId, content, provider: requestedProvider, model: requestedModel }) => {
    await assertActiveAdmin(ctx, actorId);
    const thread = await ownedThread(ctx, actorId, threadId);
    const provider = requestedProvider ?? thread.provider;
    const model = requestedModel?.trim() || (provider === thread.provider ? thread.model : defaultModel(provider));
    if (!validModel(provider, model)) throw new ConvexError("Invalid model for this provider.");
    if (!readProviderStatus()[provider].configured) return { configured: false as const };
    const history = await ctx.db.query("opsAgentMessages").withIndex("by_thread_created", (index) => index.eq("threadId", threadId)).order("desc").take(20);
    const createdAt = Date.now();
    const messageId = await ctx.db.insert("opsAgentMessages", { threadId, role: "user", content, createdAt });
    await ctx.db.patch(threadId, { provider, model, updatedAt: createdAt,
      ...(thread.title === "New operations thread" ? { title: content.slice(0, 80) } : {}) });
    return { configured: true as const, provider, model, messageId, createdAt,
      history: history.reverse().map(({ role, content }) => ({ role, content })) };
  },
});

export const finishTurnInternal = internalMutation({
  args: { actorId: v.id("users"), threadId: v.id("opsAgentThreads"), messageId: v.id("opsAgentMessages"),
    pendingSince: v.number(), provider: providerValidator, model: v.string(), content: v.string(), toolCallsSummary: v.array(toolSummary) },
  handler: async (ctx, { actorId, threadId, messageId, pendingSince, provider, model, content, toolCallsSummary }) => {
    await assertActiveAdmin(ctx, actorId);
    await ownedThread(ctx, actorId, threadId);
    const message = await ctx.db.get(messageId);
    if (message?.threadId !== threadId || message.role !== "user") throw new ConvexError("Copilot message not found.");
    const createdAt = Date.now();
    const assistantMessageId = await ctx.db.insert("opsAgentMessages", {
      threadId, role: "assistant", content, provider, model, toolCallsSummary, createdAt,
    });
    const pending = await ctx.db.query("opsAgentPendingActions").withIndex("by_thread", (index) => index.eq("threadId", threadId).gte("createdAt", pendingSince)).collect();
    const turnActions = pending.filter((row) => row.messageId === messageId);
    await Promise.all(turnActions.map((row) => ctx.db.patch(row._id, { messageId: assistantMessageId })));
    await ctx.db.patch(threadId, { updatedAt: createdAt });
    return { assistantMessageId, pendingActionIds: turnActions.map((row) => row._id) };
  },
});
