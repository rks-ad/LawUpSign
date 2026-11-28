import { requireAdminSession } from "@/lib/auth/admin";
import { withTransaction } from "@/lib/db/connection";
import { notificationPolicySchema } from "@/lib/notifications/events";
import { readNotificationPolicy } from "@/lib/notifications/store";
import {
  getClientIpAddress,
  getRequestUserAgent,
} from "@/lib/security/request";
import {
  applyRateLimit,
  buildRateLimitKey,
} from "@/lib/security/route-controls";
import { recordSystemAuditEvent } from "@/lib/services/system-audit";

const headers = { "Cache-Control": "private, no-store" };

export async function PUT(request: Request) {
  const session = await requireAdminSession(request);
  if (session instanceof Response) return session;

  const userId = session.user.id;
  const limited = await applyRateLimit({
    category: "notification_policy_update",
    key: buildRateLimitKey(["notification-policy", userId]),
    limit: 30,
    request,
    userId,
    windowMs: 600_000,
  });
  if (limited) return limited;

  if (
    !request.headers.get("content-type")?.startsWith("application/json") ||
    request.headers.get("sec-fetch-site") === "cross-site"
  ) {
    return new Response(null, { status: 415, headers });
  }
  const parsed = notificationPolicySchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success)
    return Response.json(
      { error: "Invalid notification policy." },
      { status: 400, headers },
    );

  const policy = parsed.data;
  await withTransaction(async (tx) => {
    await tx.query("SELECT id FROM notification_policy WHERE id FOR UPDATE");
    const before = await readNotificationPolicy(tx);
    await tx.query(
      `
      UPDATE notification_policy SET in_app_events = $1, email_events = $2, allow_envelope_choices = $3 WHERE id
    `,
      [policy.inAppEvents, policy.emailEvents, policy.allowEnvelopeChoices],
    );
    await recordSystemAuditEvent(
      {
        actorEmail: session.user.email,
        actorUserId: userId,
        event: "settings_changed",
        ipAddress: getClientIpAddress(request.headers),
        userAgent: getRequestUserAgent(request.headers),
        metadata: {
          changes: { notificationPolicy: { before, after: policy } },
        },
      },
      tx,
    );
  });
  return Response.json({ policy }, { headers });
}
