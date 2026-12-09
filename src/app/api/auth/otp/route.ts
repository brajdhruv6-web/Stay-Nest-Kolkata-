import crypto from 'crypto';
import dns from 'dns/promises';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { dispatchViaSmtp, isSmtpConfigured } from '@/lib/server-email-engine';
import { validateStrictEmail } from '@/lib/strict-validation';
import { isServerSmtpFailure } from '@/lib/security-questions';

export const runtime = 'nodejs';

// Ephemeral per-boot HMAC key fallback if OTP_SIGNING_SECRET is not set
const SIGNING_SECRET =
  process.env.OTP_SIGNING_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

interface OtpChallengeRecord {
  email: string;
  emailHash: string;
  expiresAt: number;
  attempts: number;
}

const otpStore = new Map<string, OtpChallengeRecord>();
const rateLimitMap = new Map<string, number[]>();

const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
const MAX_VERIFY_ATTEMPTS = 5;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 10;

function checkRateLimit(key: string): boolean {
  const now = Date.now();
  const timestamps = (rateLimitMap.get(key) || []).filter(
    (ts) => now - ts < RATE_LIMIT_WINDOW_MS
  );
  if (timestamps.length >= RATE_LIMIT_MAX) return false;
  timestamps.push(now);
  rateLimitMap.set(key, timestamps);
  return true;
}

function hashCode(scope: string, code: string): string {
  return crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(`${scope}:${code.trim()}`)
    .digest('hex');
}

function safeHashEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function createVerificationToken(email: string): string {
  const exp = Date.now() + 15 * 60 * 1000; // 15 min window to submit signup
  const payload = `${email}|${exp}`;
  const sig = crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(payload)
    .digest('hex');
  return Buffer.from(`${payload}|${sig}`, 'utf8').toString('base64url');
}

async function verifyDomainHasMx(domain: string): Promise<boolean> {
  // Fast-path well-known real email providers so DNS latency never causes false failures
  const knownGoodDomains = new Set([
    'gmail.com',
    'googlemail.com',
    'outlook.com',
    'outlook.in',
    'hotmail.com',
    'hotmail.co.in',
    'live.com',
    'live.in',
    'msn.com',
    'yahoo.com',
    'yahoo.co.in',
    'yahoo.in',
    'ymail.com',
    'icloud.com',
    'me.com',
    'mac.com',
    'proton.me',
    'protonmail.com',
    'zoho.com',
    'zohomail.in',
    'rediffmail.com',
    'rediff.com',
    'aol.com',
    'gmx.com',
    'mail.com',
    'fastmail.com',
  ]);
  if (knownGoodDomains.has(domain)) return true;

  try {
    const records = await Promise.race([
      dns.resolveMx(domain),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
    ]);
    if (records === null) {
      // DNS lookup timed out — allow legitimate custom/college domains rather than falsely rejecting
      return true;
    }
    return Array.isArray(records) && records.length > 0;
  } catch (err: any) {
    const code = String(err?.code || '').toUpperCase();
    // Only reject explicitly nonexistent domains; never reject on transient container DNS issues (ESERVFAIL/ETIMEOUT)
    if (code === 'ENOTFOUND' || code === 'ENODATA') {
      return false;
    }
    return true;
  }
}

// Email-ONLY OTP schemas (no phone number OTP required)
const sendSchema = z.object({
  action: z.literal('send'),
  email: z.string().trim().min(5).max(160),
  name: z.string().trim().max(100).optional(),
});

const verifySchema = z.object({
  action: z.literal('verify'),
  email: z.string().trim().min(5).max(160),
  emailOtp: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit email verification code.'),
});

export async function GET() {
  return NextResponse.json({
    emailOtpAvailable: isSmtpConfigured(),
    phoneOtpRequired: false,
    firebaseEmailVerificationFallback: true,
  });
}

