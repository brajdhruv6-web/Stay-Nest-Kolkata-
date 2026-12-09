import { NextRequest, NextResponse } from 'next/server';
import {
  calculateDistanceKm,
  findNearestLocalAreaName,
  KOLKATA_LOCALITIES,
  matchLocalCoordinates,
  resolveReadableLocationName,
} from '@/lib/geo';

export const dynamic = 'force-dynamic';

interface ReverseGeocodeResult {
  locationName: string;
  area: string;
  city: string;
  state: string;
  lat: number;
  lng: number;
  isExact: boolean;
  source: 'google' | 'nominatim' | 'bigdatacloud' | 'local';
}

function getGoogleMapsServerKey(): string {
  return (
    process.env.GOOGLE_MAPS_API_KEY ||
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ||
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    process.env.MAPS_API_KEY ||
    process.env.NEXT_PUBLIC_MAPS_API_KEY ||
    ''
  ).trim();
}

async function reverseGeocodeViaGoogleMaps(
  lat: number,
  lng: number
): Promise<ReverseGeocodeResult | null> {
  const apiKey = getGoogleMapsServerKey();
  if (!apiKey) return null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    // Server-side Geocoding REST API (per Google Maps Platform guidelines)
    const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${encodeURIComponent(
      `${lat},${lng}`
    )}&language=en&region=in&key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.status !== 'OK' || !Array.isArray(data?.results) || data.results.length === 0) {
      return null;
    }

    const components: Array<{ long_name: string; types: string[] }> =
      data.results[0]?.address_components || [];
    const pick = (...types: string[]) =>
      components.find((c) => types.some((t) => c.types?.includes(t)))?.long_name;

    const built = resolveReadableLocationName({
      neighbourhood: pick('neighborhood', 'sublocality_level_2', 'sublocality_level_3'),
      suburb: pick('sublocality_level_1', 'sublocality'),
      locality: pick('locality'),
      road: pick('route'),
      nearbyKnownArea: getNearbyKnownKolkataArea(lat, lng),
      city: pick('locality', 'administrative_area_level_2'),
      stateDistrict: pick('administrative_area_level_2'),
      state: pick('administrative_area_level_1'),
    });

    if (!built.locationName) return null;
    return {
      ...built,
      lat,
      lng,
      source: 'google',
    };
  } catch {
    return null;
  }
}

function getNearbyKnownKolkataArea(lat: number, lng: number): string | undefined {
  let closest = KOLKATA_LOCALITIES[0];
  let bestDist = Infinity;
  for (const loc of KOLKATA_LOCALITIES) {
    const d = calculateDistanceKm(lat, lng, loc.lat, loc.lng);
    if (d < bestDist) {
      bestDist = d;
      closest = loc;
    }
  }
  if (bestDist <= 55) {
    return closest.name.split(',')[0].trim();
  }
  return undefined;
}

async function reverseGeocodeViaBigDataCloud(
  lat: number,
  lng: number
): Promise<ReverseGeocodeResult | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(
      lat
    )}&longitude=${encodeURIComponent(lng)}&localityLanguage=en`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();

    const adminList = Array.isArray(data?.localityInfo?.administrative)
      ? data.localityInfo.administrative
      : [];
    const informativeList = Array.isArray(data?.localityInfo?.informative)
      ? data.localityInfo.informative
      : [];

    const fineAdmin = adminList
      .filter((item: any) => typeof item?.name === 'string' && Number(item?.order) >= 7)
      .sort((a: any, b: any) => Number(b.order || 0) - Number(a.order || 0))[0]?.name;

    const midAdmin = adminList
      .filter(
        (item: any) =>
          typeof item?.name === 'string' &&
          Number(item?.order) >= 5 &&
          Number(item?.order) <= 6
      )
      .sort((a: any, b: any) => Number(b.order || 0) - Number(a.order || 0))[0]?.name;

    const nearbyInformative = informativeList.find(
      (item: any) =>
        typeof item?.name === 'string' &&
        item.name.trim().length > 2 &&
        !/^(asia|india|utc|gmt|time zone|indian)/i.test(item.name.trim()) &&
        !/postal|zip|code/i.test(String(item?.description || ''))
    )?.name;

    const built = resolveReadableLocationName({
      neighbourhood: fineAdmin,
      locality: data?.locality,
      nearbyKnownArea: midAdmin || nearbyInformative || getNearbyKnownKolkataArea(lat, lng),
      city: data?.city,
      state: data?.principalSubdivision,
    });

    if (!built.locationName) return null;
    return {
      ...built,
      lat,
      lng,
      source: 'bigdatacloud',
    };
  } catch {
    return null;
  }
}

async function reverseGeocodeViaNominatim(
  lat: number,
  lng: number,
  zoom: number
): Promise<ReverseGeocodeResult | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      lat
    )}&lon=${encodeURIComponent(lng)}&zoom=${zoom}&addressdetails=1`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'StayNestKolkata/1.0 (location-resolver)',
      },
      cache: 'no-store',
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.error) return null;
    const addr = data?.address || {};

    const built = resolveReadableLocationName({
      neighbourhood:
        addr.neighbourhood ||
        addr.quarter ||
        addr.residential ||
        addr.hamlet ||
        addr.allotments,
      suburb: addr.suburb || addr.city_district || addr.village || addr.borough,
      locality: addr.town || addr.municipality || addr.county,
      road: zoom >= 17 ? addr.road : undefined,
      nearbyKnownArea: getNearbyKnownKolkataArea(lat, lng),
      city: addr.city || addr.town || addr.municipality,
      stateDistrict: addr.state_district || addr.county,
      state: addr.state,
    });

    if (!built.locationName) return null;
    return {
      ...built,
      lat,
      lng,
      source: 'nominatim',
    };
  } catch {
    return null;
  }
}

