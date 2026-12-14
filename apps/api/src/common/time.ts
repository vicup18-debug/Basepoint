/** Times as the design shows them, in Lagos time: "12:15pm", "today", "28 Sep", "2 min ago". */

const TZ = "Africa/Lagos";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const DAYS_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Calendar parts in Lagos (UTC+1, no daylight saving). */
export function lagosParts(date: Date) {
  const shifted = new Date(date.getTime() + 60 * 60_000);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(),
    day: shifted.getUTCDate(),
    weekday: shifted.getUTCDay(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  };
}

/** Midnight in Lagos at the start of the given day, as a UTC Date. */
export function lagosStartOfDay(date: Date, addDays = 0): Date {
  const p = lagosParts(date);
  return new Date(Date.UTC(p.year, p.month, p.day + addDays) - 60 * 60_000);
}

export function clock(date: Date): string {
  const p = lagosParts(date);
  const suffix = p.hour >= 12 ? "pm" : "am";
  const h = p.hour % 12 === 0 ? 12 : p.hour % 12;
  return `${h}:${String(p.minute).padStart(2, "0")}${suffix}`;
}

export function sameLagosDay(a: Date, b: Date): boolean {
  const x = lagosParts(a);
  const y = lagosParts(b);
  return x.year === y.year && x.month === y.month && x.day === y.day;
}

/** "Today", "Yesterday" or "28 Sep" */
export function dayLabel(date: Date, now = new Date()): string {
  if (sameLagosDay(date, now)) return "Today";
  if (sameLagosDay(date, new Date(now.getTime() - 86_400_000))) return "Yesterday";
  const p = lagosParts(date);
  return `${p.day} ${MONTHS[p.month]}`;
}

/** "28 Sep" / "1 Sep 2025" when not this year */
export function shortDate(date: Date, now = new Date()): string {
  const p = lagosParts(date);
  const thisYear = lagosParts(now).year === p.year;
  return thisYear ? `${p.day} ${MONTHS[p.month]}` : `${p.day} ${MONTHS[p.month]} ${p.year}`;
}

/** "Sunday, 5 October" */
export function longDay(date: Date): string {
  const p = lagosParts(date);
  return `${DAYS_LONG[p.weekday]}, ${p.day} ${MONTHS_LONG[p.month]}`;
}

/** "March 2026" / "Mar 2026" */
export function monthYear(date: Date, short = false): string {
  const p = lagosParts(date);
  return `${short ? MONTHS[p.month] : MONTHS_LONG[p.month]} ${p.year}`;
}

export function dayName(date: Date): string {
  return DAYS_LONG[lagosParts(date).weekday]!;
}

export function shortDayName(date: Date): string {
  return DAYS_LONG[lagosParts(date).weekday]!.slice(0, 3);
}

/** "Now", "2 min ago", "1 hour ago", "Yesterday", "28 Sep" */
export function ago(date: Date, now = new Date()): string {
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
  if (minutes < 1) return "Now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24 && sameLagosDay(date, now)) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  if (sameLagosDay(date, new Date(now.getTime() - 86_400_000))) return "Yesterday";
  return shortDate(date, now);
}

/** "4h 20m", "5m" */
export function durationLabel(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h}h ${m}m` : `${m}m`;
}

export function greeting(now = new Date()): string {
  const hour = lagosParts(now).hour;
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}
