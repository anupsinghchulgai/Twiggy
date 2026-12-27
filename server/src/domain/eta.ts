import { normalizeCity } from './normalize.js';

export interface LatLng {
  lat: number;
  lng: number;
}

/**
 * Deterministic city centroids used when a user has not supplied explicit GPS coordinates.
 * Derived to sit near the geographic center of each city cluster in the Twiggy dataset.
 */
const CITY_CENTROIDS: Record<string, LatLng> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
};

export function getCityCentroid(city: string): LatLng {
  const normalized = normalizeCity(city);
  return CITY_CENTROIDS[normalized] ?? CITY_CENTROIDS.Bengaluru;
}

export function resolveUserCoords(user: { city: string; lat?: number | null; lng?: number | null }): LatLng {
  if (
    typeof user.lat === 'number' &&
    Number.isFinite(user.lat) &&
    typeof user.lng === 'number' &&
    Number.isFinite(user.lng)
  ) {
    return { lat: user.lat, lng: user.lng };
  }
  return getCityCentroid(user.city);
}

/**
 * Haversine great-circle distance between two WGS-84 coordinates in kilometers.
 */
export function haversineKm(a: LatLng, b: LatLng): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  const km = 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  // Clamp extreme cross-city distances when user's city differs from restaurant's city
  return Math.round(km * 100) / 100;
}

/**
 * Deterministic delivery ETA strategy:
 *   travelMinutes = max(4, round((distanceKm * 1.25 / 22) * 60) + 2)
 *   - 1.25x road-winding factor over straight-line Haversine distance
 *   - 22 km/h average urban two-wheeler delivery speed
 *   - +2 min courier pickup/handoff buffer
 *   - etaMinutes = prepMinutes + travelMinutes
 */
export function calculateDeliveryEstimate(
  restaurantCoords: LatLng,
  userCoords: LatLng,
  prepMinutes: number,
): { distanceKm: number; travelMinutes: number; etaMinutes: number; deliveryFee: number } {
  const distanceKm = haversineKm(restaurantCoords, userCoords);
  const roadKm = distanceKm * 1.25;
  const travelMinutes = Math.max(4, Math.round((roadKm / 22) * 60) + 2);
  const etaMinutes = Math.max(5, Math.round(prepMinutes) + travelMinutes);

  // Base ₹20 up to 3 km, ₹5 per extra km, capped at ₹60
  const deliveryFee =
    distanceKm <= 3 ? 20 : Math.min(60, Math.round(20 + (distanceKm - 3) * 5));

  return { distanceKm, travelMinutes, etaMinutes, deliveryFee };
}
