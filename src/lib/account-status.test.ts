import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeModerationPlan,
  computeSubscriptionAdjustment,
  evaluateAccountAccess,
  toSafeDate,
} from './account-status';

test('evaluateAccountAccess allows active accounts and blocks permanent deleted/frozen accounts until developer unblocks', () => {
  const now = new Date('2026-12-09T10:00:00.000Z');

  const active = evaluateAccountAccess({ status: 'active' }, now);
  assert.equal(active.allowed, true);
  assert.equal(active.shouldAutoRecover, false);
  assert.equal(active.effectiveStatus, 'active');

  const permDeleted = evaluateAccountAccess({ status: 'deleted' }, now);
  assert.equal(permDeleted.allowed, false);
  assert.equal(permDeleted.isPermanent, true);
  assert.equal(permDeleted.effectiveStatus, 'deleted');
  assert.match(permDeleted.reason, /deleted/i);

  const permFrozen = evaluateAccountAccess({ status: 'frozen' }, now);
  assert.equal(permFrozen.allowed, false);
  assert.equal(permFrozen.isPermanent, true);
  assert.equal(permFrozen.effectiveStatus, 'frozen');
});

test('evaluateAccountAccess enforces timed freeze & timed delete and auto-recovers after expiry', () => {
  const now = new Date('2026-12-09T10:00:00.000Z');
  const futureTs = { toDate: () => new Date('2026-12-16T10:00:00.000Z') };
  const pastTs = { toDate: () => new Date('2026-12-08T10:00:00.000Z') };

  const activeFreeze = evaluateAccountAccess({ status: 'frozen', frozenUntil: futureTs }, now);
  assert.equal(activeFreeze.allowed, false);
  assert.equal(activeFreeze.isPermanent, false);
  assert.equal(activeFreeze.shouldAutoRecover, false);

  const expiredFreeze = evaluateAccountAccess({ status: 'frozen', frozenUntil: pastTs }, now);
  assert.equal(expiredFreeze.allowed, true);
  assert.equal(expiredFreeze.shouldAutoRecover, true);
  assert.equal(expiredFreeze.effectiveStatus, 'active');

  const activeTimedDelete = evaluateAccountAccess({ status: 'deleted', deletedUntil: futureTs }, now);
  assert.equal(activeTimedDelete.allowed, false);
  assert.equal(activeTimedDelete.isPermanent, false);
  assert.equal(activeTimedDelete.effectiveStatus, 'deleted');

  const expiredTimedDelete = evaluateAccountAccess({ status: 'deleted', deletedUntil: pastTs }, now);
  assert.equal(expiredTimedDelete.allowed, true);
  assert.equal(expiredTimedDelete.shouldAutoRecover, true);
  assert.equal(expiredTimedDelete.effectiveStatus, 'active');
});

test('computeModerationPlan handles active (no freeze/delete), timed freeze/delete, permanent mode, and invalid days', () => {
  const now = new Date('2026-12-09T10:00:00.000Z');

  const keepActive = computeModerationPlan({ mode: 'active', permanent: false, durationDays: 0, now });
  assert.equal(keepActive.valid, true);
  assert.equal(keepActive.status, 'active');
  assert.equal(keepActive.untilDate, null);

  const freeze5 = computeModerationPlan({ mode: 'frozen', permanent: false, durationDays: 5, now });
  assert.equal(freeze5.valid, true);
  assert.equal(freeze5.status, 'frozen');
  assert.equal(freeze5.untilDate?.toISOString(), '2026-12-14T10:00:00.000Z');

  const delete10 = computeModerationPlan({ mode: 'deleted', permanent: false, durationDays: 10, now });
  assert.equal(delete10.valid, true);
  assert.equal(delete10.status, 'deleted');
  assert.equal(delete10.untilDate?.toISOString(), '2026-12-19T10:00:00.000Z');

  const deletePerm = computeModerationPlan({ mode: 'deleted', permanent: true, durationDays: 0, now });
  assert.equal(deletePerm.valid, true);
  assert.equal(deletePerm.isPermanent, true);
  assert.equal(deletePerm.untilDate, null);

  const invalidDays = computeModerationPlan({ mode: 'frozen', permanent: false, durationDays: 0, now });
  assert.equal(invalidDays.valid, false);
});

test('computeSubscriptionAdjustment safely extends active/expired/BookNow plans without throwing on malformed timestamps', () => {
  const now = new Date('2026-12-09T10:00:00.000Z');
  const activeExpiry = { toDate: () => new Date('2026-12-12T10:00:00.000Z') };

  // Extends from existing future expiry
  const ext = computeSubscriptionAdjustment({
    operation: 'add',
    days: 7,
    selectedPlan: '1 Week Plan',
    existingPlan: '3 Days',
    existingExpiry: activeExpiry,
    now,
  });
  assert.equal(ext.valid, true);
  assert.equal(ext.planName, '1 Week Plan');
  assert.equal(ext.newExpiryDate.toISOString(), '2026-12-19T10:00:00.000Z');

  // Safely handles malformed timestamp object without throwing
  const malformed = computeSubscriptionAdjustment({
    operation: 'add',
    days: 3,
    selectedPlan: 'Book Now Pass',
    existingPlan: null,
    existingExpiry: { toDate: () => { throw new Error('corrupt'); } } as any,
    now,
  });
  assert.equal(malformed.valid, true);
  assert.equal(malformed.updateBookNowExpires, true);
  assert.equal(malformed.newExpiryDate.toISOString(), '2026-12-12T10:00:00.000Z');

  // Rejects deducting from no subscription
  const badDeduct = computeSubscriptionAdjustment({
    operation: 'deduct',
    days: 2,
    selectedPlan: 'Daily Pass',
    existingPlan: null,
    existingExpiry: null,
    now,
  });
  assert.equal(badDeduct.valid, false);

  // Rejects zero/NaN days
  const badDays = computeSubscriptionAdjustment({
    operation: 'add',
    days: Number.NaN,
    selectedPlan: 'Daily Pass',
    now,
  });
  assert.equal(badDays.valid, false);

  assert.equal(toSafeDate(null), null);
  assert.equal(toSafeDate({ seconds: 1700000000 })?.getTime(), 1700000000000);
});
