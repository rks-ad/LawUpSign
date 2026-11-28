import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { Pool } from "pg";

import { withTransaction } from "../db/connection.ts";
import { openTestDatabase } from "../db/test-database.ts";
import { recordAuditEvent, verifyAuditChain } from "../services/audit.ts";
import type { EmailService } from "../services/email.ts";
import { drainNotificationDeliveries } from "./delivery.ts";
import { recordResendFailure } from "./provider-events.ts";
import {
  readNotificationPolicy,
  readNotifications,
  unreadNotificationCount,
} from "./store.ts";

let database: Pool;
const owner = randomUUID();
const otherUser = randomUUID();
const envelope = randomUUID();
const recipient = `${owner}@example.test`;

before(async () => {
  database = await openTestDatabase();
  await database.query(
    `
    INSERT INTO "user" (id, email, name, "emailVerified")
    VALUES ($1, $2, 'Sender', true), ($3, $4, 'Other', true)
  `,
    [owner, recipient, otherUser, `${otherUser}@example.test`],
  );
  await database.query(
    `
    INSERT INTO envelopes (id, user_id, title, status, source_pdf_key, source_pdf_filename,
      source_pdf_size_bytes, page_count, source_pdf_hash)
    VALUES ($1, $2, 'Private envelope', 'sent', 'source.pdf', 'source.pdf', 1, 1, repeat('a', 64))
  `,
    [envelope, owner],
  );
});

after(async () => {
  if (!database) return;
  await database.query('DELETE FROM "user" WHERE id = ANY($1)', [
    [owner, otherUser],
  ]);
  await database.end();
});

test("projects only committed, permitted events and preserves the audit chain", async () => {
  const policy = await readNotificationPolicy(database);
  await assert.rejects(
    withTransaction(async (tx) => {
      await recordAuditEvent(
        { actorType: "signer", envelopeId: envelope, event: "viewed" },
        tx,
      );
      throw new Error("rolled back");
    }, database),
    /rolled back/,
  );

  await database.query(
    "UPDATE envelopes SET notification_events = '{document_viewed}' WHERE id = $1",
    [envelope],
  );
  await recordAuditEvent(
    { actorType: "signer", envelopeId: envelope, event: "viewed" },
    database,
  );
  await recordAuditEvent(
    { actorType: "signer", envelopeId: envelope, event: "document_viewed" },
    database,
  );
  assert.ok(policy.inAppEvents.includes("document_viewed"));
  assert.deepEqual(
    (await readNotifications(owner, null, database)).items.map(
      (item) => item.event,
    ),
    ["document_viewed"],
  );
  assert.deepEqual(
    (await readNotifications(otherUser, null, database)).items,
    [],
  );
  assert.equal(await unreadNotificationCount(owner, database), 1);
  assert.deepEqual(await verifyAuditChain(envelope, database), {
    ok: true,
    chainedEvents: 2,
  });
});

test("deduplicates a provider failure and respects independent channel preferences", async () => {
  const policy = await readNotificationPolicy(database);
  const messageId = randomUUID();

  await withTransaction(async (tx) => {
    await tx.query(
      "UPDATE envelopes SET notification_events = NULL WHERE id = $1",
      [envelope],
    );
    await tx.query(
      "UPDATE notification_policy SET email_events = '{email_failed}'",
    );
    await tx.query(
      "INSERT INTO notification_preferences VALUES ($1, false, true)",
      [owner],
    );
    await recordAuditEvent(
      {
        actorType: "system",
        envelopeId: envelope,
        event: "email_sent",
        metadata: { messageId, template: "signing_invitation" },
      },
      tx,
    );
  }, database);

  try {
    await Promise.all([
      recordResendFailure(
        { messageId, eventId: "delivery-1", event: "email.bounced" },
        database,
      ),
      recordResendFailure(
        { messageId, eventId: "delivery-2", event: "email.bounced" },
        database,
      ),
    ]);
    const rows = await database.query<{ id: string }>(
      "SELECT id FROM audit_events WHERE envelope_id = $1 AND event = 'email_failed'",
      [envelope],
    );
    assert.equal(rows.rowCount, 1);
    assert.equal(await unreadNotificationCount(owner, database), 1);

    const deliveryId = rows.rows[0].id;
    const calls: string[] = [];
    const email: EmailService = {
      async send(message, options) {
        assert.equal(message.to, recipient);
        calls.push(options?.idempotencyKey ?? "");
        if (calls.length === 1) throw new Error("Temporary failure");
        return {
          accepted: [recipient],
          rejected: [],
          messageId: "sender-alert",
        };
      },
      async sendBatch() {
        throw new Error("Unexpected batch");
      },
    };
    const drain = () =>
      drainNotificationDeliveries(database, email, "https://sign.example.test");
    assert.deepEqual(await drain(), { sent: 0, deferred: 1 });
    assert.deepEqual(await drain(), { sent: 0, deferred: 0 });
    await database.query(
      "UPDATE notification_deliveries SET due_at = now() WHERE audit_event_id = $1",
      [deliveryId],
    );
    const results = await Promise.all([drain(), drain()]);
    assert.equal(
      results.reduce((total, result) => total + result.sent, 0),
      1,
    );
    assert.deepEqual(calls, [
      `envelope-activity:${deliveryId}`,
      `envelope-activity:${deliveryId}`,
    ]);
    await recordResendFailure(
      {
        messageId: "sender-alert",
        eventId: "delivery-3",
        event: "email.failed",
      },
      database,
    );
    assert.equal(
      (
        await database.query(
          "SELECT status FROM notification_deliveries WHERE audit_event_id = $1",
          [deliveryId],
        )
      ).rows[0].status,
      "failed",
    );
    assert.deepEqual(await verifyAuditChain(envelope, database), {
      ok: true,
      chainedEvents: 4,
    });
  } finally {
    await database.query("UPDATE notification_policy SET email_events = $1", [
      policy.emailEvents,
    ]);
  }
});
