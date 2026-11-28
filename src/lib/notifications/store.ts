import { getDb, queryOne, type DbExecutor } from "../db/connection.ts";
import type { NotificationEvent, NotificationPolicy } from "./events.ts";

export async function readNotificationPolicy(
  database: DbExecutor = getDb(),
  lock = false,
) {
  const policy = await queryOne<NotificationPolicy>(
    database,
    `
    SELECT in_app_events AS "inAppEvents", email_events AS "emailEvents",
      allow_envelope_choices AS "allowEnvelopeChoices"
    FROM notification_policy WHERE id ${lock ? "FOR SHARE" : ""}
  `,
  );
  if (!policy) throw new Error("Notification policy is missing.");
  return policy;
}

export async function readNotifications(
  userId: string,
  cursor: { createdAt: number; id: string } | null,
  database: DbExecutor = getDb(),
) {
  const result = await database.query<{
    id: string;
    event: NotificationEvent;
    envelopeId: string;
    title: string;
    createdAt: number;
    read: boolean;
  }>(
    `
    SELECT n.audit_event_id AS id, n.event, n.envelope_id AS "envelopeId",
      e.title, n.created_at AS "createdAt", n.read_at IS NOT NULL AS read
    FROM notifications n JOIN envelopes e ON e.id = n.envelope_id AND e.user_id = n.user_id
    WHERE n.user_id = $1
      AND ($2::bigint IS NULL OR (n.created_at, n.audit_event_id) < ($2::bigint, $3::text))
    ORDER BY n.created_at DESC, n.audit_event_id DESC LIMIT 21
  `,
    [userId, cursor?.createdAt ?? null, cursor?.id ?? null],
  );
  const items = result.rows.slice(0, 20);
  const last = items.at(-1);
  return {
    items,
    next:
      result.rows.length > 20 && last
        ? { createdAt: last.createdAt, id: last.id }
        : null,
  };
}

export async function unreadNotificationCount(
  userId: string,
  database: DbExecutor = getDb(),
) {
  const row = await queryOne<{ count: number }>(
    database,
    `
    SELECT count(*) FROM notifications n
    JOIN envelopes e ON e.id = n.envelope_id AND e.user_id = n.user_id
    WHERE n.user_id = $1 AND n.read_at IS NULL
  `,
    [userId],
  );
  return row?.count ?? 0;
}
