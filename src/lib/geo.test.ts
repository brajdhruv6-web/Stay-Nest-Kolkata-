import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDistanceKm,
  formatDistanceLabel,
  matchLocalCoordinates,
  findNearestLocalAreaName,
  resolvePropertyCoordinates,
  resolveReadableLocationName,
  getPropertyAvailability,
} from './geo';
import type { Property } from './types';

function makeProperty(overrides: Partial<Property> = {}): Property {
  return {
    id: 'prop-1',
    title: 'Test PG in Jadavpur',
    type: 'PG',
    location: 'Jadavpur, Kolkata',
    price: 7500,
    amenities: ['Wi-Fi', 'AC'],
    description: 'Clean student stay near Jadavpur University.',
    images: ['property-1'],
    availableFrom: new Date().toISOString(),
    verified: true,
    landlordId: 'landlord-1',
    ...overrides,
  };
}

test('calculateDistanceKm computes accurate Haversine distances and distance-wise ordering', () => {
  const jadavpur = matchLocalCoordinates('Jadavpur, Kolkata');
  const gariahat = matchLocalCoordinates('Gariahat, Kolkata');
  const saltLake = matchLocalCoordinates('Salt Lake Sector V, Kolkata');

  assert.ok(jadavpur && gariahat && saltLake);

  const distJadavpurToGariahat = calculateDistanceKm(jadavpur.lat, jadavpur.lng, gariahat.lat, gariahat.lng);
  const distJadavpurToSaltLake = calculateDistanceKm(jadavpur.lat, jadavpur.lng, saltLake.lat, saltLake.lng);

  assert.ok(distJadavpurToGariahat > 1 && distJadavpurToGariahat < 4, `Expected ~2.2km, got ${distJadavpurToGariahat}`);
  assert.ok(distJadavpurToSaltLake > distJadavpurToGariahat, 'Gariahat must sort closer to Jadavpur than Salt Lake Sector V');
});

test('matchLocalCoordinates prefers specific alias (Salt Lake Sector V over Salt Lake)', () => {
  const sectorV = matchLocalCoordinates('Near Webel More, Salt Lake Sector V, Kolkata');
  const saltLake = matchLocalCoordinates('Salt Lake Block BD, Kolkata');
  assert.ok(sectorV && saltLake);
  assert.notEqual(sectorV.lng, saltLake.lng);
  assert.equal(sectorV.lng, 88.4339);
});

test('resolvePropertyCoordinates prioritizes explicit lat/lng over text fallback', () => {
  const coords = resolvePropertyCoordinates({
    location: 'Jadavpur, Kolkata',
    lat: 22.5922,
    lng: 88.4847,
  });
  assert.deepEqual(coords, { lat: 22.5922, lng: 88.4847 });
});

test('formatDistanceLabel formats meters and kilometers cleanly', () => {
  assert.equal(formatDistanceLabel(0.32), '300 m away');
  assert.equal(formatDistanceLabel(2.46), '2.5 km away');
  assert.equal(formatDistanceLabel(14.8), '15 km away');
  assert.equal(formatDistanceLabel(null), null);
});

test('findNearestLocalAreaName resolves exact area close by and Near <Area> for surrounding spots', () => {
  const exact = findNearestLocalAreaName(22.5535, 88.3526);
  assert.equal(exact, 'Park Street, Kolkata');

  // ~8km east of New Town / Rajarhat where exact micro-locality isn't in list
  const nearby = findNearestLocalAreaName(22.5922, 88.57);
  assert.ok(nearby.startsWith('Near '), `Expected Near <Area> fallback, got "${nearby}"`);
});

test('resolveReadableLocationName returns exact neighbourhood when known and falls back to nearby known area when unnamed', () => {
  const exact = resolveReadableLocationName({
    neighbourhood: 'Sector V',
    city: 'Bidhannagar',
    state: 'West Bengal',
  });
  assert.equal(exact.locationName, 'Sector V, Bidhannagar');
  assert.equal(exact.isExact, true);

  const fallback = resolveReadableLocationName({
    neighbourhood: 'Unnamed Road',
    nearbyKnownArea: 'Salt Lake',
    city: 'Kolkata',
    state: 'West Bengal',
  });
  assert.equal(fallback.locationName, 'Near Salt Lake, Kolkata');
  assert.equal(fallback.isExact, false);
});

test('getPropertyAvailability marks today-available property as Available Now (never wrongly Upcoming)', () => {
  const prop = makeProperty({ availableFrom: new Date().toISOString() });
  const summary = getPropertyAvailability(prop);
  assert.equal(summary.status, 'available');
  assert.equal(summary.isAvailable, true);
  assert.equal(summary.isUpcoming, false);
});

test('getPropertyAvailability tracks booked, limited, and pre-booked states cleanly', () => {
  const bookedProp = makeProperty({ availabilityStatus: 'booked', bookedCount: 2 });
  const bookedSummary = getPropertyAvailability(bookedProp);
  assert.equal(bookedSummary.status, 'booked');
  assert.equal(bookedSummary.isBooked, true);
  assert.equal(bookedSummary.isAvailable, false);
  assert.equal(bookedSummary.label, 'Booked (2)');

  const multiRoomProp = makeProperty({
    rooms: [
      { id: '101', type: 'Single', price: 8000, amenities: ['Wi-Fi'] },
      { id: '102', type: 'Double', price: 6500, amenities: ['Wi-Fi'] },
    ],
    bookedRoomIds: ['101'],
    bookedCount: 1,
  });
  const limitedSummary = getPropertyAvailability(multiRoomProp);
  assert.equal(limitedSummary.status, 'limited');
  assert.equal(limitedSummary.availableRooms, 1);
  assert.equal(limitedSummary.isAvailable, true);
  assert.equal(limitedSummary.isBooked, true);

  const futureDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const preBookedProp = makeProperty({ availableFrom: futureDate, preBookedCount: 3 });
  const upcomingSummary = getPropertyAvailability(preBookedProp);
  assert.equal(upcomingSummary.status, 'upcoming');
  assert.equal(upcomingSummary.isUpcoming, true);
  assert.equal(upcomingSummary.isPreBooked, true);
  assert.equal(upcomingSummary.label, 'Pre-Booked (3)');
});
