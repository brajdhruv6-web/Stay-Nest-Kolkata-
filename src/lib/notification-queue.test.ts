import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeRollingNotificationTransition,
  evaluateNearbyListingNotification,
  type UnifiedNotificationItem,
} from './notification-queue';
import { resolveActivePremiumTheme } from './premium-themes';

function makeNotif(id: string, createdAtMs: number): UnifiedNotificationItem {
  return {
    id,
    title: `Title ${id}`,
    message: `Message ${id}`,
    type: 'account',
    source: 'account',
    createdAtMs,
  };
}

describe('computeRollingNotificationTransition (3-slot rolling replacement)', () => {
  it('replaces 1 slot when 1 new notification arrives', () => {
    const prev = ['n3', 'n2', 'n1'];
    const latest = [
      makeNotif('n4', 400),
      makeNotif('n3', 300),
      makeNotif('n2', 200),
      makeNotif('n1', 100),
    ];

    const res = computeRollingNotificationTransition(prev, latest);
    assert.equal(res.hasReplacement, true);
    assert.equal(res.incomingCount, 1);
    assert.deepEqual(res.incomingItems.map((i) => i.id), ['n4']);
    assert.deepEqual(res.outgoingItems.map((i) => i.id), ['n1']);
    assert.deepEqual(res.nextSlots.map((i) => i.id), ['n4', 'n3', 'n2']);
  });

  it('replaces 2 slots when 2 new notifications arrive', () => {
    const prev = ['n3', 'n2', 'n1'];
    const latest = [
      makeNotif('n5', 500),
      makeNotif('n4', 400),
      makeNotif('n3', 300),
      makeNotif('n2', 200),
      makeNotif('n1', 100),
    ];

    const res = computeRollingNotificationTransition(prev, latest);
    assert.equal(res.hasReplacement, true);
    assert.equal(res.incomingCount, 2);
    assert.deepEqual(res.incomingItems.map((i) => i.id), ['n5', 'n4']);
    assert.deepEqual(res.outgoingItems.map((i) => i.id), ['n2', 'n1']);
    assert.deepEqual(res.nextSlots.map((i) => i.id), ['n5', 'n4', 'n3']);
  });

  it('replaces all 3 slots when 3 or more new notifications arrive', () => {
    const prev = ['n3', 'n2', 'n1'];
    const latest = [
      makeNotif('n6', 600),
      makeNotif('n5', 500),
      makeNotif('n4', 400),
      makeNotif('n3', 300),
      makeNotif('n2', 200),
      makeNotif('n1', 100),
    ];

    const res = computeRollingNotificationTransition(prev, latest);
    assert.equal(res.hasReplacement, true);
    assert.equal(res.incomingCount, 3);
    assert.deepEqual(res.incomingItems.map((i) => i.id), ['n6', 'n5', 'n4']);
    assert.deepEqual(res.outgoingItems.map((i) => i.id), ['n3', 'n2', 'n1']);
    assert.deepEqual(res.nextSlots.map((i) => i.id), ['n6', 'n5', 'n4']);
  });

  it('does not trigger replacement when no new notifications have arrived', () => {
    const prev = ['n3', 'n2', 'n1'];
    const latest = [makeNotif('n3', 300), makeNotif('n2', 200), makeNotif('n1', 100)];
    const res = computeRollingNotificationTransition(prev, latest);
    assert.equal(res.hasReplacement, false);
    assert.equal(res.incomingCount, 0);
  });
});

describe('evaluateNearbyListingNotification', () => {
  it('computes nearby distance for Kolkata listings within metro radius', () => {
    const result = evaluateNearbyListingNotification({
      propertyLocation: 'Salt Lake Sector V, Kolkata',
      userCoords: { lat: 22.5726, lng: 88.4312 },
    });
    assert.equal(result.shouldShow, true);
    assert.ok(typeof result.distanceKm === 'number' && result.distanceKm < 5);
  });

  it('still shows compulsory new Kolkata listings when user has no GPS coordinates', () => {
    const result = evaluateNearbyListingNotification({
      propertyLocation: 'Park Street, Kolkata',
      userCoords: null,
    });
    assert.equal(result.shouldShow, true);
  });
});

describe('resolveActivePremiumTheme (3 distinct styles + default when unsubscribed)', () => {
  const futureDate = new Date(Date.now() + 86_400_000);
  const pastDate = new Date(Date.now() - 86_400_000);

  it('returns null (default standard theme) when no subscription or expired', () => {
    assert.equal(resolveActivePremiumTheme(null), null);
    assert.equal(
      resolveActivePremiumTheme({ subscriptionPlan: '1 Week Plan', subscriptionExpires: pastDate }),
      null
    );
  });

  it('maps each of the 3 full plans to its distinct theme tier', () => {
    assert.equal(
      resolveActivePremiumTheme({ subscriptionPlan: 'Daily Pass', subscriptionExpires: futureDate }),
      'daily'
    );
    assert.equal(
      resolveActivePremiumTheme({ subscriptionPlan: '3 Days', subscriptionExpires: futureDate }),
      'three-days'
    );
    assert.equal(
      resolveActivePremiumTheme({ subscriptionPlan: '1 Week Plan', subscriptionExpires: futureDate }),
      'one-week'
    );
  });

  it('returns null when user account is frozen', () => {
    assert.equal(
      resolveActivePremiumTheme({
        status: 'frozen',
        subscriptionPlan: '1 Week Plan',
        subscriptionExpires: futureDate,
      }),
      null
    );
  });
});
