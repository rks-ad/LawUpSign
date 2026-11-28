import {
  recordResendFailure,
  verifyResendNotification,
} from "@/lib/notifications/provider-events";
import { readEnv } from "@/lib/utils/env";
import { readLimitedBody } from "@/lib/utils/limited-body";

export const runtime = "nodejs";

const maximumBodyBytes = 64 * 1024;

export async function POST(request: Request) {
  const secret = readEnv(process.env, "RESEND_WEBHOOK_SECRET");
  if (!secret) return new Response(null, { status: 404 });

  const id =
    request.headers.get("svix-id") ?? request.headers.get("webhook-id");
  const timestamp =
    request.headers.get("svix-timestamp") ??
    request.headers.get("webhook-timestamp");
  const signature =
    request.headers.get("svix-signature") ??
    request.headers.get("webhook-signature");
  if (!id || id.length > 256 || !timestamp || !signature || !request.body) {
    return new Response(null, { status: 400 });
  }

  let event;
  try {
    const body = await readLimitedBody(request, maximumBodyBytes);
    if (!body) return new Response(null, { status: 413 });
    const payload = new TextDecoder("utf-8", { fatal: true }).decode(body);
    event = verifyResendNotification(
      payload,
      { id, timestamp, signature },
      secret,
    );
  } catch {
    return new Response(null, { status: 400 });
  }

  if (
    !event ||
    (event.type !== "email.bounced" &&
      event.type !== "email.failed" &&
      event.type !== "email.suppressed")
  ) {
    return new Response(null, { status: 204 });
  }
  if (
    !event.data ||
    typeof event.data.email_id !== "string" ||
    event.data.email_id.length === 0 ||
    event.data.email_id.length > 128
  ) {
    return new Response(null, { status: 400 });
  }

  const known = await recordResendFailure({
    messageId: event.data.email_id,
    eventId: id,
    event: event.type,
  });
  if (
    !known &&
    typeof event.data.tags?.category === "string" &&
    [
      "signing_invitation",
      "signing_code",
      "manual_nudge",
      "automatic_reminder",
      "completion_notification",
      "decline_notification",
      "envelope_activity",
      "void_notification",
    ].includes(event.data.tags.category)
  ) {
    // Resend may report a failure before the send response has been written.
    return new Response(null, { status: 503 });
  }
  return new Response(null, { status: 204 });
}
