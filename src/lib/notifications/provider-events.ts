import { Resend } from "resend";

import {
  getDb,
  queryOne,
  withTransaction,
  type DbPool,
} from "../db/connection.ts";
import { lockEnvelopeAuditChain, recordAuditEvent } from "../services/audit.ts";

export function verifyResendNotification(
  payload: string,
  headers: { id: string; timestamp: string; signature: string },
  webhookSecret: string,
) {
  // Verification is entirely local. The constructor's API key is unused.
  return new Resend("webhook-verification").webhooks.verify({
    payload,
    headers,
    webhookSecret,
  });
}

export async function recordResendFailure(
  input: { messageId: string; eventId: string; event: string },
  database: DbPool = getDb(),
) {
  return withTransaction(async (tx) => {
    const original = await queryOne<{ id: string; envelopeId: string }>(
      tx,
      `
      SELECT id, envelope_id AS "envelopeId" FROM audit_events
      WHERE event = 'email_sent' AND metadata->>'messageId' = $1
    `,
      [input.messageId],
    );

    if (!original) {
      // Alert-email failures are tracked on the delivery, avoiding a loop
      // where a failed failure alert generates another email.
      const update = await tx.query(
        `
        UPDATE notification_deliveries SET status = 'failed'
        WHERE provider_message_id = $1 AND status IN ('sent', 'failed')
      `,
        [input.messageId],
      );
      return Boolean(update.rowCount);
    }

    await lockEnvelopeAuditChain(original.envelopeId, tx);
    const inserted = await tx.query(
      `
      INSERT INTO notification_provider_events (id, audit_event_id, event)
      SELECT $1, id, $3 FROM audit_events WHERE id = $2 ON CONFLICT DO NOTHING
    `,
      [input.eventId, original.id, input.event],
    );
    if (inserted.rowCount) {
      await recordAuditEvent(
        {
          actorType: "system",
          envelopeId: original.envelopeId,
          event: "email_failed",
          metadata: {
            originalAuditEventId: original.id,
            providerEvent: input.event,
          },
        },
        tx,
      );
    }

    return true;
  }, database);
}
