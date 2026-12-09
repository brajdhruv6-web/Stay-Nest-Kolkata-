import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  dispatchDailyDigestSlot,
  dispatchViaSmtp,
  EMAIL_REGEX,
  ensureBackgroundScheduler,
  getDailyDigestStatus,
  getRegisteredSubscribers,
  isSmtpConfigured,
  registerServerSubscribers,
  registerServerSubscription,
  runAutomaticSubscriptionSweep,
  runDailyEngagementDigests,
  updateConfiguredSenderConfig,
  updateDailyDigestConfig,
  verifyFirebaseIdToken,
} from '@/lib/server-email-engine';
import { dispatchBulkSms, getSmsGatewayStatus } from '@/lib/server-sms-engine';

export const runtime = 'nodejs';

const autoDispatchSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('sync_subscription'),
    uid: z.string().min(1).max(128),
    email: z.string().trim().refine((v) => EMAIL_REGEX.test(v), 'Invalid email'),
    name: z.string().trim().max(100).optional(),
    phone: z.string().trim().max(24).optional(),
    planName: z.string().trim().min(1).max(80),
    expiresAtMs: z.number().finite(),
  }),
  z.object({
    action: z.literal('sync_subscribers'),
    subscribers: z
      .array(
        z.object({
          email: z.string().trim().refine((v) => EMAIL_REGEX.test(v), 'Invalid email'),
          name: z.string().trim().max(100).optional(),
          phone: z.string().trim().max(24).optional(),
        })
      )
      .max(500),
  }),
  z.object({
    action: z.literal('new_listing'),
    propertyId: z.string().min(1).max(120),
    propertyTitle: z.string().trim().min(1).max(180),
    propertyLocation: z.string().trim().min(1).max(180),
    propertyPrice: z.number().min(0).max(10_000_000),
    propertyType: z.string().trim().max(40).optional(),
    actionLabel: z.string().trim().max(80).optional(),
  }),
  z.object({
    action: z.literal('sweep_subscriptions'),
  }),
  z.object({
    action: z.literal('update_daily_digest'),
    enabled: z.boolean().optional(),
    morningHourIst: z.number().int().min(0).max(23).optional(),
    eveningHourIst: z.number().int().min(0).max(23).optional(),
    actionLabel: z.string().trim().max(80).optional(),
    customMorningSubject: z.string().trim().max(180).optional(),
    customMorningMessage: z.string().trim().max(2000).optional(),
    customEveningSubject: z.string().trim().max(180).optional(),
    customEveningMessage: z.string().trim().max(2000).optional(),
  }),
  z.object({
    action: z.literal('trigger_daily_digest'),
    slot: z.enum(['morning', 'evening']),
    forceSend: z.boolean().optional(),
    recipients: z
      .array(
        z.object({
          email: z.string().trim().refine((v) => EMAIL_REGEX.test(v), 'Invalid email'),
          name: z.string().trim().max(100).optional(),
        })
      )
      .max(200)
      .optional(),
  }),
  z.object({
    action: z.literal('update_sender_email'),
    senderEmail: z
      .string()
      .trim()
      .max(160)
      .refine((v) => !v || EMAIL_REGEX.test(v), 'Invalid sender email address')
      .nullable()
      .optional(),
    senderName: z.string().trim().max(100).nullable().optional(),
  }),
]);

