/** Dates and times as the design writes them, in Lagos time: "10:02am", "today, 12:15pm", "28 Sep". */

const TIME_ZONE = "Africa/Lagos";

const dayKey = (date: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    date,
  );

/** "10:02am" */
export function formatTime(iso: string | Date): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  return new Intl.DateTimeFormat("en-GB", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: TIME_ZONE })
    .format(date)
    .replace(/\s/g, "")
    .toLowerCase();
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "28 Sep" (three-letter months; some browsers' "short" month gives "Sept"). */
export function formatDay(iso: string | Date): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  const [, month, day] = dayKey(date).split("-").map(Number);
  return `${day} ${MONTHS[(month ?? 1) - 1]}`;
}

/** "today", "yesterday" or "28 Sep". */
export function relativeDay(iso: string | Date, now = new Date()): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  if (dayKey(date) === dayKey(now)) return "today";
  if (dayKey(date) === dayKey(new Date(now.getTime() - 86_400_000))) return "yesterday";
  return formatDay(date);
}

/** "today, 12:15pm" or "28 Sep, 9:05am" */
export function formatPlaced(iso: string | Date, now = new Date()): string {
  return `${relativeDay(iso, now)}, ${formatTime(iso)}`;
}

/** "Today, 10:02am" (capitalised, for the start of a line). */
export function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
