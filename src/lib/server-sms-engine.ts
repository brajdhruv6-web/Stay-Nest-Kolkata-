import { validateStrictPhone } from './strict-validation';

export type SmsProviderName = 'twilio' | 'fast2sms' | 'msg91' | 'webhook' | 'none';

export interface SmsGatewayStatus {
  configured: boolean;
  provider: SmsProviderName;
  providerLabel: string;
  senderId?: string;
}

export interface SmsRecipient {
  phone: string;
  name?: string;
}

export interface SmsDispatchResult {
  ok: boolean;
  provider: SmsProviderName;
  delivered: number;
  failed: number;
  gatewayConfigured: boolean;
  error?: string;
  errors: string[];
}

function isSafeWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.endsWith('.internal') ||
      host.endsWith('.local')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function getSmsGatewayStatus(): SmsGatewayStatus {
  const twilioSid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const twilioToken = process.env.TWILIO_AUTH_TOKEN?.trim();
  const twilioFrom = process.env.TWILIO_FROM_NUMBER?.trim();
  if (twilioSid && twilioToken && twilioFrom) {
    return {
      configured: true,
      provider: 'twilio',
      providerLabel: 'Twilio SMS Gateway',
      senderId: twilioFrom,
    };
  }

  const fast2smsKey = process.env.FAST2SMS_API_KEY?.trim();
  if (fast2smsKey) {
    return {
      configured: true,
      provider: 'fast2sms',
      providerLabel: 'Fast2SMS (India)',
      senderId: process.env.FAST2SMS_SENDER_ID?.trim() || 'STAYNEST',
    };
  }

  const msg91Key = process.env.MSG91_AUTH_KEY?.trim();
  const msg91Sender = process.env.MSG91_SENDER_ID?.trim();
  if (msg91Key && msg91Sender) {
    return {
      configured: true,
      provider: 'msg91',
      providerLabel: 'MSG91 SMS Gateway',
      senderId: msg91Sender,
    };
  }

  const webhookUrl = process.env.SMS_WEBHOOK_URL?.trim();
  if (webhookUrl && isSafeWebhookUrl(webhookUrl)) {
    return {
      configured: true,
      provider: 'webhook',
      providerLabel: 'Custom HTTPS SMS Webhook',
    };
  }

  return {
    configured: false,
    provider: 'none',
    providerLabel: 'Not Configured',
  };
}

