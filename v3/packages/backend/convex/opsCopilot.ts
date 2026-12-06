"use node";

import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action } from "./_generated/server";
import { activeAdminId } from "./lib/dazzleAccess";
import { runCopilotLoop, TURN_TIMEOUT_MS, type ToolSummary } from "./lib/opsCopilotLoop";
import { providerKey, type OpsProvider } from "./lib/opsCopilotProviders";

const NOT_CONFIGURED = { ok: false as const, configured: false as const,
  message: "Set ANTHROPIC_API_KEY or OPENAI_API_KEY on Convex to activate live AI responses." };

type SendMessageResult = typeof NOT_CONFIGURED | {
  ok: boolean; configured: true; content: string; message: string; provider: OpsProvider; model: string;
  assistantMessageId: Id<"opsAgentMessages">; pendingActionIds: Id<"opsAgentPendingActions">[]; toolCallsSummary: ToolSummary[];
};

export const sendMessage = action({
  args: { threadId: v.id("opsAgentThreads"), content: v.string(),
    provider: v.optional(v.union(v.literal("anthropic"), v.literal("openai"))), model: v.optional(v.string()) },
  handler: async (ctx, { threadId, content, provider, model }): Promise<SendMessageResult> => {
    const actorId = await activeAdminId(ctx);
    const text = content.trim();
    if (!text || text.length > 8_000) throw new ConvexError("Enter a message of 1–8,000 characters.");
    const turn = await ctx.runMutation(internal.opsCopilotQueries.beginTurnInternal, { actorId, threadId, content: text, provider, model });
    if (!turn.configured) return NOT_CONFIGURED;
    const apiKey = providerKey(turn.provider);
    if (!apiKey) return NOT_CONFIGURED;

    const turnIds = { threadId, messageId: turn.messageId, pendingSince: turn.createdAt };
    const proposal = { ...turnIds, deadline: Date.now() + TURN_TIMEOUT_MS };
    const result = await runCopilotLoop({
      provider: turn.provider, model: turn.model, apiKey,
      history: [...turn.history, { role: "user", content: text }], signal: AbortSignal.timeout(TURN_TIMEOUT_MS),
      execute: ({ name, args }) => ctx.runAction(internal.dazzleTools.executeToolInternal, {
        actorId, source: "ops_copilot", tool: name, args: args ?? null, proposal,
      }),
    });
    const saved = await ctx.runMutation(internal.opsCopilotQueries.finishTurnInternal, {
      actorId, ...turnIds, provider: turn.provider, model: result.model, content: result.content, toolCallsSummary: result.toolCallsSummary,
    });
    return { ...saved, ...result, configured: true, provider: turn.provider, message: result.content };
  },
});
