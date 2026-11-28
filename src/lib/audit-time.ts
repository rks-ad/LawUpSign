// sv-SE gives audit displays a consistent YYYY-MM-DD HH:mm:ss format.
const auditTimestampFormatter = new Intl.DateTimeFormat("sv-SE", {
  dateStyle: "short",
  timeStyle: "medium",
  hourCycle: "h23",
  timeZone: "Asia/Kolkata",
});

export function formatAuditTimestamp(
  timestamp: number | null | undefined,
): string {
  if (typeof timestamp !== "number") {
    return "—";
  }

  return `${auditTimestampFormatter.format(timestamp * 1000)} IST`;
}
