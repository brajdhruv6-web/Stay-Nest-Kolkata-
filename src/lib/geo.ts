import type { Property, PropertyAvailabilityStatus } from '@/lib/types';
import type { Timestamp } from 'firebase/firestore';

export interface Coordinates {
  lat: number;
  lng: number;
}

export interface KolkataLocality {
  name: string;
  aliases: string[];
  lat: number;
  lng: number;
}

export const KOLKATA_CENTER: Coordinates = {
  lat: 22.5726,
  lng: 88.3639,
};

/**
 * Accurate coordinates for major Kolkata & Greater Kolkata student/rental hubs.
 * Used for instant coordinate resolution for properties without saved lat/lng
 * and as an offline fallback for reverse geocoding.
 */
export const KOLKATA_LOCALITIES: KolkataLocality[] = [
  { name: 'Salt Lake Sector V, Kolkata', aliases: ['salt lake sector v', 'sector v', 'sector 5', 'webel', 'technopolis'], lat: 22.5726, lng: 88.4339 },
  { name: 'Salt Lake, Kolkata', aliases: ['salt lake', 'bidhannagar', 'karunamoyee', 'city centre 1', 'sector 1', 'sector 2', 'sector 3'], lat: 22.5867, lng: 88.4171 },
  { name: 'New Town, Kolkata', aliases: ['new town', 'newtown', 'action area', 'eco park', 'biswa bangla', 'unitech'], lat: 22.5922, lng: 88.4847 },
  { name: 'Rajarhat, Kolkata', aliases: ['rajarhat', 'chinar park', 'city centre 2', 'narayanpur'], lat: 22.6203, lng: 88.4631 },
  { name: 'Jadavpur, Kolkata', aliases: ['jadavpur', 'jadavpur university', 'sulekha', 'santoshpur', 'baghajatin'], lat: 22.4986, lng: 88.3714 },
  { name: 'Ballygunge, Kolkata', aliases: ['ballygunge', 'ballygunge phari', 'fern road', 'dover lane'], lat: 22.528, lng: 88.3659 },
  { name: 'Gariahat, Kolkata', aliases: ['gariahat', 'golpark', 'dhakuria', 'hindustan park'], lat: 22.5176, lng: 88.3657 },
  { name: 'Park Street, Kolkata', aliases: ['park street', 'camac street', 'free school street', 'maidan'], lat: 22.5535, lng: 88.3526 },
  { name: 'Park Circus, Kolkata', aliases: ['park circus', 'beckbagan', 'quest mall', 'topsia'], lat: 22.5431, lng: 88.3665 },
  { name: 'Sudder Street, Kolkata', aliases: ['sudder street', 'new market', 'lindsay street'], lat: 22.5582, lng: 88.3524 },
  { name: 'Esplanade, Kolkata', aliases: ['esplanade', 'dharmatala', 'chandni chowk', 'bbd bag', 'dalhousie'], lat: 22.5646, lng: 88.3519 },
  { name: 'College Street, Kolkata', aliases: ['college street', 'presidency', 'calcutta university', 'medical college', 'amherst street'], lat: 22.5761, lng: 88.3638 },
  { name: 'Sealdah, Kolkata', aliases: ['sealdah', 'nrs', 'rajabazar', 'entally', 'moulali'], lat: 22.5656, lng: 88.3708 },
  { name: 'Bhawanipur, Kolkata', aliases: ['bhawanipur', 'bhowanipore', 'hazra', 'netaji bhavan', 'elgin', 'kalighat'], lat: 22.5322, lng: 88.3471 },
  { name: 'Alipore, Kolkata', aliases: ['alipore', 'alipur', 'victoria memorial', 'hastings', 'national library'], lat: 22.5313, lng: 88.3309 },
  { name: 'New Alipore, Kolkata', aliases: ['new alipore', 'taratala', 'chetlah', 'chetla'], lat: 22.5105, lng: 88.3338 },
  { name: 'Lake Gardens, Kolkata', aliases: ['lake gardens', 'south city', 'prince anwar shah', 'rabindra sarobar', 'tollygunge circular'], lat: 22.5029, lng: 88.3521 },
  { name: 'Tollygunge, Kolkata', aliases: ['tollygunge', 'mahanayak uttam kumar', 'kudghat', 'regent park', 'bansdroni', 'ranikuthi'], lat: 22.4955, lng: 88.3455 },
  { name: 'Garia, Kolkata', aliases: ['garia', 'narendrapur', 'patuli', 'baishnabghata', 'kavi nazrul', 'shahid khudiram'], lat: 22.466, lng: 88.3935 },
  { name: 'Joka, Kolkata', aliases: ['joka', 'iim calcutta', 'iim kolkata', 'thakurpukur'], lat: 22.4488, lng: 88.3016 },
  { name: 'Behala, Kolkata', aliases: ['behala', 'behala chowrasta', 'parnasree', 'sakherbazar', 'sarsuna'], lat: 22.4981, lng: 88.3168 },
  { name: 'EM Bypass, Kolkata', aliases: ['em bypass', 'ruby', 'kasba', 'anandapur', 'mukundapur', 'science city', 'acropolis'], lat: 22.5162, lng: 88.4017 },
  { name: 'Shyambazar, Kolkata', aliases: ['shyambazar', 'hatibagan', 'maniktala', 'heddua', 'girish park'], lat: 22.6014, lng: 88.3736 },
  { name: 'Bagbazar, Kolkata', aliases: ['bagbazar', 'sovabazar', 'kumartuli', 'ahiritola'], lat: 22.6041, lng: 88.3665 },
  { name: 'Dum Dum, Kolkata', aliases: ['dum dum', 'dumdum', 'airport', 'nagerbazar', 'jessore road', 'baguiati', 'keshtopur', 'lake town', 'bangur'], lat: 22.642, lng: 88.4312 },
  { name: 'Howrah, Kolkata', aliases: ['howrah', 'howrah bridge', 'howrah station', 'shibpur', 'iiest', 'santragachi', 'liluah', 'bally'], lat: 22.5858, lng: 88.3426 },
  { name: 'Ultadanga, Kolkata', aliases: ['ultadanga', 'kankurgachi', 'phoolbagan', 'beliaghata', 'hudco'], lat: 22.5924, lng: 88.3879 },
  { name: 'Barasat, Kolkata', aliases: ['barasat', 'madhyamgram', 'birati', 'barrackpore', 'sodepur', 'belgharia', 'dunlop', 'baranagar'], lat: 22.7228, lng: 88.4804 },
  { name: 'Kalyani, West Bengal', aliases: ['kalyani', 'aiims kalyani', 'iiit kalyani'], lat: 22.9751, lng: 88.4345 },
];

