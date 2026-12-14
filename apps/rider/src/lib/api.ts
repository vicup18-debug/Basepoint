import type {
  AuthStepDto,
  StoreInfoDto,
  CantDeliverReason,
  RiderAccountDto,
  RiderDeliveryDto,
  RiderHistoryDto,
  RiderHomeDto,
} from "@sidi/shared";

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Calls the API with the rider sign-in cookie (sidi_rider). */
export async function riderApi<T>(path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method: body === undefined ? "GET" : "POST",
      cache: "no-store",
      credentials: "include",
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("No connection. Check your data and try again.", 0);
  }
  const text = await response.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  if (!response.ok) {
    const raw = parsed && typeof parsed === "object" && "message" in parsed ? parsed.message : null;
    if (response.status === 401 && typeof window !== "undefined" && !path.startsWith("/rider/auth")) {
      window.dispatchEvent(new Event("sidi:signed-out"));
    }
    throw new ApiError(typeof raw === "string" && raw ? raw : "Something went wrong. Try again.", response.status);
  }
  return parsed as T;
}

export const api = {
  start: (phone: string) => riderApi<AuthStepDto>("/rider/auth/start", { phone }),
  verify: (phone: string, code: string) => riderApi<RiderHomeDto>("/rider/auth/verify", { phone, code }),
  signOut: () => riderApi<{ ok: true }>("/rider/auth/sign-out", {}),
  home: () => riderApi<RiderHomeDto>("/rider/home"),
  duty: (onDuty: boolean) => riderApi<RiderHomeDto>("/rider/duty", { onDuty }),
  delivery: (id: string) => riderApi<RiderDeliveryDto>(`/rider/deliveries/${id}`),
  accept: (id: string) => riderApi<RiderDeliveryDto>(`/rider/deliveries/${id}/accept`, {}),
  atBranch: (id: string) => riderApi<RiderDeliveryDto>(`/rider/deliveries/${id}/at-branch`, {}),
  startDelivery: (id: string) => riderApi<RiderDeliveryDto>(`/rider/deliveries/${id}/start`, {}),
  delivered: (id: string, body: { method?: "transfer" | "card"; handedTo: "customer" | "someone_else" }) =>
    riderApi<RiderHomeDto>(`/rider/deliveries/${id}/delivered`, body),
  problem: (id: string, reason: CantDeliverReason, note?: string) =>
    riderApi<RiderDeliveryDto>(`/rider/deliveries/${id}/problem`, { reason, note }),
  history: (range: "today" | "week") => riderApi<RiderHistoryDto>(`/rider/history?range=${range}`),
  account: () => riderApi<RiderAccountDto>("/rider/account"),
  /** Branch phone numbers for "Number not working? Call your branch" (before sign-in). */
  store: () => riderApi<StoreInfoDto>("/store"),
};

/** "+2348035521180" → "0803 552 1180" */
export function formatPhone(phone: string | null | undefined): string {
  if (!phone) return "";
  const digits = phone.replace(/\D/g, "");
  const local = digits.startsWith("234") ? `0${digits.slice(3)}` : digits;
  return local.length === 11 ? `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}` : phone;
}

export const telLink = (phone: string | null | undefined) =>
  phone ? `tel:${phone.replace(/[^\d+]/g, "")}` : undefined;

/** "Malali" → "Malali branch" (names that already say "branch" are left alone). */
export const branchLabel = (name: string) => (/\bbranch$/i.test(name.trim()) ? name.trim() : `${name.trim()} branch`);

/** "Malali branch" → "Malali", for "Got it, heading to Malali". */
export const branchPlace = (name: string) => name.replace(/\s+branch$/i, "").trim();

/** Google Maps directions to the drop-off (coordinates when saved, otherwise the address). */
export function mapsLink(drop: { line: string; latitude: number | null; longitude: number | null }, city = "Kaduna") {
  const destination =
    drop.latitude !== null && drop.longitude !== null ? `${drop.latitude},${drop.longitude}` : `${drop.line}, ${city}`;
  return `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${encodeURIComponent(destination)}`;
}
