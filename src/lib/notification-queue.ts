import { calculateDistanceKm, matchLocalCoordinates } from './geo';

export const MAX_VISIBLE_NOTIFICATION_SLOTS = 3;

export type UnifiedNotificationSource = 'account' | 'nearby_listing' | 'app_update' | 'announcement';

export interface UnifiedNotificationItem {
  id: string;
  title: string;
  message: string;
  type: string;
  source: UnifiedNotificationSource;
  actionUrl?: string;
  read?: boolean;
  createdAtMs: number;
  distanceKm?: number | null;
  propertyLocation?: string;
  isAppUpdateTrigger?: boolean;
}

export interface RollingSlotTransition {
  /** Number of new items arriving that replace older slots (0..3) */
  incomingCount: number;
  /** The final 3 (or fewer) slots to settle into after replacement */
  nextSlots: UnifiedNotificationItem[];
  /** Previous visible items that are being displaced out during the animated swap */
  outgoingItems: UnifiedNotificationItem[];
  /** New incoming items that animate in to replace the displaced slots */
  incomingItems: UnifiedNotificationItem[];
  /** True when at least 1 previously visible slot is being replaced by a new item */
  hasReplacement: boolean;
}

/**
 * Computes the 3-slot rolling notification replacement transition:
 * - Always keeps at most 3 slots in the primary notification view.
 * - When 1 new notification arrives, 1 older slot is replaced.
 * - When 2 new notifications arrive, 2 older slots are replaced.
 * - When 3 (or more) new notifications arrive, all 3 older slots are replaced.
 */
export function computeRollingNotificationTransition(
  previousSlotIds: string[],
  latestSortedItems: UnifiedNotificationItem[],
  maxSlots: number = MAX_VISIBLE_NOTIFICATION_SLOTS
): RollingSlotTransition {
  const nextSlots = latestSortedItems.slice(0, maxSlots);

  if (previousSlotIds.length === 0) {
    return {
      incomingCount: 0,
      nextSlots,
      outgoingItems: [],
      incomingItems: [],
      hasReplacement: false,
    };
  }

  const prevSet = new Set(previousSlotIds.slice(0, maxSlots));
  const incomingItems = nextSlots.filter((item) => !prevSet.has(item.id));
  const incomingCount = Math.min(maxSlots, incomingItems.length);

  if (incomingCount === 0) {
    return {
      incomingCount: 0,
      nextSlots,
      outgoingItems: [],
      incomingItems: [],
      hasReplacement: false,
    };
  }

  const nextIdSet = new Set(nextSlots.map((item) => item.id));
  const itemById = new Map(latestSortedItems.map((item) => [item.id, item]));

  // Find which previously-shown items are being pushed out by the incoming notifications
  const displacedFromPrev: UnifiedNotificationItem[] = [];
  for (const oldId of previousSlotIds.slice(0, maxSlots)) {
    if (!nextIdSet.has(oldId)) {
      const found = itemById.get(oldId);
      if (found) {
        displacedFromPrev.push(found);
      }
    }
  }

  return {
    incomingCount,
    nextSlots,
    outgoingItems: displacedFromPrev.slice(0, incomingCount),
    incomingItems: incomingItems.slice(0, maxSlots),
    hasReplacement: incomingCount > 0,
  };
}

/**
 * Evaluates whether a `new_listing` announcement is nearby a user's coordinates
 * and computes the human-readable distance in kilometers.
 *
 * Compulsory rule:
 * - If the listing has coordinates (explicit lat/lng or matched Kolkata locality), calculate real distance.
 * - Users within `radiusKm` (default 25 km — covers Greater Kolkata) see the exact distance badge.
 * - If the user is browsing remotely from outside Kolkata (distance > 120 km) or GPS isn't granted,
 *   still include Kolkata listings so compulsory new-property alerts are never silently dropped.
 */
export function evaluateNearbyListingNotification(params: {
  propertyLocation?: string;
  propertyLat?: number | null;
  propertyLng?: number | null;
  message?: string;
  userCoords: { lat: number; lng: number } | null;
  radiusKm?: number;
}): { shouldShow: boolean; distanceKm: number | null } {
  const { propertyLocation, propertyLat, propertyLng, message, userCoords, radiusKm = 25 } = params;

  let listingCoords: { lat: number; lng: number } | null = null;
  if (
    typeof propertyLat === 'number' &&
    Number.isFinite(propertyLat) &&
    typeof propertyLng === 'number' &&
    Number.isFinite(propertyLng)
  ) {
    listingCoords = { lat: propertyLat, lng: propertyLng };
  } else {
    listingCoords = matchLocalCoordinates(`${propertyLocation || ''} ${message || ''}`);
  }

  if (!userCoords || !listingCoords) {
    return { shouldShow: true, distanceKm: null };
  }

  const dist = calculateDistanceKm(
    userCoords.lat,
    userCoords.lng,
    listingCoords.lat,
    listingCoords.lng
  );

  // Within nearby metro radius -> compulsory nearby match with exact distance
  if (dist <= radiusKm) {
    return { shouldShow: true, distanceKm: dist };
  }

  // If user is browsing from far outside Kolkata (e.g. traveling / preview / VPN), still show new Kolkata listings
  if (dist > 120) {
    return { shouldShow: true, distanceKm: null };
  }

  return { shouldShow: false, distanceKm: dist };
}
