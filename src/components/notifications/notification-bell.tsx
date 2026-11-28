"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  notificationLabels,
  type NotificationEvent,
} from "@/lib/notifications/events";

type Cursor = { createdAt: number; id: string };
type Preferences = { inApp: boolean; email: boolean };
type Item = {
  id: string;
  event: NotificationEvent;
  envelopeId: string;
  title: string;
  createdAt: number;
  read: boolean;
};
type Inbox = {
  items: Item[];
  unread: number;
  next: Cursor | null;
  preferences: Preferences;
};
type Update =
  | { id: string; read: boolean }
  | { markAllRead: true }
  | { preferences: Preferences };

const timestamp = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [inbox, setInbox] = useState<Inbox>();
  const [older, setOlder] = useState<Item[]>([]);
  const [olderCursor, setOlderCursor] = useState<Cursor | null>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const refreshRequest = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    refreshRequest.current?.abort();
    const request = new AbortController();
    refreshRequest.current = request;
    try {
      const response = await fetch("/api/notifications", {
        cache: "no-store",
        signal: request.signal,
      });
      if (response.status === 401 || response.status === 403) {
        setInbox(undefined);
        setOlder([]);
        return;
      }
      if (!response.ok) throw new Error();
      const latest: Inbox = await response.json();
      if (!request.signal.aborted) {
        setInbox(latest);
        setError("");
      }
    } catch {
      if (!request.signal.aborted)
        setError("Could not load notifications. Try again.");
    }
  }, []);

  useEffect(() => {
    const source = new EventSource("/api/notifications/stream");
    function update() {
      void refresh();
    }
    source.addEventListener("refresh", update);
    const fallback = window.setInterval(() => {
      if (source.readyState !== EventSource.OPEN) update();
    }, 20_000);
    window.addEventListener("focus", update);
    queueMicrotask(update);
    return () => {
      refreshRequest.current?.abort();
      source.close();
      window.clearInterval(fallback);
      window.removeEventListener("focus", update);
    };
  }, [refresh]);

  async function loadOlder() {
    const cursor = olderCursor === undefined ? inbox?.next : olderCursor;
    if (!cursor) return;
    setBusy(true);
    try {
      const response = await fetch(
        `/api/notifications?cursor=${encodeURIComponent(JSON.stringify(cursor))}`,
        { cache: "no-store" },
      );
      if (!response.ok) throw new Error();
      const page: Inbox = await response.json();
      setOlder((items) => [...items, ...page.items]);
      setOlderCursor(page.next);
    } catch {
      setError("Could not load older notifications. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function update(change: Update) {
    setBusy(true);
    try {
      const response = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(change),
      });
      if (!response.ok) throw new Error();
      setOlder((items) =>
        items.map((item) => {
          if ("markAllRead" in change) return { ...item, read: true };
          return "id" in change && change.id === item.id
            ? { ...item, read: change.read }
            : item;
        }),
      );
      await refresh();
    } catch {
      setError("Could not update notifications. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const unread = inbox?.unread ?? 0;
  const items = [
    ...new Map(
      [...older, ...(inbox?.items ?? [])].map((item) => [item.id, item]),
    ).values(),
  ].sort(
    (left, right) =>
      right.createdAt - left.createdAt || (right.id < left.id ? -1 : 1),
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) void refresh();
        else {
          setOlder([]);
          setOlderCursor(undefined);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={
            unread ? `Notifications, ${unread} unread` : "Notifications"
          }
          className="relative shrink-0 rounded-full"
        >
          <Bell aria-hidden="true" className="size-5" />
          {unread ? (
            <span
              aria-hidden="true"
              className="absolute top-0 right-0 rounded-full bg-primary px-1 text-[0.625rem] text-primary-foreground"
            >
              {unread > 99 ? "99+" : unread}
            </span>
          ) : null}
        </Button>
      </DialogTrigger>
      <DialogContent className="gap-4 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Notifications</DialogTitle>
          <DialogDescription>
            {unread
              ? `${unread} unread`
              : "Envelope activity and delivery preferences"}
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        {inbox ? (
          <>
            <div className="flex items-center justify-between">
              <h3 className="font-semibold">Activity</h3>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy || !unread}
                onClick={() => void update({ markAllRead: true })}
              >
                Mark all as read
              </Button>
            </div>
            <div className="max-h-[40vh] overflow-y-auto">
              {items.length ? (
                <ul className="divide-y divide-(--border)">
                  {items.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-2 py-3"
                    >
                      <div className="min-w-0">
                        <Link
                          href={`/envelopes/${encodeURIComponent(item.envelopeId)}`}
                          onClick={() => {
                            setOpen(false);
                            setOlder([]);
                            setOlderCursor(undefined);
                          }}
                          className={
                            item.read
                              ? "font-medium hover:underline"
                              : "font-bold hover:underline"
                          }
                        >
                          {notificationLabels[item.event]}
                        </Link>
                        <p className="truncate text-(--secondary)">
                          {item.title}
                        </p>
                        <time
                          dateTime={new Date(
                            item.createdAt * 1000,
                          ).toISOString()}
                          className="text-xs text-(--secondary)"
                        >
                          {timestamp.format(item.createdAt * 1000)} IST
                        </time>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        onClick={() =>
                          void update({ id: item.id, read: !item.read })
                        }
                      >
                        {item.read ? "Mark unread" : "Mark read"}
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="py-3 text-(--secondary)">No notifications yet.</p>
              )}
              {(olderCursor === undefined ? inbox.next : olderCursor) ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => void loadOlder()}
                >
                  Load older notifications
                </Button>
              ) : null}
            </div>
            <details className="border-t border-(--border) pt-3">
              <summary className="cursor-pointer font-semibold">
                Delivery preferences
              </summary>
              <p className="my-3 text-(--secondary)">
                Your workspace administrator controls which events can be
                delivered.
              </p>
              <div className="flex flex-wrap gap-6">
                <label className="flex items-center gap-2">
                  <Checkbox
                    disabled={busy}
                    checked={inbox.preferences.inApp}
                    onCheckedChange={(checked) =>
                      void update({
                        preferences: {
                          ...inbox.preferences,
                          inApp: checked === true,
                        },
                      })
                    }
                  />{" "}
                  In-app alerts
                </label>
                <label className="flex items-center gap-2">
                  <Checkbox
                    disabled={busy}
                    checked={inbox.preferences.email}
                    onCheckedChange={(checked) =>
                      void update({
                        preferences: {
                          ...inbox.preferences,
                          email: checked === true,
                        },
                      })
                    }
                  />{" "}
                  Email alerts
                </label>
              </div>
            </details>
          </>
        ) : (
          <p role="status">
            {error
              ? "Notifications are unavailable."
              : "Loading notifications…"}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