export async function POST(req: NextRequest) {
  try {
    const clientIp =
      req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    if (!checkRateLimit(`otp_ip:${clientIp}`)) {
      return NextResponse.json(
        { ok: false, error: 'Too many verification attempts. Please wait a minute.' },
        { status: 429 }
      );
    }

    const body = await req.json();

    if (body?.action === 'send') {
      const parsed = sendSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { ok: false, field: 'email', error: 'Please enter a valid email address.' },
          { status: 400 }
        );
      }

      const emailCheck = validateStrictEmail(parsed.data.email);
      if (!emailCheck.valid) {
        return NextResponse.json(
          { ok: false, field: 'email', error: emailCheck.error },
          { status: 400 }
        );
      }

      const domain = emailCheck.normalized.split('@')[1];
      const hasMx = await verifyDomainHasMx(domain);
      if (!hasMx) {
        return NextResponse.json(
          {
            ok: false,
            field: 'email',
            error: `The email domain "${domain}" does not appear to accept mail. Please check for typos.`,
          },
          { status: 400 }
        );
      }

      if (!checkRateLimit(`otp_email:${emailCheck.normalized}`)) {
        return NextResponse.json(
          { ok: false, error: 'Please wait a minute before requesting another code.' },
          { status: 429 }
        );
      }

      // If server SMTP is not configured, seamlessly route to real Firebase Auth email verification
      if (!isSmtpConfigured()) {
        return NextResponse.json({
          ok: true,
          deliveryMethod: 'firebase_email_link',
          normalizedEmail: emailCheck.normalized,
          emailOtpSent: false,
          phoneOtpRequired: false,
          fallbackReason: 'smtp_not_configured',
        });
      }

      const emailOtp = String(crypto.randomInt(100000, 1000000));
      const origin = req.nextUrl.origin || 'https://staynestkolkata.app';

      const emailSend = await dispatchViaSmtp(
        {
          type: 'verification_otp',
          recipients: [{ email: emailCheck.normalized, name: parsed.data.name }],
          otpCode: emailOtp,
        },
        origin
      );

      if (!emailSend.ok || emailSend.delivered === 0) {
        const primaryErr = emailSend.error || emailSend.errors?.[0] || '';
        // If SMTP failed due to server auth/config (e.g. Gmail 535 App Password required),
        // NEVER blame the user's working email — fall back to Firebase's real email verification!
        if (isServerSmtpFailure(primaryErr, emailSend.needsGmailConnection)) {
          return NextResponse.json({
            ok: true,
            deliveryMethod: 'firebase_email_link',
            normalizedEmail: emailCheck.normalized,
            emailOtpSent: false,
            phoneOtpRequired: false,
            fallbackReason: 'smtp_auth_unavailable',
          });
        }

        return NextResponse.json(
          {
            ok: false,
            field: 'email',
            error:
              'Mail server rejected this recipient address. Please double-check your email spelling.',
          },
          { status: 400 }
        );
      }

      otpStore.set(emailCheck.normalized, {
        email: emailCheck.normalized,
        emailHash: hashCode(`email:${emailCheck.normalized}`, emailOtp),
        expiresAt: Date.now() + OTP_TTL_MS,
        attempts: 0,
      });

      return NextResponse.json({
        ok: true,
        deliveryMethod: 'email_otp',
        normalizedEmail: emailCheck.normalized,
        emailOtpSent: true,
        phoneOtpRequired: false,
        expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
      });
    }

    if (body?.action === 'verify') {
      const parsed = verifySchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { ok: false, error: 'Please enter the 6-digit verification code sent to your email.' },
          { status: 400 }
        );
      }

      const emailCheck = validateStrictEmail(parsed.data.email);
      if (!emailCheck.valid) {
        return NextResponse.json(
          { ok: false, error: 'Invalid email address.' },
          { status: 400 }
        );
      }

      const key = emailCheck.normalized;
      const record = otpStore.get(key);
      if (!record) {
        return NextResponse.json(
          { ok: false, error: 'No active verification code found. Please request a new code.' },
          { status: 400 }
        );
      }

      if (Date.now() > record.expiresAt) {
        otpStore.delete(key);
        return NextResponse.json(
          { ok: false, error: 'Your verification code has expired. Please request a new code.' },
          { status: 400 }
        );
      }

      if (record.attempts >= MAX_VERIFY_ATTEMPTS) {
        otpStore.delete(key);
        return NextResponse.json(
          { ok: false, error: 'Too many wrong attempts. Please request a fresh verification code.' },
          { status: 429 }
        );
      }

      record.attempts += 1;

      const expectedEmailHash = hashCode(`email:${record.email}`, parsed.data.emailOtp);
      if (!safeHashEqual(expectedEmailHash, record.emailHash)) {
        return NextResponse.json(
          { ok: false, error: 'Incorrect email verification code. Please check your inbox and try again.' },
          { status: 400 }
        );
      }

      otpStore.delete(key);
      const verificationToken = createVerificationToken(record.email);

      return NextResponse.json({
        ok: true,
        verified: true,
        emailVerified: true,
        phoneVerified: false,
        normalizedEmail: record.email,
        verificationToken,
      });
    }

    return NextResponse.json({ ok: false, error: 'Invalid OTP action.' }, { status: 400 });
  } catch (err: any) {
    console.error('Error in /api/auth/otp:', err);
    return NextResponse.json(
      { ok: false, error: 'Verification service error. Please try again.' },
      { status: 500 }
    );
  }
}
