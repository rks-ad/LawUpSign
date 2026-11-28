import { randomUUID } from "node:crypto";
import { waitUntil } from "@vercel/functions";

import { getDb, type DbExecutor } from "../db/connection.ts";
import {
  createLazyEmailService,
  type EmailService,
} from "../services/email.ts";
import { resolveAppUrl } from "../utils/env.ts";
import { notificationLabels, type NotificationEvent } from "./events.ts";

type Delivery = {
  id: string;
  event: NotificationEvent;
  recipient: string;
  attempts: number;
};

export async function drainNotificationDeliveries(
  database: DbExecutor = getDb(),
  email: EmailService = createLazyEmailService(),
  appUrl = resolveAppUrl(),
) {
  if (!appUrl) return { sent: 0, deferred: 0 };
  const lease = randomUUID();
  // Never reuse a Resend idempotency key after its 24-hour validity period.
  await database.query(`
    UPDATE notification_deliveries SET status = 'failed', lease_id = NULL
    WHERE status = 'pending' AND due_at <= now()
      AND (attempts >= 6 OR created_at <= now() - interval '23 hours')
  `);
  await database.query(`
    UPDATE notification_deliveries d SET status = 'skipped', lease_id = NULL
    FROM notification_policy p, "user" a
    WHERE d.status = 'pending' AND d.due_at <= now() AND p.id AND a.id = d.user_id
      AND (NOT(d.event = ANY(p.email_events)) OR NOT a."emailVerified"
        OR a.email <> d.recipient_email OR NOT coalesce(
          (SELECT email FROM notification_preferences u WHERE u.user_id = d.user_id), true))
  `);
  const deliveries = await database.query<Delivery>(
    `
    WITH ready AS (
      SELECT audit_event_id FROM notification_deliveries
      WHERE status = 'pending' AND due_at <= now()
      ORDER BY due_at, audit_event_id LIMIT 8 FOR UPDATE SKIP LOCKED
    )
    UPDATE notification_deliveries d
    SET attempts = attempts + 1, due_at = now() + interval '10 minutes', lease_id = $1
    FROM ready WHERE d.audit_event_id = ready.audit_event_id
    RETURNING d.audit_event_id AS id, d.event, d.recipient_email AS recipient, d.attempts
  `,
    [lease],
  );

  let sent = 0;
  let deferred = 0;
  const activityUrl = new URL("/dashboard", appUrl).toString();
  for (const delivery of deliveries.rows) {
    let messageId: string | undefined;
    try {
      const result = await email.send(
        {
          action: { label: "View activity", url: activityUrl },
          to: delivery.recipient,
          subject: notificationLabels[delivery.event],
          textBody: `${notificationLabels[delivery.event]}.\n\nView your activity in LawUp eSign:\n${activityUrl}`,
          template: "envelope_activity",
        },
        { idempotencyKey: `envelope-activity:${delivery.id}` },
      );
      if (result.rejected.length || !result.accepted.length)
        throw new Error("Notification declined by email provider.");
      messageId = result.messageId;
    } catch {
      await database.query(
        `
        UPDATE notification_deliveries SET status = CASE WHEN attempts >= 6 THEN 'failed' ELSE 'pending' END,
          lease_id = NULL, due_at = now() + ($3::integer * interval '1 minute')
        WHERE audit_event_id = $1 AND lease_id = $2
      `,
        [delivery.id, lease, 2 ** delivery.attempts],
      );
      deferred += 1;
      continue;
    }

    await database.query(
      `
      UPDATE notification_deliveries SET status = 'sent', lease_id = NULL, provider_message_id = $3
      WHERE audit_event_id = $1 AND lease_id = $2
    `,
      [delivery.id, lease, messageId ?? null],
    );
    sent += 1;
  }
  return { sent, deferred };
}

let draining = false;

export function scheduleNotificationDeliveries(database: DbExecutor) {
  if (draining) return;
  draining = true;
  waitUntil(
    (async () => {
      try {
        const enabled = await database.query(
          "SELECT id FROM notification_policy WHERE cardinality(email_events) > 0",
        );
        if (enabled.rowCount) await drainNotificationDeliveries(database);
      } catch (error) {
        console.error("[notifications] Delivery drain failed.", error);
      } finally {
        draining = false;
      }
    })(),
  );
}
