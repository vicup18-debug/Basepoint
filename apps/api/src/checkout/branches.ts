import {
  PICKUP_READY_MINUTES,
  roadKm,
  type LatLng,
  type PickupBranchDto,
  type StoreSettings,
  type Weekday,
} from "@sidi/shared";
import type { branches } from "../db/schema";

type Branch = typeof branches.$inferSelect;

/** Branches further than this from the shopper aren't offered for pickup. */
const PICKUP_RADIUS_KM = 50;

/** Opening hours that apply to a branch: the shared hours from Settings, or the branch's own. */
export function hoursFor(
  branch: Pick<Branch, "opensAt" | "closesAt">,
  settings?: StoreSettings,
): Pick<Branch, "opensAt" | "closesAt"> & { days?: Weekday[] } {
  if (!settings || !settings.hours.sameForAll) return { opensAt: branch.opensAt, closesAt: branch.closesAt };
  return { opensAt: settings.hours.opensAt, closesAt: settings.hours.closesAt, days: settings.hours.days };
}

const DAY_KEYS: Weekday[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

function lagosDay(now: Date): Weekday {
  const day = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "Africa/Lagos" }).format(now);
  return (day.slice(0, 3).toLowerCase() as Weekday) ?? DAY_KEYS[now.getUTCDay()]!;
}

/**
 * When a closed branch next opens: "8am" today (before opening) or tomorrow (after closing).
 * Used for "We are closed for today … we open at 8am tomorrow".
 */
export function nextOpening(
  hours: Pick<Branch, "opensAt" | "closesAt"> & { days?: Weekday[] },
  now: Date,
): { opensAt: string; when: "today" | "tomorrow" | "later"; day: string; readyAt: string } {
  const minutes = lagosMinutes(now);
  const opensAt = clockLabel(hours.opensAt);
  // Pickup orders are ready about half an hour after opening: "Ready to collect from 8:30am tomorrow."
  const ready = toMinutes(hours.opensAt) + PICKUP_READY_MINUTES;
  const readyAt = clockLabel(`${Math.floor(ready / 60)}:${ready % 60}`);
  const openOn = (day: Weekday) => !hours.days || hours.days.includes(day);
  if (openOn(lagosDay(now)) && minutes < toMinutes(hours.opensAt))
    return { opensAt, when: "today", day: "today", readyAt };
  for (let ahead = 1; ahead <= 7; ahead += 1) {
    const at = new Date(now.getTime() + ahead * 86_400_000);
    const day = lagosDay(at);
    if (!openOn(day)) continue;
    if (ahead === 1) return { opensAt, when: "tomorrow", day: "tomorrow", readyAt };
    const name = new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "Africa/Lagos" }).format(at);
    return { opensAt, when: "later", day: `on ${name}`, readyAt };
  }
  return { opensAt, when: "later", day: "soon", readyAt };
}

/** Minutes since midnight in Lagos (branch hours are local). */
function lagosMinutes(now: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "Africa/Lagos",
  }).formatToParts(now);
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? 0);
  const minute = Number(parts.find((part) => part.type === "minute")?.value ?? 0);
  return hour * 60 + minute;
}

const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

/** "20:00" → "8pm", "08:30" → "8:30am" */
export function clockLabel(hhmm: string): string {
  const total = toMinutes(hhmm);
  const hour = Math.floor(total / 60);
  const minute = total % 60;
  const suffix = hour >= 12 ? "pm" : "am";
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return minute ? `${h12}:${String(minute).padStart(2, "0")}${suffix}` : `${h12}${suffix}`;
}

export function isOpen(branch: Pick<Branch, "opensAt" | "closesAt"> & { days?: Weekday[] }, now: Date): boolean {
  if (branch.days && !branch.days.includes(lagosDay(now))) return false;
  const minutes = lagosMinutes(now);
  return minutes >= toMinutes(branch.opensAt) && minutes < toMinutes(branch.closesAt);
}

/** "Open until 8pm", or "Closed now. Opens 8am". */
export function hoursLabel(branch: Pick<Branch, "opensAt" | "closesAt"> & { days?: Weekday[] }, now: Date): string {
  return isOpen(branch, now)
    ? `Open until ${clockLabel(branch.closesAt)}`
    : `Closed now. Opens ${clockLabel(branch.opensAt)}`;
}

/** The shopper-facing label: "[Branch name], Malali, Kaduna". */
export function branchLabel(branch: Pick<Branch, "name" | "area" | "city"> & { publicName?: string | null }): string {
  const name = branch.publicName ?? branch.name;
  return [name, branch.area && branch.area !== name ? branch.area : null, branch.city].filter(Boolean).join(", ");
}

/** Road distance from a branch, or null when either point is unknown. */
export function kmFrom(branch: Pick<Branch, "latitude" | "longitude">, to: LatLng | null): number | null {
  if (!to || !branch.latitude || !branch.longitude) return null;
  return roadKm({ latitude: Number(branch.latitude), longitude: Number(branch.longitude) }, to);
}

/** "Choose a branch": pickup branches, nearest first, the nearest marked "Closest". */
export function pickupBranches(
  rows: Branch[],
  from: LatLng | null,
  now: Date,
  settings?: StoreSettings,
): PickupBranchDto[] {
  const list = rows
    .filter((branch) => branch.isActive && branch.isOnline && branch.offersPickup)
    .map((branch) => ({ branch, km: kmFrom(branch, from) }))
    .sort((a, b) => (a.km ?? Infinity) - (b.km ?? Infinity) || a.branch.city.localeCompare(b.branch.city));
  // Only branches within reach of the address (e.g. not Kaduna for an Abuja address), unless none are.
  const nearby = list.filter(({ km }) => km !== null && km <= PICKUP_RADIUS_KM);
  return (nearby.length ? nearby : list).map(({ branch, km }, index) => ({
    id: branch.id,
    label: branchLabel(branch),
    address: branch.address,
    distanceKm: km,
    hoursLabel: hoursLabel(hoursFor(branch, settings), now),
    isOpen: isOpen(hoursFor(branch, settings), now),
    closest: index === 0 && km !== null,
  }));
}
