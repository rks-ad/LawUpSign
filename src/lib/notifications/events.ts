import { z } from "zod";

export const notificationEvents = [
  "invitation",
  "link_opened",
  "document_viewed",
  "signed",
  "declined",
  "completed",
  "expired",
  "email_failed",
  "reminder",
  "email_verified",
] as const;

export type NotificationEvent = (typeof notificationEvents)[number];

export const notificationLabels: Record<NotificationEvent, string> = {
  invitation: "Invitation sent",
  link_opened: "Signing link opened",
  document_viewed: "Document opened",
  signed: "Recipient signed or approved",
  declined: "Recipient declined or rejected",
  completed: "Envelope completed",
  expired: "Envelope expired",
  email_failed: "Email delivery failed",
  reminder: "Reminder sent",
  email_verified: "Signer email verified",
};

export const notificationEventList = z
  .array(z.enum(notificationEvents))
  .max(notificationEvents.length)
  .refine((events) => new Set(events).size === events.length);

export const notificationPreferencesSchema = z.strictObject({
  inApp: z.boolean(),
  email: z.boolean(),
});

export const notificationPolicySchema = z.strictObject({
  inAppEvents: notificationEventList,
  emailEvents: notificationEventList,
  allowEnvelopeChoices: z.boolean(),
});

export type NotificationPolicy = z.infer<typeof notificationPolicySchema>;

export function availableNotificationEvents(policy: NotificationPolicy) {
  return notificationEvents.filter(
    (event) =>
      policy.inAppEvents.includes(event) || policy.emailEvents.includes(event),
  );
}
