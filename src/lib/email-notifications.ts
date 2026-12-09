'use client';

import {
  addDoc,
  collection,
  doc,
  Firestore,
  getDocs,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { getAuth, User as FirebaseUser } from 'firebase/auth';
import { clearGmailAccessToken, getGmailAccessToken } from './gmail-auth';
import { matchLocalCoordinates } from './geo';

async function resolveFirebaseIdToken(
  firebaseUser?: FirebaseUser | null
): Promise<string | null> {
  try {
    if (firebaseUser && typeof (firebaseUser as any).getIdToken === 'function') {
      return await firebaseUser.getIdToken();
    }
  } catch (err) {
    console.warn('Direct user.getIdToken() failed, trying active Firebase Auth user:', err);
  }
  try {
    const activeUser = getAuth().currentUser;
    if (activeUser && typeof activeUser.getIdToken === 'function') {
      return await activeUser.getIdToken();
    }
  } catch (err) {
    console.error('Could not fetch Firebase ID token from active Auth session:', err);
  }
  return null;
}

export type EmailNotificationType =
  | 'community_welcome'
  | 'new_listing'
  | 'subscription_expiring'
  | 'subscription_expired'
  | 'broadcast';

export interface EmailRecipient {
  email: string;
  name?: string;
}

export interface SendEmailPayload {
  type: EmailNotificationType;
  recipients: EmailRecipient[];
  subject?: string;
  message?: string;
  categoryLabel?: string;
  actionUrl?: string;
  actionLabel?: string;
  propertyTitle?: string;
  propertyLocation?: string;
  propertyPrice?: number;
  planName?: string;
  daysRemaining?: number;
  senderEmail?: string;
  senderName?: string;
}

export interface SendEmailResult {
  ok: boolean;
  mode: 'gmail_api' | 'smtp' | 'queued_only' | 'error';
  delivered: number;
  failed: number;
  needsGmailConnection?: boolean;
  authExpired?: boolean;
  error?: string;
  errors?: string[];
}

export function buildCommunityMemberDocId(email: string): string {
  const normalized = email.trim().toLowerCase();
  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(16).padStart(8, '0');
  const safePrefix = normalized.replace(/[^a-z0-9]/g, '_').slice(0, 24);
  return `member_${safePrefix}_${hex}`;
}

export async function sendRealEmailNotifications(
  payload: SendEmailPayload,
  firebaseUser?: FirebaseUser | null
): Promise<SendEmailResult> {
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    const gmailToken = getGmailAccessToken();
    if (gmailToken) {
      headers['Authorization'] = `Bearer ${gmailToken}`;
    }

    const idToken = await resolveFirebaseIdToken(firebaseUser);
    if (idToken) {
      headers['x-firebase-id-token'] = idToken;
    }

    const res = await fetch('/api/notifications/send-email', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    const data = await res.json().catch(() => ({}));

    if (res.status === 401 && data?.authExpired) {
      clearGmailAccessToken();
    }

    return {
      ok: Boolean(data?.ok),
      mode: data?.mode || (res.ok ? 'smtp' : 'error'),
      delivered: Number(data?.delivered || 0),
      failed: Number(data?.failed || 0),
      needsGmailConnection: Boolean(data?.needsGmailConnection),
      authExpired: Boolean(data?.authExpired),
      error: data?.error || data?.message,
      errors: Array.isArray(data?.errors) ? data.errors : undefined,
    };
  } catch (err: any) {
    console.error('Failed to call email notification API:', err);
    return {
      ok: false,
      mode: 'error',
      delivered: 0,
      failed: payload.recipients.length,
      error: err?.message || 'Network error while sending email notification.',
    };
  }
}

export async function callAutoDispatch(
  payload: Record<string, unknown>,
  firebaseUser?: FirebaseUser | null
): Promise<any> {
  try {
    const idToken = await resolveFirebaseIdToken(firebaseUser);
    if (!idToken) return null;
    const res = await fetch('/api/notifications/auto-dispatch', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-firebase-id-token': idToken,
      },
      body: JSON.stringify(payload),
    });
    return await res.json().catch(() => null);
  } catch (err) {
    console.error('Auto-dispatch call failed:', err);
    return null;
  }
}

