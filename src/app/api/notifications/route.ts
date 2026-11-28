import { z } from "zod";

import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { getDb } from "@/lib/db/connection";
import { notificationPreferencesSchema } from "@/lib/notifications/events";
import {
  readNotifications,
  unreadNotificationCount,
} from "@/lib/notifications/store";
import {
  applyRateLimit,
  buildRateLimitKey,
} from "@/lib/security/route-controls";

const headers = { "Cache-Control": "private, no-store" };
const cursorSchema = z.object({
  createdAt: z.number().int().safe().nonnegative(),
  id: z.string().min(1).max(128),
});
const updateSchema = z.union([
  z.strictObject({ id: z.string().min(1).max(128), read: z.boolean() }),
  z.strictObject({ markAllRead: z.literal(true) }),
  z.strictObject({ preferences: notificationPreferencesSchema }),
]);

export async function GET(request: Request) {
  const session = await requireVerifiedSenderSession(request);
  if (session instanceof Response) return session;

  const userId = session.user.id;
  const limited = await applyRateLimit({
    category: "notifications_read",
    key: buildRateLimitKey(["notifications", userId]),
    limit: 120,
    request,
    userId,
    windowMs: 60_000,
  });
  if (limited) return limited;

  const search = new URL(request.url).searchParams;
  const rawCursor = search.get("cursor");
  let cursor = null;
  if (rawCursor !== null) {
    let value: unknown;
    try {
      value = JSON.parse(rawCursor);
    } catch {}
    const parsed = cursorSchema.safeParse(value);
    if (!parsed.success)
      return Response.json(
        { error: "Invalid notification cursor." },
        { status: 400, headers },
      );
    cursor = parsed.data;
  }

  const database = getDb();
  const [history, unread, stored] = await Promise.all([
    readNotifications(userId, cursor, database),
    unreadNotificationCount(userId, database),
    database.query<{ inApp: boolean; email: boolean }>(
      'SELECT in_app AS "inApp", email FROM notification_preferences WHERE user_id = $1',
      [userId],
    ),
  ]);
  return Response.json(
    {
      ...history,
      unread,
      preferences: stored.rows[0] ?? { inApp: true, email: true },
    },
    { headers },
  );
}

export async function PATCH(request: Request) {
  const session = await requireVerifiedSenderSession(request);
  if (session instanceof Response) return session;

  const userId = session.user.id;
  const limited = await applyRateLimit({
    category: "notifications_update",
    key: buildRateLimitKey(["notifications-update", userId]),
    limit: 60,
    request,
    userId,
    windowMs: 60_000,
  });
  if (limited) return limited;

  if (
    !request.headers.get("content-type")?.startsWith("application/json") ||
    request.headers.get("sec-fetch-site") === "cross-site"
  ) {
    return new Response(null, { status: 415, headers });
  }
  const parsed = updateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return Response.json(
      { error: "Invalid notification update." },
      { status: 400, headers },
    );

  const database = getDb();
  if ("preferences" in parsed.data) {
    await database.query(
      `
      INSERT INTO notification_preferences (user_id, in_app, email) VALUES ($1, $2, $3)
      ON CONFLICT (user_id) DO UPDATE SET in_app = excluded.in_app, email = excluded.email
    `,
      [userId, parsed.data.preferences.inApp, parsed.data.preferences.email],
    );
  } else if ("id" in parsed.data) {
    await database.query(
      `
      UPDATE notifications SET read_at = CASE WHEN $3 THEN coalesce(read_at, now()) ELSE NULL END
      WHERE user_id = $1 AND audit_event_id = $2
    `,
      [userId, parsed.data.id, parsed.data.read],
    );
  } else {
    await database.query(
      "UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL",
      [userId],
    );
  }
  await database.query("SELECT pg_notify('lawup_notifications', $1)", [userId]);
  return new Response(null, { status: 204, headers });
}
