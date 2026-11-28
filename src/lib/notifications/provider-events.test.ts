import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { test } from "node:test";

import { verifyResendNotification } from "./provider-events.ts";

test("Resend verification authenticates the original body and rejects stale events", () => {
  const key = randomBytes(32);
  const secret = `whsec_${key.toString("base64")}`;
  const payload = '{"type":"email.failed","data":{"email_id":"message"}}';
  const id = "event";
  const now = Math.floor(Date.now() / 1000);
  function headers(time: number) {
    const timestamp = String(time);
    const signature = createHmac("sha256", key)
      .update(`${id}.${timestamp}.${payload}`)
      .digest("base64");
    return { id, timestamp, signature: `v1,${signature}` };
  }
  assert.equal(
    verifyResendNotification(payload, headers(now), secret).type,
    "email.failed",
  );
  assert.throws(() =>
    verifyResendNotification(payload + " ", headers(now), secret),
  );
  assert.throws(() =>
    verifyResendNotification(payload, headers(now - 600), secret),
  );
});
