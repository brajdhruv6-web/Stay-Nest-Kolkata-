import type { SubscriptionPlanName } from './types';

export type AccountStatus = 'active' | 'frozen' | 'deleted';

export type ModerationActionMode = 'active' | 'frozen' | 'deleted';

export interface TimestampLike {
  toDate?: () => Date;
  seconds?: number;
  nanoseconds?: number;
}

export interface AccountAccessInput {
  status?: AccountStatus | string | null;
  frozenUntil?: TimestampLike | Date | string | number | null;
  deletedUntil?: TimestampLike | Date | string | number | null;
}

export interface AccountAccessEvaluation {
  effectiveStatus: AccountStatus;
  allowed: boolean;
  shouldAutoRecover: boolean;
  blockedUntil: Date | null;
  isPermanent: boolean;
  reason: string;
}

/**
 * Safely converts a Firestore Timestamp, Date, ISO string, or epoch ms into a valid Date or null.
 * Never throws on malformed or partial Firestore fields.
 */
export function toSafeDate(value: TimestampLike | Date | string | number | null | undefined): Date | null {
  if (!value) return null;
  try {
    if (value instanceof Date) {
      return Number.isFinite(value.getTime()) ? value : null;
    }
    if (typeof value === 'object' && typeof value.toDate === 'function') {
      const d = value.toDate();
      return d instanceof Date && Number.isFinite(d.getTime()) ? d : null;
    }
    if (typeof value === 'object' && typeof value.seconds === 'number' && Number.isFinite(value.seconds)) {
      const d = new Date(value.seconds * 1000);
      return Number.isFinite(d.getTime()) ? d : null;
    }
    if (typeof value === 'string' || typeof value === 'number') {
      const d = new Date(value);
      return Number.isFinite(d.getTime()) ? d : null;
    }
  } catch {
    return null;
  }
  return null;
}

export function addCalendarDays(baseDate: Date, days: number): Date {
  const safeBase = Number.isFinite(baseDate.getTime()) ? baseDate.getTime() : Date.now();
  const safeDays = Number.isFinite(days) ? days : 0;
  return new Date(safeBase + safeDays * 24 * 60 * 60 * 1000);
}

/**
 * Evaluates whether a user account may sign in / stay signed in.
 * Supports:
 * - active accounts -> allowed
 * - timed freeze (frozenUntil > now) -> blocked until frozenUntil; once expired -> auto-recover
 * - permanent freeze (status === 'frozen' without frozenUntil) -> blocked until developer unblocks
 * - timed delete/block (deletedUntil > now) -> blocked until deletedUntil; once expired -> auto-recover
 * - permanent delete/block (status === 'deleted' without deletedUntil) -> blocked until developer unblocks
 */
export function evaluateAccountAccess(
  profile: AccountAccessInput | null | undefined,
  now: Date = new Date()
): AccountAccessEvaluation {
  const rawStatus = profile?.status || 'active';

  if (rawStatus === 'frozen') {
    const until = toSafeDate(profile?.frozenUntil);
    if (until) {
      if (until.getTime() > now.getTime()) {
        return {
          effectiveStatus: 'frozen',
          allowed: false,
          shouldAutoRecover: false,
          blockedUntil: until,
          isPermanent: false,
          reason: `Your account is frozen until ${until.toLocaleDateString('en-IN', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
          })}.`,
        };
      }
      return {
        effectiveStatus: 'active',
        allowed: true,
        shouldAutoRecover: true,
        blockedUntil: null,
        isPermanent: false,
        reason: '',
      };
    }

    return {
      effectiveStatus: 'frozen',
      allowed: false,
      shouldAutoRecover: false,
      blockedUntil: null,
      isPermanent: true,
      reason: 'Your account is currently frozen by the developer. Please contact support to restore access.',
    };
  }

  if (rawStatus === 'deleted') {
    const until = toSafeDate(profile?.deletedUntil);
    if (until) {
      if (until.getTime() > now.getTime()) {
        return {
          effectiveStatus: 'deleted',
          allowed: false,
          shouldAutoRecover: false,
          blockedUntil: until,
          isPermanent: false,
          reason: `Your account is temporarily deleted/suspended until ${until.toLocaleDateString('en-IN', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
          })}.`,
        };
      }
      return {
        effectiveStatus: 'active',
        allowed: true,
        shouldAutoRecover: true,
        blockedUntil: null,
        isPermanent: false,
        reason: '',
      };
    }

    return {
      effectiveStatus: 'deleted',
      allowed: false,
      shouldAutoRecover: false,
      blockedUntil: null,
      isPermanent: true,
      reason: 'This account has been deleted by the developer. Contact support to request account recovery.',
    };
  }

  return {
    effectiveStatus: 'active',
    allowed: true,
    shouldAutoRecover: false,
    blockedUntil: null,
    isPermanent: false,
    reason: '',
  };
}