/**
 * Registers the signed-in user's active subscription with the server auto-scheduler
 * so expiring/expired Gmail reminders fire automatically 24/7 with no developer needed.
 */
export async function syncSubscriptionForAutoAlerts(params: {
  firebaseUser: FirebaseUser;
  userEmail: string;
  userName?: string;
  planName: string;
  expiresAtMs: number;
}) {
  await callAutoDispatch(
    {
      action: 'sync_subscription',
      uid: params.firebaseUser.uid,
      email: params.userEmail,
      name: params.userName,
      planName: params.planName,
      expiresAtMs: params.expiresAtMs,
    },
    params.firebaseUser
  );
}

export async function queueEmailNotification(
  firestore: Firestore,
  item: {
    type: 'community_welcome' | 'new_listing' | 'subscription_expiring' | 'subscription_expired';
    subject: string;
    message: string;
    targetEmail?: string;
    targetName?: string;
    propertyId?: string;
    actionUrl?: string;
  }
) {
  try {
    const docPayload: Record<string, unknown> = {
      type: item.type,
      subject: item.subject.slice(0, 180),
      message: item.message.slice(0, 1800),
      status: 'pending',
      createdAt: serverTimestamp(),
    };
    if (item.targetEmail) docPayload.targetEmail = item.targetEmail.trim().toLowerCase();
    if (item.targetName) docPayload.targetName = item.targetName.trim().slice(0, 100);
    if (item.propertyId) docPayload.propertyId = item.propertyId;
    if (item.actionUrl) docPayload.actionUrl = item.actionUrl;

    await addDoc(collection(firestore, 'email_notification_queue'), docPayload);
  } catch (err) {
    console.error('Failed to queue email notification:', err);
  }
}

/**
 * Publishes a real-time in-app announcement and immediately dispatches real 24K gold
 * Gmail alerts to community members automatically — works for both Developers & Landlords
 * without waiting for manual developer action.
 */
