# Real-time notifications

| Stage                                                       | Status                       |
| ----------------------------------------------------------- | ---------------------------- |
| Branch and dependency audit                                 | Complete                     |
| Installed Next.js documentation and workflow inventory      | Complete                     |
| Audit projection, policy, inbox, SSE and Resend integration | Implemented                  |
| PostgreSQL, browser and regression checks                   | Completed locally            |
| Live Resend and Dokploy proxy                               | Pending staging verification |

## Workspace behavior

The installation policy allows every supported in-app event by default. Email alerts and per-envelope choices start disabled. Administrators can enable events independently for in-app and email, and let a sender narrow the event list for a single envelope. New notifications require the workspace policy, any explicit envelope choice, and the owner's channel preference to allow them. Existing envelopes and bulk sends use workspace defaults. The single-envelope send UI and v1 send API accept an explicit event selection when allowed. An empty selection suppresses optional alerts for that envelope.

Signing invitations, verification codes, reminders and completion messages remain part of the existing signing workflow. Alerts go to the envelope owner. The invitation alert records provider acceptance and the document-open alert records the first successful inline PDF request per signer and email address. These events do not establish that a person read the message or document. Signing link opens and document opens are recorded separately.

## Validation results

- Node 24 and the lockfile install completed. Installed Next.js was 16.4.6. The route handlers, streaming and self-hosting guides were checked.
- The production dependency audit reported zero vulnerabilities. The full audit reported seven moderate findings in the existing development dependency tree.
- Type checking, the production build and PDF function trace checks passed. Lint reported eight warnings in existing files and zero errors.
- PostgreSQL 17 passed all 430 database tests, including rollback, audit chain integrity, user isolation, duplicate webhook handling and email retries.
- The Chromium notification workflow passed, including live updates, read/unread controls, independent preferences, policy editing and sending an envelope with optional alerts suppressed.
- The unit suite passed 582 of 590 tests. The original branch point reproduced the same eight failures on branding and timezone expectations.

## Staging verification

- Apply the new migration with the existing migration command before starting the upgraded app.
- Configure `RESEND_WEBHOOK_SECRET` and subscribe `/api/webhooks/resend` to `email.bounced`, `email.failed` and `email.suppressed`. Check a signed failure event with a test envelope.
- Keep the authenticated `/api/internal/webhooks` job running regularly on Dokploy so retries continue when the app is quiet. A one-minute schedule fits the retry intervals.
- Check that the authenticated `/api/notifications/stream` response delivers events through the staging proxy immediately and that the browser catches up after reconnection. The listener uses a PostgreSQL session connection. Use session mode if the deployment has a database pooler.
