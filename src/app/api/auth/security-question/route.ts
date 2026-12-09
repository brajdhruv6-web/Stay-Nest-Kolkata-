import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { verifyFirebaseIdToken } from '@/lib/server-email-engine';
import {
  getSecurityQuestionByUid,
  getSecurityQuestionRecordByEmail,
  upsertUserSecurityQuestion,
  verifySecurityAnswerHash,
} from '@/lib/server-security-question-store';
import {
  validateLoginEmail,
  validateSecurityQuestionInput,
} from '@/lib/security-questions';

export const runtime = 'nodejs';

// In-memory rate limits for lookup & answer verification to prevent brute force
const lookupRateMap = new Map<string, number[]>();
const verifyAttemptsMap = new Map<string, { count: number; resetAt: number }>();

const LOOKUP_WINDOW_MS = 60_000;
const LOOKUP_MAX_PER_MIN = 15;
const VERIFY_LOCKOUT_MS = 15 * 60_000; // 15 minutes
const VERIFY_MAX_ATTEMPTS = 5;

function allowLookupRate(key: string): boolean {
  const now = Date.now();
  const timestamps = (lookupRateMap.get(key) || []).filter(
    (ts) => now - ts < LOOKUP_WINDOW_MS
  );
  if (timestamps.length >= LOOKUP_MAX_PER_MIN) return false;
  timestamps.push(now);
  lookupRateMap.set(key, timestamps);
  return true;
}

function getVerifyAttemptState(key: string): { locked: boolean; remaining: number } {
  const now = Date.now();
  const state = verifyAttemptsMap.get(key);
  if (!state || now >= state.resetAt) {
    verifyAttemptsMap.delete(key);
    return { locked: false, remaining: VERIFY_MAX_ATTEMPTS };
  }
  const remaining = Math.max(0, VERIFY_MAX_ATTEMPTS - state.count);
  return { locked: remaining === 0, remaining };
}

function recordFailedVerifyAttempt(key: string): number {
  const now = Date.now();
  const state = verifyAttemptsMap.get(key);
  if (!state || now >= state.resetAt) {
    verifyAttemptsMap.set(key, { count: 1, resetAt: now + VERIFY_LOCKOUT_MS });
    return VERIFY_MAX_ATTEMPTS - 1;
  }
  state.count += 1;
  verifyAttemptsMap.set(key, state);
  return Math.max(0, VERIFY_MAX_ATTEMPTS - state.count);
}

function clearVerifyAttempts(key: string): void {
  verifyAttemptsMap.delete(key);
}

const saveSchema = z.object({
  action: z.literal('save'),
  question: z.string().trim().min(6).max(180),
  answer: z.string().trim().min(2).max(120),
});

const lookupSchema = z.object({
  action: z.literal('lookup'),
  email: z.string().trim().min(5).max(160),
});

const verifySchema = z.object({
  action: z.literal('verify'),
  email: z.string().trim().min(5).max(160),
  answer: z.string().trim().min(1).max(120),
});

