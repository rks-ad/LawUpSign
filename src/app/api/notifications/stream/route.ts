import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { subscribeToNotifications } from "@/lib/notifications/listener";
import {
  applyRateLimit,
  buildRateLimitKey,
} from "@/lib/security/route-controls";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await requireVerifiedSenderSession(request);
  if (session instanceof Response) return session;

  const userId = session.user.id;
  const limited = await applyRateLimit({
    category: "notifications_stream",
    key: buildRateLimitKey(["notifications-stream", userId]),
    limit: 30,
    request,
    userId,
    windowMs: 60_000,
  });
  if (limited) return limited;

  const encoder = new TextEncoder();
  const stream = new TransformStream<Uint8Array, Uint8Array>();
  const writer = stream.writable.getWriter();
  let closed = false;
  let writing = false;

  function refresh() {
    if (closed || writing) return;
    writing = true;
    // The signal carries no envelope data. The client reloads through the
    // authenticated inbox API, including after reconnecting.
    void writer
      .write(encoder.encode("event: refresh\ndata: {}\n\n"))
      .catch(close)
      .finally(() => {
        writing = false;
      });
  }

  const subscriber = subscribeToNotifications(userId, refresh);
  if (!subscriber) {
    return new Response(null, {
      status: 429,
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  const heartbeat = setInterval(refresh, 20_000);
  // Reconnecting periodically revalidates the login and any revocation.
  const expiry = setTimeout(close, 55_000);

  function close() {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    clearTimeout(expiry);
    request.signal.removeEventListener("abort", close);
    subscriber?.unsubscribe();
    // Abort releases pending writes when the browser stops consuming.
    void writer.abort().catch(() => undefined);
  }

  request.signal.addEventListener("abort", close, { once: true });
  if (request.signal.aborted) close();
  void writer.closed.catch(close);
  void subscriber.ready.then(refresh);
  refresh();

  return new Response(stream.readable, {
    headers: {
      "Cache-Control": "private, no-store, no-transform",
      "Content-Type": "text/event-stream; charset=utf-8",
      "X-Accel-Buffering": "no",
    },
  });
}
