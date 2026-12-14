import { formatNaira } from "@sidi/shared";

export { formatNaira };

/** Whole naira for inputs: 1230000 kobo ⇄ "12300". */
export const toNaira = (kobo: number) => (kobo / 100).toString();
export const toKobo = (naira: string) => Math.round(Number(naira.replace(/[^\d.]/g, "") || "0") * 100);

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** "in 3 hours", "in 25 minutes", "overdue": how long until a deadline. */
export function timeLeft(deadline: string | null, now = Date.now()): string | null {
  if (!deadline) return null;
  const minutes = Math.round((new Date(deadline).getTime() - now) / 60_000);
  if (minutes <= 0) return "overdue";
  if (minutes < 90) return `${minutes} min left`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} hours left` : `${Math.round(hours / 24)} days left`;
}

export function shortDate(iso: string): string {
  return new Intl.DateTimeFormat("en-NG", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Africa/Lagos",
  }).format(new Date(iso));
}