async function forwardGeocodeAddress(address: string) {
  const localMatch = matchLocalCoordinates(address);
  if (localMatch) {
    return {
      lat: localMatch.lat,
      lng: localMatch.lng,
      formattedName: address.trim(),
      source: 'local',
    };
  }

  const googleKey = getGoogleMapsServerKey();
  if (googleKey) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      const query = address.toLowerCase().includes('india') ? address : `${address}, India`;
      const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(
        query
      )}&language=en&region=in&key=${encodeURIComponent(googleKey)}`;
      const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json();
        const hit = data?.status === 'OK' ? data?.results?.[0] : null;
        const lat = Number(hit?.geometry?.location?.lat);
        const lng = Number(hit?.geometry?.location?.lng);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          return {
            lat,
            lng,
            formattedName: hit.formatted_address || address.trim(),
            source: 'google',
          };
        }
      }
    } catch {
      // Fallback to Nominatim below
    }
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const query = address.toLowerCase().includes('india')
      ? address
      : `${address}, Kolkata, West Bengal, India`;
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(
      query
    )}&limit=1`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'StayNestKolkata/1.0 (location-resolver)',
      },
      cache: 'no-store',
    });
    clearTimeout(timer);
    if (res.ok) {
      const results = await res.json();
      if (Array.isArray(results) && results[0]) {
        const lat = Number(results[0].lat);
        const lng = Number(results[0].lon);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          return {
            lat,
            lng,
            formattedName: results[0].display_name || address.trim(),
            source: 'nominatim',
          };
        }
      }
    }
  } catch {
    // fallback below
  }

  return null;
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const latParam = searchParams.get('lat');
  const lngParam = searchParams.get('lng');
  const addressParam = searchParams.get('address');

  // Reverse geocoding: lat + lng -> exact location name or known surrounding area
  if (latParam !== null && lngParam !== null) {
    const lat = Number(latParam);
    const lng = Number(lngParam);

    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      return NextResponse.json(
        { error: 'Invalid latitude or longitude coordinates.' },
        { status: 400 }
      );
    }

    // 0. Try Google Maps Geocoding REST API first when configured
    const googleResult = await reverseGeocodeViaGoogleMaps(lat, lng);
    if (googleResult && googleResult.locationName) {
      return NextResponse.json(googleResult);
    }

    // 1. Try high-precision Nominatim (zoom=18) for exact neighbourhood/suburb/village/road
    const exactNom = await reverseGeocodeViaNominatim(lat, lng, 18);
    if (exactNom && exactNom.isExact) {
      return NextResponse.json(exactNom);
    }

    // 2. If exact micro-location is unknown, try broader surrounding known area via BigDataCloud & Nominatim zoom=14
    const [bdcResult, areaNom] = await Promise.all([
      reverseGeocodeViaBigDataCloud(lat, lng),
      reverseGeocodeViaNominatim(lat, lng, 14),
    ]);

    if (bdcResult && bdcResult.locationName) {
      return NextResponse.json(bdcResult);
    }
    if (areaNom && areaNom.locationName) {
      return NextResponse.json(areaNom);
    }
    if (exactNom && exactNom.locationName) {
      return NextResponse.json(exactNom);
    }

    // 3. Offline/last-resort fallback: nearest known Kolkata locality ("Near <Area>, Kolkata")
    const fallbackName = findNearestLocalAreaName(lat, lng);
    const [area, city = 'Kolkata'] = fallbackName.split(',').map((s) => s.trim());
    return NextResponse.json({
      locationName: fallbackName,
      area,
      city,
      state: 'West Bengal',
      lat,
      lng,
      isExact: !fallbackName.startsWith('Near '),
      source: 'local',
    });
  }

  // Forward geocoding: address -> { lat, lng }
  if (addressParam && addressParam.trim().length >= 2) {
    const cleanAddress = addressParam.trim().slice(0, 200);
    const result = await forwardGeocodeAddress(cleanAddress);
    if (result) {
      return NextResponse.json(result);
    }
    return NextResponse.json(
      { error: 'Could not resolve coordinates for this address.' },
      { status: 404 }
    );
  }

  return NextResponse.json(
    { error: 'Provide either lat & lng query parameters or an address parameter.' },
    { status: 400 }
  );
}
