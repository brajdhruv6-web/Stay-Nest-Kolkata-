import { NextRequest, NextResponse } from 'next/server';
import {
  buildEmailContent,
  dispatchViaSmtp,
  ensureBackgroundScheduler,
  fetchConfiguredSenderConfig,
  getDailyDigestStatus,
  getMaskedSmtpSender,
  isSmtpConfigured,
  registerServerSubscribers,
  resolveSmtpConfig,
  sendEmailSchema,
  sendViaGmailApi,
  verifyFirebaseIdToken,
  verifySmtpHealth,
} from '@/lib/server-email-engine';
import { getSmsGatewayStatus } from '@/lib/server-sms-engine';

export const runtime = 'nodejs';

// Simple in-memory sliding-window rate limiter to prevent abuse
const rateLimitMap = new Map<string, number[]>();
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_PER_KEY = 60;

function checkRateLimit(key: string): boolean {
  const now = Date.now();
  const timestamps = (rateLimitMap.get(key) || []).filter(
    (ts) => now - ts < RATE_LIMIT_WINDOW_MS
  );
  if (timestamps.length >= RATE_LIMIT_MAX_PER_KEY) {
    return false;
  }
  timestamps.push(now);
  rateLimitMap.set(key, timestamps);
  return true;
}

export async function GET() {
  ensureBackgroundScheduler();
  const smtpCfg = resolveSmtpConfig();
  const smtpReady = Boolean(smtpCfg);
  const [smtpHealth, senderConfig] = await Promise.all([
    smtpReady
      ? verifySmtpHealth()
      : Promise.resolve({ configured: false, verified: false, error: undefined }),
    fetchConfiguredSenderConfig(),
  ]);
  const smsStatus = getSmsGatewayStatus();
  return NextResponse.json({
    smtpConfigured: smtpReady,
    smtpVerified: smtpHealth.verified,
    smtpError: smtpHealth.error || null,
    smtpSenderDisplay: senderConfig.senderEmail || getMaskedSmtpSender(),
    customSenderEmail: senderConfig.senderEmail,
    customSenderName: senderConfig.senderName,
    defaultSmtpSender: getMaskedSmtpSender(),
    smtpEndpoint: smtpCfg ? `${smtpCfg.host}:${smtpCfg.port}` : null,
    gmailApiSupported: true,
    autoDispatchActive: smtpHealth.verified,
    smsConfigured: smsStatus.configured,
    smsProviderLabel: smsStatus.providerLabel,
    dailyDigest: getDailyDigestStatus(),
  });
}

export async function POST(req: NextRequest) {
  try {
    ensureBackgroundScheduler();

    const clientIp =
      req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    if (!checkRateLimit(`ip:${clientIp}`)) {
      return NextResponse.json(
        { ok: false, error: 'Too many notification requests. Please wait a minute.' },
        { status: 429 }
      );
    }

    const rawBody = await req.json();
    const parsed = sendEmailSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Invalid email notification payload.',
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const payload = parsed.data;
    const origin = req.nextUrl.origin || 'https://staynestkolkata.app';

    // Automatically register new community members in the server-side unattended dispatcher
    if (payload.type === 'community_welcome') {
      registerServerSubscribers(payload.recipients, origin);
    }

    const authHeader = req.headers.get('authorization') || '';
    const gmailToken = authHeader.startsWith('Bearer ')
      ? authHeader.slice('Bearer '.length).trim()
      : '';
    const firebaseIdToken = req.headers.get('x-firebase-id-token')?.trim() || '';

    const isBulkOrCustom =
      payload.recipients.length > 1 ||
      payload.type === 'broadcast' ||
      payload.type === 'new_listing' ||
      payload.type === 'daily_digest';

    if (isBulkOrCustom && !gmailToken) {
      const verifiedUser = await verifyFirebaseIdToken(firebaseIdToken);
      if (!verifiedUser) {
        return NextResponse.json(
          {
            ok: false,
            error: 'Authentication is required to send bulk email notifications.',
          },
          { status: 401 }
        );
      }
    }

    const uniqueRecipients = Array.from(
      new Map(payload.recipients.map((r) => [r.email.toLowerCase(), r])).values()
    );

    // Engine 1: If the developer explicitly connected Personal Gmail OAuth (HTTPS 443), try it first!
    // If token expired and Server SMTP is configured, fall back seamlessly to Server SMTP.
    if (gmailToken) {
      let delivered = 0;
      let failed = 0;
      let authExpired = false;
      const errors: string[] = [];
      const configuredSender = await fetchConfiguredSenderConfig();
      const effectiveSenderEmail = payload.senderEmail || configuredSender.senderEmail;
      const effectiveSenderName = payload.senderName || configuredSender.senderName;

      for (const recipient of uniqueRecipients) {
        const { subject, textBody, htmlBody } = buildEmailContent(
          payload,
          recipient.name,
          origin
        );
        const result = await sendViaGmailApi(
          gmailToken,
          recipient.email,
          subject,
          textBody,
          htmlBody,
          {
            senderEmail: effectiveSenderEmail,
            senderName: effectiveSenderName,
          }
        );
        if (result.ok) {
          delivered++;
        } else {
          failed++;
          if (result.authExpired) {
            authExpired = true;
            errors.push(result.error || 'Gmail authorization expired.');
            break;
          }
          if (errors.length < 5 && result.error) {
            errors.push(`${recipient.email}: ${result.error}`);
          }
        }
      }

      if (delivered > 0) {
        return NextResponse.json({
          ok: true,
          mode: 'gmail_api',
          delivered,
          failed,
          errors,
        });
      }

      if (authExpired && !isSmtpConfigured()) {
        return NextResponse.json(
          {
            ok: false,
            mode: 'gmail_api',
            delivered: 0,
            failed: uniqueRecipients.length,
            authExpired: true,
            error:
              errors[0] ||
              'Gmail permission expired or was revoked. Please reconnect Gmail.',
          },
          { status: 401 }
        );
      }

      // If Gmail OAuth failed and SMTP is NOT configured, return the Gmail API error directly
      if (!isSmtpConfigured()) {
        return NextResponse.json({
          ok: false,
          mode: 'gmail_api',
          delivered: 0,
          failed,
          error: errors[0] || 'Failed to send email via Gmail API.',
          errors,
        });
      }
    }

    // Engine 2: Real 24/7 Automatic Server SMTP (with automatic 465 <-> 587 fallback)
    if (isSmtpConfigured()) {
      const smtpResult = await dispatchViaSmtp(payload, origin);
      return NextResponse.json(smtpResult);
    }

    return NextResponse.json({
      ok: false,
      mode: 'queued_only',
      delivered: 0,
      failed: 0,
      needsGmailConnection: true,
      message:
        'Connect Gmail in the Admin Dashboard (or configure server SMTP environment variables) to dispatch emails.',
    });
  } catch (err: any) {
    console.error('Error in /api/notifications/send-email:', err);
    return NextResponse.json(
      { ok: false, error: 'Failed to process email notification request.' },
      { status: 500 }
    );
  }
}
