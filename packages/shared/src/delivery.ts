import type { Kobo } from "./money";
import { DEFAULT_SETTINGS, type DeliveryFeeRule } from "./settings";

export interface LatLng {
  latitude: number;
  longitude: number;
}

/** Orders further than this from the nearest branch are not offered delivery. */
export const MAX_DELIVERY_KM = 25;

/**
 * Straight-line distance times this gives a fair estimate of the distance by road,
 * which is what the fee is charged on ("Distance is measured by road from the branch").
 * Swap for a routing API (e.g. Google Distance Matrix) for exact road distances.
 */
export const ROAD_FACTOR = 1.3;

/** Estimated arrival window after packing, shown at checkout. */
export const DELIVERY_ETA_MINUTES = { min: 45, max: 60 } as const;
export const PICKUP_READY_MINUTES = 30;

export function distanceKm(a: LatLng, b: LatLng): number {
  const earthRadiusKm = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * earthRadiusKm * Math.asin(Math.sqrt(h));
}

export function roundKm(km: number): number {
  return Math.round(km * 10) / 10;
}

/** Road distance estimate between two points, to one decimal. */
export function roadKm(a: LatLng, b: LatLng): number {
  return roundKm(distanceKm(a, b) * ROAD_FACTOR);
}

/**
 * Settings > Delivery fee: base fee plus a rate per km, rounded, kept between the
 * minimum and maximum. With the design's figures 4.2km is ₦1,200, 2km ₦700, 15km ₦3,000.
 */
export function deliveryFeeForDistance(km: number, rule: DeliveryFeeRule = DEFAULT_SETTINGS.deliveryFee): Kobo {
  const raw = rule.baseFee + rule.perKm * roundKm(km);
  const rounded = rule.roundTo > 0 ? Math.round(raw / rule.roundTo) * rule.roundTo : Math.round(raw);
  return Math.min(Math.max(rounded, rule.minFee), rule.maxFee);
}

export function isDeliverable(km: number): boolean {
  return km <= MAX_DELIVERY_KM;
}
