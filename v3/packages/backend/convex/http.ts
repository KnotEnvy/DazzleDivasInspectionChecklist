import { httpRouter } from "convex/server";
import { auth } from "./auth";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { htmlToText } from "./lib/privateEmailImap";
import { retrieveResendEmail, verifyResendWebhook } from "./lib/resendService";
import { extractPrivateEmailSender, preparePrivateEmailWorkOrder } from "./workOrderUpdates";

const http = httpRouter();

auth.addHttpRoutes(http);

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

