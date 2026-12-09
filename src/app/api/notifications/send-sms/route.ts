import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { verifyFirebaseIdToken } from '@/lib/server-email-engine';
import { dispatchBulkSms, getSmsGatewayStatus } from '@/lib/server-sms-engine';

export const runtime = 'nodejs';

const rateLimitMap = new Map<string, number[]>();
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 20;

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

const sendSmsSchema = z.object({
  recipients: z
    .array(
      z.object({
        phone: z.string().trim().min(8).max(24),
        name: z.string().trim().max(100).optional(),
      })
    )
    .min(1)
    .max(150),
  message: z.string().trim().min(2).max(480),
});

export async function GET() {
  const status = getSmsGatewayStatus();
  return NextResponse.json(status);
}

export async function POST(req: NextRequest) {
  try {
    const clientIp =
      req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    if (!checkRateLimit(`sms_ip:${clientIp}`)) {
      return NextResponse.json(
        { ok: false, error: 'Too many SMS requests. Please wait a minute.' },
        { status: 429 }
      );
    }

    const firebaseIdToken = req.headers.get('x-firebase-id-token')?.trim() || '';
    const verifiedUser = await verifyFirebaseIdToken(firebaseIdToken);
    if (!verifiedUser) {
      return NextResponse.json(
        { ok: false, error: 'Authentication is required to send SMS notifications.' },
        { status: 401 }
      );
    }

    const body = await req.json();
    const parsed = sendSmsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: 'Invalid SMS payload. Provide valid phone number(s) and a message (2-480 chars).' },
        { status: 400 }
      );
    }

    const result = await dispatchBulkSms(parsed.data.recipients, parsed.data.message);
    return NextResponse.json(result, {
      status: result.gatewayConfigured ? 200 : 200,
    });
  } catch (err: any) {
    console.error('Error in /api/notifications/send-sms:', err);
    return NextResponse.json(
      { ok: false, error: 'Failed to process SMS notification request.' },
      { status: 500 }
    );
  }
}
