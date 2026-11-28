import { Client } from "pg";

import { getDb } from "../db/connection.ts";

const subscribers = new Map<string, Set<() => void>>();
let activeListener: Promise<void> | undefined;

function startListener() {
  if (activeListener) return activeListener;

  const client = new Client({
    application_name: "signudoc-notifications",
    connectionString: getDb().options.connectionString,
    connectionTimeoutMillis: 5_000,
  });
  function reset() {
    if (activeListener === starting) activeListener = undefined;
    void client.end().catch(() => undefined);
  }
  client.on("error", reset);
  client.on("end", () => {
    if (activeListener === starting) activeListener = undefined;
  });
  client.on("notification", (message) => {
    if (!message.payload) return;
    for (const subscriber of subscribers.get(message.payload) ?? [])
      subscriber();
  });
  const starting = client
    .connect()
    .then(async () => {
      await client.query("LISTEN lawup_notifications");
    })
    .catch((error: unknown) => {
      reset();
      throw error;
    });
  activeListener = starting;
  return starting;
}

export function subscribeToNotifications(userId: string, refresh: () => void) {
  const callbacks = subscribers.get(userId) ?? new Set();
  if (callbacks.size >= 5) return null;
  subscribers.set(userId, callbacks);
  callbacks.add(refresh);

  const ready = startListener().catch(() => undefined);
  return {
    ready,
    unsubscribe() {
      callbacks.delete(refresh);
      if (callbacks.size === 0) subscribers.delete(userId);
    },
  };
}
