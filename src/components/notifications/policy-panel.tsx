"use client";

import { useState } from "react";

import { NotificationEventChoices } from "@/components/notifications/event-choices";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  notificationEvents,
  type NotificationPolicy,
} from "@/lib/notifications/events";

export function NotificationPolicyPanel({
  initial,
}: {
  initial: NotificationPolicy;
}) {
  const [policy, setPolicy] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");

  async function save() {
    setSaving(true);
    setStatus("");
    try {
      const response = await fetch("/api/admin/notifications", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(policy),
      });
      if (!response.ok) throw new Error();
      setStatus("Notification policy saved.");
    } catch {
      setStatus("Could not save the notification policy. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="surface space-y-5 p-5 sm:p-7">
      <div className="space-y-2">
        <h2 className="text-lg font-semibold">Workspace notifications</h2>
        <p className="text-sm text-(--secondary)">
          Choose which envelope activity alerts owners can receive. Signing
          invitations, codes and other transactional emails follow the signing
          workflow.
        </p>
      </div>
      <div className="grid gap-6 sm:grid-cols-2">
        <NotificationEventChoices
          disabled={saving}
          legend="In-app events"
          events={notificationEvents}
          selected={policy.inAppEvents}
          onChange={(inAppEvents) => setPolicy({ ...policy, inAppEvents })}
        />
        <NotificationEventChoices
          disabled={saving}
          legend="Email events"
          events={notificationEvents}
          selected={policy.emailEvents}
          onChange={(emailEvents) => setPolicy({ ...policy, emailEvents })}
        />
      </div>
      <label className="flex items-center gap-3 text-sm">
        <Checkbox
          checked={policy.allowEnvelopeChoices}
          disabled={saving}
          onCheckedChange={(checked) =>
            setPolicy({ ...policy, allowEnvelopeChoices: checked === true })
          }
        />
        Let senders choose events for each envelope
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={saving} onClick={() => void save()}>
          {saving ? "Saving…" : "Save notification policy"}
        </Button>
        <p className="text-sm" role="status">
          {status}
        </p>
      </div>
    </section>
  );
}