export interface ModerationPlanResult {
  valid: boolean;
  error?: string;
  status: AccountStatus;
  untilDate: Date | null;
  isPermanent: boolean;
  durationDays: number | null;
}

/**
 * Validates and computes the target moderation state chosen by the developer:
 * - 'active': No freeze or delete / Unblock and restore full access
 * - 'frozen': Freeze for N days (1–3650) or permanent
 * - 'deleted': Delete/block for N days (1–3650) or permanent (always recoverable by developer)
 */
export function computeModerationPlan(params: {
  mode: ModerationActionMode;
  permanent: boolean;
  durationDays: number;
  now?: Date;
}): ModerationPlanResult {
  const now = params.now ?? new Date();

  if (params.mode === 'active') {
    return {
      valid: true,
      status: 'active',
      untilDate: null,
      isPermanent: false,
      durationDays: null,
    };
  }

  if (params.permanent) {
    return {
      valid: true,
      status: params.mode,
      untilDate: null,
      isPermanent: true,
      durationDays: null,
    };
  }

  const parsedDays = Math.floor(Number(params.durationDays));
  if (!Number.isFinite(parsedDays) || parsedDays < 1 || parsedDays > 3650) {
    return {
      valid: false,
      error: 'Please enter a valid number of days between 1 and 3650, or choose Permanent.',
      status: params.mode,
      untilDate: null,
      isPermanent: false,
      durationDays: null,
    };
  }

  return {
    valid: true,
    status: params.mode,
    untilDate: addCalendarDays(now, parsedDays),
    isPermanent: false,
    durationDays: parsedDays,
  };
}

export interface SubscriptionAdjustmentInput {
  operation: 'add' | 'deduct';
  days: number;
  selectedPlan: SubscriptionPlanName;
  existingPlan?: SubscriptionPlanName | string | null;
  existingExpiry?: TimestampLike | Date | string | number | null;
  existingBookNowExpiry?: TimestampLike | Date | string | number | null;
  now?: Date;
}

export interface SubscriptionAdjustmentResult {
  valid: boolean;
  error?: string;
  daysDelta: number;
  planName: SubscriptionPlanName;
  newExpiryDate: Date;
  updateBookNowExpires: boolean;
}

/**
 * Pure, crash-safe subscription extension/deduction calculator for Developer Dashboard.
 * Properly handles active plans, expired plans, Book Now Pass, and invalid inputs without throwing.
 */
export function computeSubscriptionAdjustment(
  input: SubscriptionAdjustmentInput
): SubscriptionAdjustmentResult {
  const now = input.now ?? new Date();
  const parsedDays = Math.floor(Number(input.days));

  if (!Number.isFinite(parsedDays) || parsedDays < 1 || parsedDays > 3650) {
    return {
      valid: false,
      error: 'Please enter a valid number of days between 1 and 3650.',
      daysDelta: 0,
      planName: input.selectedPlan,
      newExpiryDate: now,
      updateBookNowExpires: false,
    };
  }

  const normalizedExistingPlan =
    input.existingPlan &&
    (['Daily Pass', '3 Days', '1 Week Plan', 'Book Now Pass'] as const).includes(
      input.existingPlan as SubscriptionPlanName
    )
      ? (input.existingPlan as SubscriptionPlanName)
      : null;

  const existingExpiryDate = toSafeDate(input.existingExpiry);
  const existingBookNowDate = toSafeDate(input.existingBookNowExpiry);

  const hasAnyExistingPlan = Boolean(
    normalizedExistingPlan ||
      (existingExpiryDate && existingExpiryDate.getTime() > now.getTime()) ||
      (existingBookNowDate && existingBookNowDate.getTime() > now.getTime())
  );

  if (input.operation === 'deduct' && !hasAnyExistingPlan) {
    return {
      valid: false,
      error: 'Cannot deduct days from a user with no subscription.',
      daysDelta: 0,
      planName: input.selectedPlan,
      newExpiryDate: now,
      updateBookNowExpires: false,
    };
  }

  const targetPlan: SubscriptionPlanName =
    input.operation === 'add'
      ? input.selectedPlan
      : normalizedExistingPlan || input.selectedPlan;

  const relevantExistingDate =
    targetPlan === 'Book Now Pass'
      ? existingBookNowDate && (!existingExpiryDate || existingBookNowDate > existingExpiryDate)
        ? existingBookNowDate
        : existingExpiryDate
      : existingExpiryDate;

  const startDate =
    relevantExistingDate && relevantExistingDate.getTime() > now.getTime()
      ? relevantExistingDate
      : now;

  const daysDelta = input.operation === 'add' ? parsedDays : -parsedDays;
  const newExpiryDate = addCalendarDays(startDate, daysDelta);

  return {
    valid: true,
    daysDelta,
    planName: targetPlan,
    newExpiryDate,
    updateBookNowExpires: targetPlan === 'Book Now Pass',
  };
}
