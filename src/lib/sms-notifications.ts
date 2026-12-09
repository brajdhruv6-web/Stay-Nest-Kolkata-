'use client';

import { getAuth, User as FirebaseUser } from 'firebase/auth';

export interface SmsRecipientInput {
  phone: string;
  name?: string;
}

export interface SendSmsResponse {
  ok: boolean;
  provider: string;
  delivered: number;
  failed: number;
  gatewayConfigured: boolean;
  error?: string;
  errors?: string[];
}

export interface SmsGatewayStatusResponse {
  configured: boolean;
  provider: string;
  providerLabel: string;
  senderId?: string;
}

export async function fetchSmsGatewayStatus(): Promise<SmsGatewayStatusResponse> {
  try {
    const res = await fetch('/api/notifications/send-sms', { cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    return {
      configured: Boolean(data?.configured),
      provider: data?.provider || 'none',
      providerLabel: data?.providerLabel || 'Not Configured',
      senderId: data?.senderId,
    };
  } catch {
    return {
      configured: false,
      provider: 'none',
      providerLabel: 'Not Configured',
    };
  }
}

export async function sendRealSmsNotifications(
  recipients: SmsRecipientInput[],
  message: string,
  firebaseUser?: FirebaseUser | null
): Promise<SendSmsResponse> {
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    let idToken: string | null = null;
    if (firebaseUser && typeof (firebaseUser as any).getIdToken === 'function') {
      idToken = await firebaseUser.getIdToken().catch(() => null);
    }
    if (!idToken) {
      const current = getAuth().currentUser;
      if (current && typeof current.getIdToken === 'function') {
        idToken = await current.getIdToken().catch(() => null);
      }
    }
    if (idToken) {
      headers['x-firebase-id-token'] = idToken;
    }

    const res = await fetch('/api/notifications/send-sms', {
      method: 'POST',
      headers,
      body: JSON.stringify({ recipients, message }),
    });

    const data = await res.json().catch(() => ({}));
    return {
      ok: Boolean(data?.ok),
      provider: data?.provider || 'none',
      delivered: Number(data?.delivered || 0),
      failed: Number(data?.failed || 0),
      gatewayConfigured: Boolean(data?.gatewayConfigured),
      error: data?.error,
      errors: Array.isArray(data?.errors) ? data.errors : undefined,
    };
  } catch (err: any) {
    console.error('Failed to send SMS notification:', err);
    return {
      ok: false,
      provider: 'none',
      delivered: 0,
      failed: recipients.length,
      gatewayConfigured: false,
      error: err?.message || 'Network error while sending SMS.',
    };
  }
}