async function sendViaTwilio(
  e164Phone: string,
  message: string
): Promise<{ ok: boolean; error?: string }> {
  const sid = process.env.TWILIO_ACCOUNT_SID!.trim();
  const token = process.env.TWILIO_AUTH_TOKEN!.trim();
  const from = process.env.TWILIO_FROM_NUMBER!.trim();

  const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`;
  const basicAuth = Buffer.from(`${sid}:${token}`, 'utf8').toString('base64');
  const formBody = new URLSearchParams({
    To: e164Phone,
    From: from,
    Body: message,
  });

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basicAuth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: formBody.toString(),
  });

  if (res.ok) {
    return { ok: true };
  }
  const data = await res.json().catch(() => ({}));
  return {
    ok: false,
    error: data?.message || `Twilio HTTP ${res.status}`,
  };
}

async function sendViaFast2Sms(
  national10: string,
  message: string
): Promise<{ ok: boolean; error?: string }> {
  const apiKey = process.env.FAST2SMS_API_KEY!.trim();
  const route = process.env.FAST2SMS_ROUTE?.trim() || 'q';

  const res = await fetch('https://www.fast2sms.com/dev/bulkV2', {
    method: 'POST',
    headers: {
      authorization: apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      route,
      message,
      language: 'english',
      flash: 0,
      numbers: national10,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (res.ok && data?.return === true) {
    return { ok: true };
  }
  return {
    ok: false,
    error: Array.isArray(data?.message)
      ? data.message.join(', ')
      : data?.message || `Fast2SMS HTTP ${res.status}`,
  };
}

async function sendViaMsg91(
  e164Phone: string,
  message: string
): Promise<{ ok: boolean; error?: string }> {
  const authKey = process.env.MSG91_AUTH_KEY!.trim();
  const senderId = process.env.MSG91_SENDER_ID!.trim();
  const flowId = process.env.MSG91_FLOW_ID?.trim();
  const cleanDigits = e164Phone.replace(/^\+/, '');

  if (flowId) {
    const res = await fetch('https://control.msg91.com/api/v5/flow/', {
      method: 'POST',
      headers: {
        authkey: authKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        template_id: flowId,
        sender: senderId,
        short_url: '0',
        recipients: [{ mobiles: cleanDigits, message }],
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.type !== 'error') {
      return { ok: true };
    }
    return { ok: false, error: data?.message || `MSG91 HTTP ${res.status}` };
  }

  const res = await fetch('https://api.msg91.com/api/v2/sendsms', {
    method: 'POST',
    headers: {
      authkey: authKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      sender: senderId,
      route: '4',
      country: '91',
      sms: [{ message, to: [cleanDigits.slice(-10)] }],
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok && data?.type !== 'error') {
    return { ok: true };
  }
  return { ok: false, error: data?.message || `MSG91 HTTP ${res.status}` };
}

async function sendViaWebhook(
  e164Phone: string,
  message: string
): Promise<{ ok: boolean; error?: string }> {
  const webhookUrl = process.env.SMS_WEBHOOK_URL!.trim();
  if (!isSafeWebhookUrl(webhookUrl)) {
    return { ok: false, error: 'SMS webhook URL must be a public HTTPS endpoint.' };
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const authHeader = process.env.SMS_WEBHOOK_AUTH_HEADER?.trim();
  if (authHeader) {
    headers['Authorization'] = authHeader;
  }

  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      to: e164Phone,
      message,
      sender: 'Stay Nest Kolkata',
    }),
  });

  if (res.ok) return { ok: true };
  return { ok: false, error: `SMS webhook HTTP ${res.status}` };
}

export async function sendSingleSms(
  rawPhone: string,
  message: string
): Promise<{ ok: boolean; provider: SmsProviderName; error?: string }> {
  const status = getSmsGatewayStatus();
  if (!status.configured) {
    return {
      ok: false,
      provider: 'none',
      error:
        'SMS gateway not configured. Add TWILIO_ACCOUNT_SID + TWILIO_AUTH_TOKEN + TWILIO_FROM_NUMBER (or FAST2SMS_API_KEY / MSG91_AUTH_KEY) in Settings → Secrets.',
    };
  }

  const validated = validateStrictPhone(rawPhone);
  if (!validated.valid) {
    return {
      ok: false,
      provider: status.provider,
      error: validated.error || 'Invalid mobile number.',
    };
  }

  const cleanMsg = message.replace(/\0/g, '').trim().slice(0, 480);
  if (!cleanMsg) {
    return { ok: false, provider: status.provider, error: 'SMS message is empty.' };
  }

  try {
    if (status.provider === 'twilio') {
      const r = await sendViaTwilio(validated.e164, cleanMsg);
      return { ...r, provider: 'twilio' };
    }
    if (status.provider === 'fast2sms') {
      const r = await sendViaFast2Sms(validated.national10, cleanMsg);
      return { ...r, provider: 'fast2sms' };
    }
    if (status.provider === 'msg91') {
      const r = await sendViaMsg91(validated.e164, cleanMsg);
      return { ...r, provider: 'msg91' };
    }
    if (status.provider === 'webhook') {
      const r = await sendViaWebhook(validated.e164, cleanMsg);
      return { ...r, provider: 'webhook' };
    }
    return { ok: false, provider: 'none', error: 'No SMS provider configured.' };
  } catch (err: any) {
    return {
      ok: false,
      provider: status.provider,
      error: err?.message || 'SMS provider request failed.',
    };
  }
}

export async function dispatchBulkSms(
  recipients: SmsRecipient[],
  rawMessage: string
): Promise<SmsDispatchResult> {
  const status = getSmsGatewayStatus();
  if (!status.configured) {
    return {
      ok: false,
      provider: 'none',
      delivered: 0,
      failed: recipients.length,
      gatewayConfigured: false,
      error:
        'SMS gateway credentials are not set yet. Add FAST2SMS_API_KEY (India) or Twilio credentials in Settings → Secrets for live mobile SMS delivery.',
      errors: [],
    };
  }

  // Deduplicate by normalized E.164 mobile number
  const uniqueMap = new Map<string, { e164: string; name?: string }>();
  for (const r of recipients) {
    const check = validateStrictPhone(r.phone);
    if (check.valid && !uniqueMap.has(check.e164)) {
      uniqueMap.set(check.e164, { e164: check.e164, name: r.name });
    }
  }

  const validTargets = Array.from(uniqueMap.values());
  if (validTargets.length === 0) {
    return {
      ok: false,
      provider: status.provider,
      delivered: 0,
      failed: recipients.length,
      gatewayConfigured: true,
      error: 'No valid real mobile numbers found in the selected recipients.',
      errors: [],
    };
  }

  let delivered = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const target of validTargets) {
    const personalized = target.name
      ? rawMessage.replace(/\{name\}/gi, target.name.trim())
      : rawMessage.replace(/\{name\}/gi, 'Friend');

    const res = await sendSingleSms(target.e164, personalized);
    if (res.ok) {
      delivered++;
    } else {
      failed++;
      if (errors.length < 5 && res.error) {
        errors.push(`${target.e164}: ${res.error}`);
      }
    }
  }

  return {
    ok: delivered > 0,
    provider: status.provider,
    delivered,
    failed,
    gatewayConfigured: true,
    error: delivered === 0 ? errors[0] || 'SMS delivery failed.' : undefined,
    errors,
  };
}