/**
 * Haversine great-circle distance in kilometers.
 */
export function calculateDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371; // Earth radius in km
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function formatDistanceLabel(km: number | null | undefined): string | null {
  if (km === null || km === undefined || !Number.isFinite(km) || km < 0) {
    return null;
  }
  if (km < 1) {
    const meters = Math.max(50, Math.round((km * 1000) / 50) * 50);
    return `${meters} m away`;
  }
  if (km < 10) {
    return `${km.toFixed(1)} km away`;
  }
  return `${Math.round(km)} km away`;
}

/**
 * Resolve coordinates from a free-text address using our Kolkata locality lookup.
 */
export function matchLocalCoordinates(address?: string | null): Coordinates | null {
  if (!address || typeof address !== 'string') return null;
  const normalized = address.toLowerCase().trim();
  if (!normalized) return null;

  // Prefer the longest matching alias so "Salt Lake Sector V" beats "Salt Lake"
  let bestMatch: { coords: Coordinates; length: number } | null = null;
  for (const loc of KOLKATA_LOCALITIES) {
    for (const alias of loc.aliases) {
      if (normalized.includes(alias)) {
        if (!bestMatch || alias.length > bestMatch.length) {
          bestMatch = {
            coords: { lat: loc.lat, lng: loc.lng },
            length: alias.length,
          };
        }
      }
    }
  }

  if (bestMatch) return bestMatch.coords;

  if (normalized.includes('kolkata') || normalized.includes('calcutta')) {
    return KOLKATA_CENTER;
  }

  return null;
}

/**
 * Finds the nearest known Kolkata locality name for a given lat/lng if online reverse geocoding is unavailable
 * or when the exact micro-location is unnamed.
 */
export function findNearestLocalAreaName(lat: number, lng: number): string {
  let closest = KOLKATA_LOCALITIES[0];
  let bestDist = Infinity;
  for (const loc of KOLKATA_LOCALITIES) {
    const d = calculateDistanceKm(lat, lng, loc.lat, loc.lng);
    if (d < bestDist) {
      bestDist = d;
      closest = loc;
    }
  }
  if (bestDist <= 3.5) {
    return closest.name;
  }
  if (bestDist <= 55) {
    const shortArea = closest.name.split(',')[0].trim();
    const cityPart = closest.name.split(',')[1]?.trim() || 'Kolkata';
    return `Near ${shortArea}, ${cityPart}`;
  }
  return `${lat.toFixed(3)}°N, ${lng.toFixed(3)}°E`;
}

export interface RawLocationParts {
  neighbourhood?: string;
  suburb?: string;
  locality?: string;
  road?: string;
  nearbyKnownArea?: string;
  city?: string;
  town?: string;
  stateDistrict?: string;
  state?: string;
}