export async function POST(req: NextRequest) {
  try {
    ensureBackgroundScheduler();

    const firebaseIdToken = req.headers.get('x-firebase-id-token')?.trim() || '';
    const verifiedUser = await verifyFirebaseIdToken(firebaseIdToken);
    if (!verifiedUser) {
      return NextResponse.json(
        { ok: false, error: 'Authentication required.' },
        { status: 401 }
      );
    }

    const body = await req.json();
    const parsed = autoDispatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: 'Invalid auto-dispatch payload.' },
        { status: 400 }
      );
    }

    const origin = req.nextUrl.origin || 'https://staynestkolkata.app';
    const data = parsed.data;

    if (data.action === 'sync_subscription') {
      if (data.uid !== verifiedUser.uid) {
        return NextResponse.json({ ok: false, error: 'Forbidden.' }, { status: 403 });
      }
      registerServerSubscription({
        uid: data.uid,
        email: data.email,
        name: data.name,
        phone: data.phone,
        planName: data.planName,
        expiresAtMs: data.expiresAtMs,
        origin,
      });
      const sweep = await runAutomaticSubscriptionSweep(origin);
      const daily = await runDailyEngagementDigests(origin);
      return NextResponse.json({ ok: true, ...sweep, dailyDelivered: daily.delivered });
    }

    if (data.action === 'sync_subscribers') {
      registerServerSubscribers(data.subscribers, origin);
      const sweep = await runAutomaticSubscriptionSweep(origin);
      const daily = await runDailyEngagementDigests(origin);
      return NextResponse.json({
        ok: true,
        subscriberCount: getRegisteredSubscribers().length,
        ...sweep,
        dailyDelivered: daily.delivered,
        dailyDigest: getDailyDigestStatus(),
      });
    }

    if (data.action === 'new_listing') {
      const subscribers = getRegisteredSubscribers();
      const formattedPrice =
        data.propertyPrice > 0
          ? `₹${data.propertyPrice.toLocaleString('en-IN')}/month`
          : '';

      let emailDelivered = 0;
      let emailFailed = 0;
      let emailOk = false;

      if (isSmtpConfigured() && subscribers.length > 0) {
        const result = await dispatchViaSmtp(
          {
            type: 'new_listing',
            recipients: subscribers.map((s) => ({ email: s.email, name: s.name })),
            subject: `New Listing in ${data.propertyLocation}: ${data.propertyTitle}`,
            message: `A new verified ${data.propertyType || 'stay'} "${data.propertyTitle}" is now live in ${data.propertyLocation}${formattedPrice ? ` starting at ${formattedPrice}` : ''}. Tap below to view photos, amenities, and book instantly.`,
            propertyTitle: data.propertyTitle,
            propertyLocation: data.propertyLocation,
            propertyPrice: data.propertyPrice,
            actionUrl: `/listings/${data.propertyId}`,
            actionLabel: data.actionLabel || 'View Property Listing',
          },
          origin
        );
        emailOk = result.ok;
        emailDelivered = result.delivered;
        emailFailed = result.failed;
      }

      // Also dispatch real-time SMS alerts if SMS gateway is configured
      let smsDelivered = 0;
      const smsTargets = subscribers
        .filter((s) => Boolean(s.phone))
        .map((s) => ({ phone: s.phone!, name: s.name }));
      if (getSmsGatewayStatus().configured && smsTargets.length > 0) {
        const smsRes = await dispatchBulkSms(
          smsTargets,
          `Stay Nest Kolkata: New ${data.propertyType || 'stay'} "${data.propertyTitle}" in ${data.propertyLocation}${formattedPrice ? ` (${formattedPrice})` : ''}. View now: ${origin}/listings/${data.propertyId}`
        );
        smsDelivered = smsRes.delivered;
      }

      return NextResponse.json({
        ok: emailOk || smsDelivered > 0,
        delivered: emailDelivered,
        failed: emailFailed,
        smsDelivered,
        subscriberCount: subscribers.length,
        needsQueue: !emailOk,
      });
    }

    if (data.action === 'sweep_subscriptions') {
      const sweep = await runAutomaticSubscriptionSweep(origin);
      const daily = await runDailyEngagementDigests(origin);
      return NextResponse.json({
        ok: true,
        ...sweep,
        dailyDelivered: daily.delivered,
        dailyDigest: getDailyDigestStatus(),
      });
    }

    if (data.action === 'update_daily_digest') {
      const updated = updateDailyDigestConfig({
        enabled: data.enabled,
        morningHourIst: data.morningHourIst,
        eveningHourIst: data.eveningHourIst,
        actionLabel: data.actionLabel,
        customMorningSubject: data.customMorningSubject,
        customMorningMessage: data.customMorningMessage,
        customEveningSubject: data.customEveningSubject,
        customEveningMessage: data.customEveningMessage,
      });
      return NextResponse.json({ ok: true, dailyDigest: updated });
    }

    if (data.action === 'trigger_daily_digest') {
      if (data.recipients && data.recipients.length > 0) {
        registerServerSubscribers(data.recipients, origin);
      }
      const res = await dispatchDailyDigestSlot(data.slot, {
        originOverride: origin,
        forceSend: data.forceSend ?? true,
        explicitRecipients: data.recipients,
      });
      return NextResponse.json({
        ...res,
        dailyDigest: getDailyDigestStatus(),
      });
    }

    if (data.action === 'update_sender_email') {
      const callerEmail = (verifiedUser.email || '').toLowerCase();
      const isAuthorizedDev =
        callerEmail === 'developer@staynestkolkata.app' ||
        callerEmail === 'brajgorai@gmail.com' ||
        callerEmail === 'brajdhruv6@gmail.com';
      if (!isAuthorizedDev) {
        return NextResponse.json(
          { ok: false, error: 'Only developers can change the sending email.' },
          { status: 403 }
        );
      }
      const updated = updateConfiguredSenderConfig({
        senderEmail: data.senderEmail ?? null,
        senderName: data.senderName ?? null,
      });
      return NextResponse.json({
        ok: true,
        senderConfig: updated,
      });
    }

    return NextResponse.json({ ok: false, error: 'Unknown action.' }, { status: 400 });
  } catch (err: any) {
    console.error('Error in /api/notifications/auto-dispatch:', err);
    return NextResponse.json(
      { ok: false, error: 'Auto-dispatch failed.' },
      { status: 500 }
    );
  }
}
