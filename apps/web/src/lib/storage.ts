/** Browser storage that never throws (private mode, blocked storage, server render). */
export function readStored<T>(key: string, fallback: T, storage: "local" | "session" = "local"): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = (storage === "local" ? window.localStorage : window.sessionStorage).getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function writeStored(key: string, value: unknown, storage: "local" | "session" = "local"): void {
  if (typeof window === "undefined") return;
  try {
    (storage === "local" ? window.localStorage : window.sessionStorage).setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: the cart still works for this visit.
  }
}