function isGenericOrUnnamedPlace(value: string | undefined): boolean {
  if (!value) return true;
  const cleaned = value.trim().toLowerCase();
  if (!cleaned || cleaned.length < 2) return true;
  if (/^\d+$/.test(cleaned)) return true; // pure postal/ward numbers
  if (cleaned === 'unnamed road' || cleaned === 'unknown' || cleaned === 'india') return true;
  return false;
}

/**
 * Resolves the cleanest human-readable exact location name from geocoder fields.
 * If an exact neighbourhood/suburb/locality is unknown, gracefully falls back
 * to a known surrounding area ("Near <Known Area>, <City>").
 */
export function resolveReadableLocationName(parts: RawLocationParts): {
  locationName: string;
  area: string;
  city: string;
  state: string;
  isExact: boolean;
} {
  const exactCandidates = [parts.neighbourhood, parts.suburb, parts.locality, parts.road];
  const exactArea = exactCandidates.find((c) => !isGenericOrUnnamedPlace(c))?.trim() || '';

  const cityCandidates = [parts.city, parts.town, parts.stateDistrict];
  const cleanCity = cityCandidates.find((c) => !isGenericOrUnnamedPlace(c))?.trim() || '';
  const state = (!isGenericOrUnnamedPlace(parts.state) ? parts.state!.trim() : '') || '';
  const knownNearby = !isGenericOrUnnamedPlace(parts.nearbyKnownArea)
    ? parts.nearbyKnownArea!.trim()
    : '';

  if (exactArea && cleanCity && exactArea.toLowerCase() !== cleanCity.toLowerCase()) {
    return {
      locationName: `${exactArea}, ${cleanCity}`,
      area: exactArea,
      city: cleanCity,
      state,
      isExact: true,
    };
  }

  if (exactArea) {
    return {
      locationName: state && exactArea.toLowerCase() !== state.toLowerCase() ? `${exactArea}, ${state}` : exactArea,
      area: exactArea,
      city: cleanCity || exactArea,
      state,
      isExact: true,
    };
  }

  if (knownNearby) {
    const label = knownNearby.toLowerCase().startsWith('near ') ? knownNearby : `Near ${knownNearby}`;
    if (cleanCity && !knownNearby.toLowerCase().includes(cleanCity.toLowerCase())) {
      return {
        locationName: `${label}, ${cleanCity}`,
        area: label,
        city: cleanCity,
        state,
        isExact: false,
      };
    }
    return {
      locationName: label,
      area: label,
      city: cleanCity || knownNearby,
      state,
      isExact: false,
    };
  }

  if (cleanCity) {
    return {
      locationName: state && cleanCity.toLowerCase() !== state.toLowerCase() ? `${cleanCity}, ${state}` : cleanCity,
      area: cleanCity,
      city: cleanCity,
      state,
      isExact: false,
    };
  }

  return {
    locationName: state || '',
    area: state || '',
    city: state || '',
    state,
    isExact: false,
  };
}

/**
 * Resolves the best coordinates for a property: stored lat/lng first, then locality match, then Kolkata center.
 */
export function resolvePropertyCoordinates(property: Pick<Property, 'lat' | 'lng' | 'location'>): Coordinates | null {
  if (
    typeof property.lat === 'number' &&
    typeof property.lng === 'number' &&
    Number.isFinite(property.lat) &&
    Number.isFinite(property.lng) &&
    (property.lat !== 0 || property.lng !== 0)
  ) {
    return { lat: property.lat, lng: property.lng };
  }
  return matchLocalCoordinates(property.location);
}

/**
 * Safely parse Firestore Timestamp / Date / ISO string into a valid Date.
 */