export async function GET(req: NextRequest) {
  try {
    const idToken = req.headers.get('x-firebase-id-token')?.trim() || '';
    if (!idToken) {
      return NextResponse.json({ ok: false, error: 'Authentication required.' }, { status: 401 });
    }
    const verified = await verifyFirebaseIdToken(idToken);
    if (!verified?.uid) {
      return NextResponse.json({ ok: false, error: 'Invalid or expired session.' }, { status: 401 });
    }

    const record = getSecurityQuestionByUid(verified.uid, verified.email);
    return NextResponse.json({
      ok: true,
      hasSecurityQuestion: Boolean(record?.question),
      question: record?.question || null,
      updatedAt: record?.updatedAt || null,
    });
  } catch (err) {
    console.error('GET /api/auth/security-question error:', err);
    return NextResponse.json(
      { ok: false, error: 'Could not read security question status.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const clientIp =
      req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    const body = await req.json();

    // Action 1: Save or update security question (strictly authenticated via Firebase ID token)
    if (body?.action === 'save') {
      const idToken = req.headers.get('x-firebase-id-token')?.trim() || '';
      if (!idToken) {
        return NextResponse.json(
          { ok: false, error: 'Please sign in to save your security question.' },
          { status: 401 }
        );
      }
      const verifiedUser = await verifyFirebaseIdToken(idToken);
      if (!verifiedUser?.uid || !verifiedUser.email) {
        return NextResponse.json(
          { ok: false, error: 'Your session expired. Please sign in again.' },
          { status: 401 }
        );
      }

      const parsed = saveSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { ok: false, error: 'Please enter both a valid security question and answer.' },
          { status: 400 }
        );
      }

      const check = validateSecurityQuestionInput(parsed.data.question, parsed.data.answer);
      if (!check.valid) {
        return NextResponse.json(
          { ok: false, field: check.field, error: check.error },
          { status: 400 }
        );
      }

      const saved = upsertUserSecurityQuestion({
        uid: verifiedUser.uid,
        email: verifiedUser.email,
        question: check.cleanQuestion,
        answer: check.cleanAnswer,
      });

      return NextResponse.json({
        ok: true,
        question: saved.question,
        updatedAt: saved.updatedAt,
      });
    }

    // Action 2: Lookup security question for Forgot Password (public, rate-limited)
    if (body?.action === 'lookup') {
      if (!allowLookupRate(`sq_lookup_ip:${clientIp}`)) {
        return NextResponse.json(
          { ok: false, error: 'Too many requests. Please wait a minute and try again.' },
          { status: 429 }
        );
      }

      const parsed = lookupSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { ok: false, error: 'Please enter a valid email address.' },
          { status: 400 }
        );
      }

      const emailCheck = validateLoginEmail(parsed.data.email);
      if (!emailCheck.valid) {
        return NextResponse.json(
          { ok: false, error: emailCheck.error },
          { status: 400 }
        );
      }

      const record = getSecurityQuestionRecordByEmail(emailCheck.normalized);
      if (!record) {
        return NextResponse.json({
          ok: true,
          hasSecurityQuestion: false,
          question: null,
          normalizedEmail: emailCheck.normalized,
        });
      }

      return NextResponse.json({
        ok: true,
        hasSecurityQuestion: true,
        question: record.question,
        normalizedEmail: emailCheck.normalized,
      });
    }

    // Action 3: Verify security answer for Forgot Password (public, strictly rate-limited + scrypt timing-safe)
    if (body?.action === 'verify') {
      const parsed = verifySchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { ok: false, error: 'Please enter your email and security answer.' },
          { status: 400 }
        );
      }

      const emailCheck = validateLoginEmail(parsed.data.email);
      if (!emailCheck.valid) {
        return NextResponse.json(
          { ok: false, error: emailCheck.error },
          { status: 400 }
        );
      }

      const lockKey = `sq_verify:${clientIp}:${emailCheck.normalized}`;
      const attemptState = getVerifyAttemptState(lockKey);
      if (attemptState.locked) {
        return NextResponse.json(
          {
            ok: false,
            error: 'Too many incorrect answers. Please wait 15 minutes before trying again.',
          },
          { status: 429 }
        );
      }

      const record = getSecurityQuestionRecordByEmail(emailCheck.normalized);
      if (!record) {
        return NextResponse.json(
          {
            ok: false,
            error: 'No security question is configured for this email. You can request a password reset email directly.',
          },
          { status: 404 }
        );
      }

      const matched = verifySecurityAnswerHash(
        parsed.data.answer,
        record.answerSalt,
        record.answerHash
      );

      if (!matched) {
        const remaining = recordFailedVerifyAttempt(lockKey);
        return NextResponse.json(
          {
            ok: false,
            verified: false,
            remainingAttempts: remaining,
            error:
              remaining > 0
                ? `Incorrect security answer. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
                : 'Too many incorrect answers. Please wait 15 minutes before trying again.',
          },
          { status: 400 }
        );
      }

      clearVerifyAttempts(lockKey);
      return NextResponse.json({
        ok: true,
        verified: true,
        normalizedEmail: record.email,
      });
    }

    return NextResponse.json({ ok: false, error: 'Invalid action.' }, { status: 400 });
  } catch (err) {
    console.error('POST /api/auth/security-question error:', err);
    return NextResponse.json(
      { ok: false, error: 'Security question service error. Please try again.' },
      { status: 500 }
    );
  }
}
