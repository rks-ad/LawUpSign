import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { hashPassword } from "better-auth/crypto";
import pg from "pg";
import sharp from "sharp";

import { e2eDatabaseUrl } from "../playwright.config";
import { writeSamplePdf } from "./support/sample-pdf";
import { extractLink, waitForEmail } from "./support/outbox";

test("the notification bell updates live and respects inbox and workspace settings", async ({
  page,
  request,
}, testInfo) => {
  const database = new pg.Pool({ connectionString: e2eDatabaseUrl });
  const userId = randomUUID();
  const envelopeId = randomUUID();
  const email = `${userId}@example.test`;
  const password = "Notification test password 42";
  const policy = await database.query(
    "SELECT in_app_events, email_events, allow_envelope_choices FROM notification_policy WHERE id",
  );
  const oldPolicy = policy.rows[0];

  function appendDocumentActivity() {
    return database.query(
      "INSERT INTO audit_events (id, envelope_id, event, actor_type) VALUES ($1, $2, 'document_viewed', 'signer')",
      [randomUUID(), envelopeId],
    );
  }

  try {
    await database.query(
      'INSERT INTO "user" (id, email, name, role, "emailVerified") VALUES ($1, $2, $3, $4, true)',
      [userId, email, "Notification test administrator", "admin"],
    );
    await database.query(
      `
      INSERT INTO account (id, "accountId", "providerId", "userId", password)
      VALUES ($1, $2, 'credential', $2, $3)
    `,
      [randomUUID(), userId, await hashPassword(password)],
    );
    await database.query(
      `
      INSERT INTO envelopes (id, user_id, title, status, source_pdf_key, source_pdf_filename,
        source_pdf_size_bytes, page_count, source_pdf_hash)
      VALUES ($1, $2, 'Live notification test envelope', 'sent', 'dummy', 'dummy.pdf', 1, 1, repeat('a', 64))
    `,
      [envelopeId, userId],
    );
    await database.query(
      "UPDATE notification_policy SET in_app_events = '{document_viewed}', email_events = '{}', allow_envelope_choices = false",
    );

    expect((await request.get("/api/notifications")).status()).toBe(401);
    expect((await request.get("/api/notifications/stream")).status()).toBe(401);

    await page.goto("/login");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);

    const bell = page.getByRole("button", { name: /^Notifications/ });
    await bell.click();
    const dialog = page.getByRole("dialog", { name: "Notifications" });
    await expect(dialog.getByText("No notifications yet.")).toBeVisible();
    await appendDocumentActivity();

    const alert = dialog.getByRole("link", { name: "Document opened" });
    await expect(alert).toBeVisible({ timeout: 7_000 });
    await expect(alert).toHaveAttribute("href", `/envelopes/${envelopeId}`);
    await expect(dialog.getByText(/IST$/)).toBeVisible();
    await dialog.getByRole("button", { name: "Mark all as read" }).click();
    await expect(
      dialog.getByRole("button", { name: "Mark unread" }),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Mark unread" }).click();
    await expect(dialog.getByText("1 unread")).toBeVisible();
    await dialog.getByText("Delivery preferences", { exact: true }).click();
    await dialog.getByRole("checkbox", { name: "In-app alerts" }).click();
    await expect(
      dialog.getByRole("checkbox", { name: "In-app alerts" }),
    ).not.toBeChecked();
    await appendDocumentActivity();
    await expect
      .poll(async () => {
        const inbox = await page.request.get("/api/notifications");
        return (await inbox.json()).items.length;
      })
      .toBe(1);
    await dialog.getByRole("button", { name: "Close" }).click();

    await page.goto("/settings");
    await page
      .getByRole("checkbox", {
        name: "Let senders choose events for each envelope",
      })
      .check();
    await page
      .getByRole("button", { name: "Save notification policy" })
      .click();
    await expect(page.getByText("Notification policy saved.")).toBeVisible();

    const signerEmail = `signer-${userId}@example.test`;
    const pdf = await writeSamplePdf(
      testInfo.outputPath("notification-choice.pdf"),
    );
    await page.goto("/envelopes/new");
    await page.getByLabel("Envelope title").fill("Notification choices");
    await page.getByLabel("Upload PDF").setInputFiles(pdf);
    await page.getByRole("button", { name: "Next ->" }).click();
    await expect(page).toHaveURL(/\/signers$/);
    await page.getByLabel("Signer 1 name").fill("Test signer");
    await page.getByLabel("Signer 1 email").fill(signerEmail);
    await page.getByRole("button", { name: "Next →" }).click();
    await expect(page).toHaveURL(/\/prepare$/);
    await page.getByRole("button", { exact: true, name: "Signature" }).click();
    const placement = page.getByLabel("Place Signature on page 1");
    const box = await placement.boundingBox();
    await placement.click({
      position: { x: box!.width * 0.3, y: box!.height * 0.6 },
    });
    await expect(page.getByRole("status")).toHaveText("Saved");
    await page.getByRole("button", { name: "Next →" }).click();
    await expect(page).toHaveURL(/\/review$/);

    await page
      .getByRole("checkbox", {
        name: "Choose notification events for this envelope",
      })
      .check();
    await page.getByRole("checkbox", { name: "Document opened" }).uncheck();
    await page
      .getByRole("checkbox", { name: /Show signing details on the PDF/ })
      .check();
    await page.getByRole("button", { name: "Send envelope" }).click();
    const confirmation = page.getByRole("dialog", {
      name: "Send this envelope?",
    });
    await confirmation.getByRole("checkbox").check();
    await confirmation.getByRole("button", { name: "Send now" }).click();
    await expect(page).toHaveURL(/\/envelopes\/[^/]+$/);
    const sent = await database.query(
      "SELECT notification_events FROM envelopes WHERE id = $1",
      [page.url().split("/").at(-1)],
    );
    expect(sent.rows[0].notification_events).toEqual([]);
    const audit = await database.query(
      "SELECT metadata FROM audit_events WHERE envelope_id = $1 AND event = 'sent'",
      [page.url().split("/").at(-1)],
    );
    expect(audit.rows[0].metadata.showSigningDetails).toBe(true);
    const invitation = await waitForEmail({
      template: "signing_invitation",
      to: signerEmail,
    });
    expect(invitation.subject).toBe(
      "Signature requested: Notification choices",
    );
    expect(invitation.html).toContain("lawup-esign-mark.png");
    expect(invitation.html).toContain("Need help with signing?");
    expect(invitation.text).toContain("IST");

    await page.goto(extractLink(invitation.text, "/sign/"));
    const consent = page.getByRole("dialog", { name: "Before you sign" });
    await consent
      .getByRole("checkbox", {
        name: "I agree to use electronic records and signatures",
      })
      .check();
    await consent.getByRole("button", { name: "Agree and continue" }).click();
    await expect(consent).toBeHidden();
    await page.getByRole("button", { exact: true, name: "Signature" }).click();
    const signature = page.getByRole("dialog", { name: "Add your signature" });
    await signature.getByRole("tab", { name: "Upload" }).click();
    const input = signature.getByLabel("Signature image");
    await input.setInputFiles({
      name: "too-large.png",
      mimeType: "image/png",
      buffer: Buffer.alloc(205_000),
    });
    await expect(signature.getByRole("alert")).toHaveText(
      "Choose a JPG or PNG image up to 200 KB.",
    );
    const jpeg = await sharp({
      create: { width: 160, height: 40, channels: 3, background: "#223355" },
    })
      .jpeg()
      .toBuffer();
    await input.setInputFiles({
      name: "signature.jpg",
      mimeType: "image/jpeg",
      buffer: jpeg,
    });
    await expect(
      signature.getByAltText("Uploaded signature preview"),
    ).toBeVisible();
    await signature.getByRole("button", { name: "Remove image" }).click();
    await expect(
      signature.getByRole("button", { name: "Apply signature" }),
    ).toBeDisabled();
    await input.setInputFiles({
      name: "signature.jpg",
      mimeType: "image/jpeg",
      buffer: jpeg,
    });
    await signature.getByRole("button", { name: "Apply signature" }).click();
    await page.getByRole("button", { name: "Finish", exact: true }).click();
    await page
      .getByRole("dialog", { name: "Finish signing?" })
      .getByRole("button", { name: "Finish signing" })
      .click();
    await expect(page).toHaveURL(/\/sign\/[^/]+\/done/);
    const completion = await waitForEmail({
      template: "completion_notification",
      to: signerEmail,
    });
    expect(completion.html).toContain("lawup-esign-mark.png");
    expect(completion.html).toContain("Signing complete");
    expect(completion.html).toContain("Download signed PDF");
    expect(completion.html).toContain("Download redacted certificate");
  } finally {
    await database.query(
      "UPDATE notification_policy SET in_app_events = $1, email_events = $2, allow_envelope_choices = $3",
      [
        oldPolicy.in_app_events,
        oldPolicy.email_events,
        oldPolicy.allow_envelope_choices,
      ],
    );
    await database.query('DELETE FROM "user" WHERE id = $1', [userId]);
    await database.end();
  }
});
