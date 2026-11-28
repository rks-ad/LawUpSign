"use client";

import { Checkbox } from "@/components/ui/checkbox";
import {
  notificationLabels,
  type NotificationEvent,
} from "@/lib/notifications/events";

export function NotificationEventChoices({
  legend,
  events,
  selected,
  onChange,
  disabled,
}: {
  legend: string;
  events: readonly NotificationEvent[];
  selected: readonly NotificationEvent[];
  onChange: (events: NotificationEvent[]) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="space-y-3 text-sm" disabled={disabled}>
      <legend className="mb-3 font-semibold">{legend}</legend>
      {events.map((event) => (
        <label key={event} className="flex items-center gap-3">
          <Checkbox
            checked={selected.includes(event)}
            onCheckedChange={(checked) => {
              onChange(
                checked
                  ? [...selected, event]
                  : selected.filter((value) => value !== event),
              );
            }}
          />
          {notificationLabels[event]}
        </label>
      ))}
    </fieldset>
  );
}