export function parseSafeDate(value: Timestamp | Date | string | null | undefined): Date | null {
  if (!value) return null;
  if (typeof (value as Timestamp)?.toDate === 'function') {
    const d = (value as Timestamp).toDate();
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  const parsed = new Date(value as string);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export interface PropertyAvailabilitySummary {
  status: PropertyAvailabilityStatus | 'upcoming';
  label: string;
  detail: string;
  isAvailable: boolean;
  isBooked: boolean;
  isPreBooked: boolean;
  isUpcoming: boolean;
  bookedCount: number;
  preBookedCount: number;
  totalRooms: number;
  availableRooms: number | null;
}

/**
 * Computes consistent live availability state for a property card / detail page / nearby summary.
 */
export function getPropertyAvailability(property: Property): PropertyAvailabilitySummary {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const availableDate = parseSafeDate(property.availableFrom);
  // Only mark upcoming if strictly after today
  const isUpcoming = Boolean(availableDate && availableDate.getTime() > startOfToday.getTime() + 24 * 60 * 60 * 1000 - 1);

  const bookedCount = Math.max(0, Number(property.bookedCount || 0));
  const preBookedCount = Math.max(0, Number(property.preBookedCount || 0));
  const totalRooms = Array.isArray(property.rooms) ? property.rooms.length : 0;
  const bookedRoomIds = Array.isArray(property.bookedRoomIds) ? property.bookedRoomIds : [];

  const explicitStatus = property.availabilityStatus;

  if (explicitStatus === 'booked') {
    return {
      status: 'booked',
      label: bookedCount > 0 ? `Booked (${bookedCount})` : 'Booked',
      detail: 'Currently booked',
      isAvailable: false,
      isBooked: true,
      isPreBooked: preBookedCount > 0,
      isUpcoming,
      bookedCount,
      preBookedCount,
      totalRooms,
      availableRooms: totalRooms > 0 ? 0 : null,
    };
  }

  if (totalRooms > 0) {
    const occupiedRooms = Math.min(
      totalRooms,
      Math.max(bookedRoomIds.length, explicitStatus === 'limited' ? Math.max(1, totalRooms - 1) : bookedCount)
    );
    const availableRooms = Math.max(0, totalRooms - occupiedRooms);

    if (availableRooms === 0) {
      return {
        status: 'booked',
        label: `Booked (${bookedCount || totalRooms})`,
        detail: `All ${totalRooms} rooms booked`,
        isAvailable: false,
        isBooked: true,
        isPreBooked: preBookedCount > 0,
        isUpcoming,
        bookedCount: bookedCount || totalRooms,
        preBookedCount,
        totalRooms,
        availableRooms: 0,
      };
    }

    if (isUpcoming) {
      return {
        status: 'upcoming',
        label: preBookedCount > 0 ? `Pre-Booked (${preBookedCount})` : 'Upcoming',
        detail: `${availableRooms} of ${totalRooms} rooms opening soon`,
        isAvailable: true,
        isBooked: bookedCount > 0,
        isPreBooked: preBookedCount > 0,
        isUpcoming: true,
        bookedCount,
        preBookedCount,
        totalRooms,
        availableRooms,
      };
    }

    if (explicitStatus === 'limited' || availableRooms < totalRooms) {
      return {
        status: 'limited',
        label: `${availableRooms} ${availableRooms === 1 ? 'Room' : 'Rooms'} Left`,
        detail: bookedCount > 0 ? `${bookedCount} booked • ${availableRooms} available` : `Limited availability`,
        isAvailable: true,
        isBooked: bookedCount > 0,
        isPreBooked: preBookedCount > 0,
        isUpcoming: false,
        bookedCount,
        preBookedCount,
        totalRooms,
        availableRooms,
      };
    }

    return {
      status: 'available',
      label: `Available • ${totalRooms} ${totalRooms === 1 ? 'Room' : 'Rooms'}`,
      detail: 'Ready to book now',
      isAvailable: true,
      isBooked: false,
      isPreBooked: preBookedCount > 0,
      isUpcoming: false,
      bookedCount,
      preBookedCount,
      totalRooms,
      availableRooms,
    };
  }

  // Single-unit property (Room without sub-rooms)
  if (isUpcoming) {
    return {
      status: 'upcoming',
      label: preBookedCount > 0 ? `Pre-Booked (${preBookedCount})` : 'Upcoming',
      detail: preBookedCount > 0 ? `${preBookedCount} pre-booking${preBookedCount > 1 ? 's' : ''}` : 'Available for pre-booking',
      isAvailable: true,
      isBooked: bookedCount > 0,
      isPreBooked: preBookedCount > 0,
      isUpcoming: true,
      bookedCount,
      preBookedCount,
      totalRooms: 0,
      availableRooms: null,
    };
  }

  if (bookedCount > 0) {
    return {
      status: explicitStatus === 'limited' ? 'limited' : 'booked',
      label: `Booked (${bookedCount})`,
      detail: `${bookedCount} active booking${bookedCount > 1 ? 's' : ''}`,
      isAvailable: explicitStatus === 'available' || explicitStatus === 'limited',
      isBooked: true,
      isPreBooked: preBookedCount > 0,
      isUpcoming: false,
      bookedCount,
      preBookedCount,
      totalRooms: 0,
      availableRooms: null,
    };
  }

  if (explicitStatus === 'limited') {
    return {
      status: 'limited',
      label: 'Limited Availability',
      detail: 'Filling fast',
      isAvailable: true,
      isBooked: false,
      isPreBooked: preBookedCount > 0,
      isUpcoming: false,
      bookedCount: 0,
      preBookedCount,
      totalRooms: 0,
      availableRooms: null,
    };
  }

  return {
    status: 'available',
    label: 'Available Now',
    detail: 'Ready for immediate move-in',
    isAvailable: true,
    isBooked: false,
    isPreBooked: preBookedCount > 0,
    isUpcoming: false,
    bookedCount: 0,
    preBookedCount,
    totalRooms: 0,
    availableRooms: null,
  };
}
