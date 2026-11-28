import assert from "node:assert/strict";
import { test } from "node:test";

import { HOSTED_BRANDING } from "../branding.ts";
import { buildSigningInvitationEmail } from "./signing-invitation-email.ts";

test("Enterprise invitations use the LawUp mark, IST and a secure signing button", () => {
  process.env.APP_URL = "https://sign.example.test";
  const message = buildSigningInvitationEmail({
    branding: {
      ...HOSTED_BRANDING,
      hosted: false,
      supportAddress: "help@lawup.in",
    },
    envelopeTitle: "Service & Supply <Draft>",
    expiresAt: 1_800_000_000,
    senderName: "RKS & Co.",
    signerName: "Recipient",
    signerEmail: "recipient@example.test",
    signingUrl: "https://sign.example.test/sign/token?one=1&two=2",
  });
  assert.equal(
    message.subject,
    "Signature requested: Service & Supply <Draft>",
  );
  assert.match(message.htmlBody!, /lawup-esign-mark\.png/);
  assert.match(message.htmlBody!, /Service &amp; Supply &lt;Draft&gt;/);
  assert.match(message.htmlBody!, /one=1&amp;two=2/);
  assert.match(message.htmlBody!, /Review and sign/);
  assert.match(message.htmlBody!, /Need help with signing/);
  assert.match(message.htmlBody!, /Privacy Policy/);
  assert.match(message.textBody, /1:30 PM IST/);
  assert.match(message.textBody, /confirm with the sender/);
});

test("approval invitations show an approval action and can omit a deadline", () => {
  process.env.APP_URL = "https://sign.example.test";
  const message = buildSigningInvitationEmail({
    branding: HOSTED_BRANDING,
    envelopeTitle: "Agreement",
    role: "approver",
    senderName: "RKS",
    signerName: "Approver",
    signerEmail: "recipient@example.test",
    signingUrl: "https://sign.example.test/sign/token",
  });
  assert.equal(message.subject, "Approval requested: Agreement");
  assert.match(message.htmlBody!, /Review and respond/);
  assert.doesNotMatch(message.htmlBody!, /Expires|Review and sign/);
});
