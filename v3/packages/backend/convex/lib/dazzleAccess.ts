import { getAuthUserId } from "@convex-dev/auth/server";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { ActionCtx, QueryCtx } from "../_generated/server";
import { ConvexError } from "convex/values";

export async function assertActiveAdmin(ctx: QueryCtx, actorId: Id<"users">) {
  const actor = await ctx.db.get(actorId);
  if (!actor?.isActive || actor.role !== "ADMIN") throw new ConvexError("Active admin access required.");
  return actor;
}

export async function activeAdminId(ctx: ActionCtx): Promise<Id<"users">> {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new ConvexError("Not authenticated.");
  const actor = await ctx.runQuery(internal.users.getByIdInternal, { userId });
  if (!actor) throw new ConvexError("User not found.");
  if (!actor.isActive) throw new ConvexError("Account is deactivated.");
  if (actor.role !== "ADMIN") throw new ConvexError("Admin access required.");
  return userId;
}
