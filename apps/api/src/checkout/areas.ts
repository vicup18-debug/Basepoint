import type { LatLng } from "@sidi/shared";

/**
 * Approximate centre points of delivery areas, used to estimate distance when the
 * shopper types an address instead of sharing their location. Replace with real
 * geocoding (e.g. Google Maps) before launch; these are good to roughly ±1km.
 */
export const DELIVERY_AREAS: Record<string, Record<string, LatLng>> = {
  Abuja: {
    Apo: { latitude: 9.0, longitude: 7.5 },
    Asokoro: { latitude: 9.045, longitude: 7.523 },
    "Central Area": { latitude: 9.056, longitude: 7.49 },
    Durumi: { latitude: 9.02, longitude: 7.46 },
    Garki: { latitude: 9.033, longitude: 7.489 },
    Gwarinpa: { latitude: 9.11, longitude: 7.4 },
    Jabi: { latitude: 9.07, longitude: 7.425 },
    Jahi: { latitude: 9.092, longitude: 7.438 },
    Katampe: { latitude: 9.11, longitude: 7.46 },
    Kubwa: { latitude: 9.155, longitude: 7.33 },
    "Life Camp": { latitude: 9.085, longitude: 7.405 },
    Lugbe: { latitude: 8.98, longitude: 7.37 },
    Maitama: { latitude: 9.088, longitude: 7.495 },
    Utako: { latitude: 9.071, longitude: 7.44 },
    Wuse: { latitude: 9.07, longitude: 7.465 },
    "Wuse 2": { latitude: 9.0765, longitude: 7.479 },
  },
  Kaduna: {
    Barnawa: { latitude: 10.48, longitude: 7.44 },
    "Kabala Costain": { latitude: 10.497, longitude: 7.418 },
    "Kaduna Central": { latitude: 10.515, longitude: 7.435 },
    Kawo: { latitude: 10.565, longitude: 7.44 },
    Malali: { latitude: 10.545, longitude: 7.43 },
    Narayi: { latitude: 10.465, longitude: 7.46 },
    "Sabon Tasha": { latitude: 10.44, longitude: 7.48 },
    "Tudun Wada": { latitude: 10.5, longitude: 7.42 },
    "Ungwan Rimi": { latitude: 10.54, longitude: 7.46 },
  },
};

export const STATE_FOR_CITY: Record<string, string> = {
  Abuja: "FCT",
  Kaduna: "Kaduna",
};

export function areaCentre(city: string | undefined, area: string | undefined): LatLng | null {
  if (!city || !area) return null;
  return DELIVERY_AREAS[city]?.[area] ?? null;
}