export async function triggerNewListingNotifications(params: {
  firestore: Firestore;
  propertyId: string;
  propertyTitle: string;
  propertyLocation: string;
  propertyPrice: number;
  propertyType: string;
  firebaseUser: FirebaseUser;
  isDeveloper: boolean;
}): Promise<{ emailSentCount: number; queued: boolean }> {
  const {
    firestore,
    propertyId,
    propertyTitle,
    propertyLocation,
    propertyPrice,
    propertyType,
    firebaseUser,
    isDeveloper,
  } = params;

  const formattedPrice = `₹${Number(propertyPrice || 0).toLocaleString('en-IN')}/mo`;
  const title = `New ${propertyType}: ${propertyTitle}`;
  const message = `${propertyTitle} in ${propertyLocation} is now available (${formattedPrice}). Tap to explore photos, amenities, and booking options.`;
  const actionUrl = `/listings/${propertyId}`;

  // 1. Always publish real-time in-app notification for compulsory nearby property alerts
  const resolvedCoords = matchLocalCoordinates(`${propertyLocation} ${propertyTitle}`);
  try {
    await addDoc(collection(firestore, 'announcements'), {
      title: title.slice(0, 140),
      message: message.slice(0, 1000),
      type: 'new_listing',
      propertyId,
      actionUrl,
      createdAt: serverTimestamp(),
      ...(isDeveloper
        ? {
            propertyLocation: propertyLocation.slice(0, 160),
            ...(resolvedCoords
              ? { propertyLat: resolvedCoords.lat, propertyLng: resolvedCoords.lng }
              : {}),
          }
        : {}),
    });
  } catch (err) {
    console.error('Failed to publish live new-listing announcement:', err);
  }

  // 2. If developer is creating the listing, fetch community members directly and dispatch immediately
  if (isDeveloper) {
    try {
      const membersSnap = await getDocs(collection(firestore, 'community_members'));
      const recipients: EmailRecipient[] = [];
      membersSnap.forEach((docSnap) => {
        const data = docSnap.data();
        if (
          data?.subscribed !== false &&
          typeof data?.email === 'string' &&
          data.email.includes('@')
        ) {
          recipients.push({ email: data.email, name: data.name });
        }
      });

      if (recipients.length > 0) {
        const result = await sendRealEmailNotifications(
          {
            type: 'new_listing',
            recipients,
            subject: `New Listing in ${propertyLocation}: ${propertyTitle}`,
            message,
            propertyTitle,
            propertyLocation,
            propertyPrice,
            actionUrl,
            actionLabel: 'View Property Listing',
          },
          firebaseUser
        );

        if (result.ok && result.delivered > 0) {
          return { emailSentCount: result.delivered, queued: false };
        }
      }
    } catch (err) {
      console.error('Failed to dispatch new listing emails directly:', err);
    }
  } else {
    // 3. For Landlords (non-developers), call server auto-dispatch directly so emails go out immediately without a developer!
    const autoRes = await callAutoDispatch(
      {
        action: 'new_listing',
        propertyId,
        propertyTitle,
        propertyLocation,
        propertyPrice,
        propertyType,
        actionLabel: 'View Property Listing',
      },
      firebaseUser
    );
    if (autoRes?.ok && Number(autoRes?.delivered) > 0) {
      return { emailSentCount: Number(autoRes.delivered), queued: false };
    }
  }

  // 4. Fallback queue if SMTP wasn't available yet
  await queueEmailNotification(firestore, {
    type: 'new_listing',
    subject: `New Listing in ${propertyLocation}: ${propertyTitle}`,
    message,
    propertyId,
    actionUrl,
  });

  return { emailSentCount: 0, queued: true };
}

export async function triggerSubscriptionEmailAlert(params: {
  firestore: Firestore;
  firebaseUser: FirebaseUser;
  userName?: string;
  userEmail: string;
  planName: string;
  status: 'expiring' | 'expired';
  daysRemaining?: number;
}) {
  const { firestore, firebaseUser, userName, userEmail, planName, status, daysRemaining } = params;
  const dateKey = new Date().toISOString().slice(0, 10);
  const notifDocId = `sub_${status}_${dateKey}`;

  const title =
    status === 'expired'
      ? `Your ${planName} Subscription Expired`
      : daysRemaining === 0
      ? `Your ${planName} Expires Today`
      : daysRemaining === 1
      ? `Your ${planName} Expires Tomorrow`
      : `Your ${planName} Expires in ${daysRemaining} Days`;

  const message =
    status === 'expired'
      ? `Your ${planName} plan has ended. Renew anytime to keep Book Now access and verified landlord contact details.`
      : `Your ${planName} plan is ending soon. Renew early so you never lose access to Book Now and direct landlord contacts.`;

  try {
    await setDoc(
      doc(firestore, 'users', firebaseUser.uid, 'notifications', notifDocId),
      {
        title,
        message,
        type: status === 'expired' ? 'subscription_expired' : 'subscription_expiring',
        actionUrl: '/pricing',
        read: false,
        createdAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    console.error('Failed to save personal subscription notification:', err);
  }

  const emailType =
    status === 'expired' ? 'subscription_expired' : 'subscription_expiring';
  const result = await sendRealEmailNotifications(
    {
      type: emailType,
      recipients: [{ email: userEmail, name: userName }],
      planName,
      daysRemaining,
      actionUrl: '/pricing',
    },
    firebaseUser
  );

  if (!result.ok && result.needsGmailConnection) {
    await queueEmailNotification(firestore, {
      type: emailType,
      subject: title,
      message,
      targetEmail: userEmail,
      targetName: userName,
      actionUrl: '/pricing',
    });
  }
}
