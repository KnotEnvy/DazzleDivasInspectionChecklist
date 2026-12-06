import { httpRouter } from "convex/server";
import { auth } from "./auth";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { htmlToText } from "./lib/privateEmailImap";
import { retrieveResendEmail, verifyResendWebhook } from "./lib/resendService";
import { extractPrivateEmailSender, preparePrivateEmailWorkOrder } from "./workOrderUpdates";
import { DAZZLE_TOOLS } from "@dazzle/shared";
import { verifyBearerToken } from "./lib/mcpGatewayAuth";
import type { ActionCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";

const http = httpRouter();

auth.addHttpRoutes(http);

function mcpResponse(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

async function authenticatedMcpActor(ctx: ActionCtx, request: Request): Promise<Id<"users"> | Response> {
  const key = process.env.DAZZLE_MCP_API_KEY?.trim();
  if (!key) return mcpResponse({ ok: false, error: "DAZZLE_MCP_API_KEY is not configured on this deployment." }, 503);
  if (!await verifyBearerToken(request.headers.get("Authorization"), key)) {
    return mcpResponse({ ok: false, error: "Unauthorized." }, 401);
  }
  const email = (request.headers.get("X-Dazzle-Actor-Email")?.trim() || process.env.DAZZLE_MCP_ACTOR_EMAIL?.trim())?.toLowerCase();
  const actorId = await ctx.runQuery(internal.users.getActiveIntakeAdmin, email ? { email } : {});
  return actorId ?? mcpResponse({ ok: false, error: "An active admin actor is required." }, 403);
}

function mcpHandler(handler: (ctx: ActionCtx, request: Request, actorId: Id<"users">) => Response | Promise<Response>) {
  return httpAction(async (ctx, request) => {
    try {
      const actor = await authenticatedMcpActor(ctx, request);
      return typeof actor === "string" ? await handler(ctx, request, actor) : actor;
    } catch {
      return mcpResponse({ ok: false, error: "The Dazzle gateway could not complete the request." }, 500);
    }
  });
}

http.route({ path: "/api/mcp/health", method: "GET", handler: mcpHandler(() => mcpResponse({ ok: true })) });
http.route({ path: "/api/mcp/tools", method: "GET", handler: mcpHandler(() => mcpResponse({ ok: true, tools: DAZZLE_TOOLS })) });
http.route({
  path: "/api/mcp/call", method: "POST",
  handler: mcpHandler(async (ctx, request, actorId) => {
    const text = await request.text();
    if (text.length > 32_000) return mcpResponse({ ok: false, error: "Tool request is too large." }, 413);
    let body;
    try { body = JSON.parse(text); } catch { return mcpResponse({ ok: false, error: "Invalid JSON." }, 400); }
    if (!body || typeof body.tool !== "string" || body.tool.length > 128 || !Object.hasOwn(body, "args")) {
      return mcpResponse({ ok: false, error: "Expected { tool, args }." }, 400);
    }
    const result = await ctx.runAction(internal.dazzleTools.executeToolInternal, { actorId, tool: body.tool, args: body.args, source: "mcp" });
    return mcpResponse(result, result.ok ? 200 : 400);
  }),
});

function inboundField(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

http.route({
  path: "/webhooks/resend",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const secret = process.env.RESEND_WEBHOOK_SECRET?.trim();
    if (!secret) return Response.json({ ok: false }, { status: 503 });
    const rawBody = await request.text();
    if (rawBody.length > 1_000_000) return Response.json({ ok: false }, { status: 413 });
    if (!await verifyResendWebhook(rawBody, request.headers, secret)) {
      return Response.json({ ok: false }, { status: 401 });
    }

    let event;
    try { event = JSON.parse(rawBody); } catch { return Response.json({ ok: false }, { status: 400 }); }
    if (!event || typeof event.type !== "string") return Response.json({ ok: false }, { status: 400 });
    if (event.type !== "email.received") return Response.json({ ok: true });
    const data = event.data;
    if (!data || typeof data !== "object") return Response.json({ ok: false }, { status: 400 });

    const emailId = inboundField(data.email_id);
    let subject = inboundField(data.subject);
    let body = inboundField(data.text) || htmlToText(inboundField(data.html));
    let messageId = inboundField(data.message_id);
    let from = inboundField(data.from);
    if (!body && emailId) {
      try {
        const email = await retrieveResendEmail(emailId);
        subject ||= inboundField(email.subject);
        body = inboundField(email.text) || htmlToText(inboundField(email.html));
        messageId ||= inboundField(email.message_id);
        from ||= inboundField(email.from);
      } catch {
        return Response.json({ ok: false }, { status: 503 });
      }
    }
    const message = preparePrivateEmailWorkOrder(subject, body);
    if (!message) return Response.json({ ok: true });
    const actorId = await ctx.runQuery(internal.users.getActiveIntakeAdmin, {});
    if (!actorId) return Response.json({ ok: false }, { status: 503 });
    await ctx.runMutation(internal.workOrderUpdates.recordRequestInternal, {
      actorId, mailboxId: "private-email", deliveryId: messageId || `resend-${emailId || request.headers.get("svix-id")}`, message,
      senderEmail: extractPrivateEmailSender(from),
    });
    return Response.json({ ok: true });
  }),
});

export default http;

