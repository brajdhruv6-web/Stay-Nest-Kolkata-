import fs from 'fs';
import path from 'path';
import nodemailer from 'nodemailer';
import { z } from 'zod';
import firebaseConfig from '../../firebase-applet-config.json';
import { validateStrictPhone } from './strict-validation';

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const recipientSchema = z.object({
  email: z
    .string()
    .trim()
    .min(5)
    .max(160)
    .refine((val) => EMAIL_REGEX.test(val), 'Invalid email address'),
  name: z.string().trim().max(100).optional(),
});

export const sendEmailSchema = z.object({
  type: z.enum([
    'community_welcome',
    'new_listing',
    'subscription_expiring',
    'subscription_expired',
    'broadcast',
    'daily_digest',
    'verification_otp',
  ]),
  recipients: z.array(recipientSchema).min(1).max(150),
  subject: z.string().trim().min(1).max(180).optional(),
  message: z.string().trim().min(1).max(4000).optional(),
  categoryLabel: z.string().trim().max(60).optional(),
  actionUrl: z.string().trim().max(500).optional(),
  actionLabel: z.string().trim().max(80).optional(),
  propertyTitle: z.string().trim().max(180).optional(),
  propertyLocation: z.string().trim().max(180).optional(),
  propertyPrice: z.number().min(0).max(10_000_000).optional(),
  planName: z.string().trim().max(80).optional(),
  daysRemaining: z
    .number()
    .finite()
    .transform((n) => Math.max(-36500, Math.min(36500, Math.round(n))))
    .optional(),
  otpCode: z.string().trim().max(12).optional(),
  digestSlot: z.enum(['morning', 'evening']).optional(),
  senderEmail: z
    .string()
    .trim()
    .max(160)
    .refine((val) => !val || EMAIL_REGEX.test(val), 'Invalid sender email address')
    .optional(),
  senderName: z.string().trim().max(100).optional(),
});

export type SendEmailInput = z.infer<typeof sendEmailSchema>;

export interface ResolvedSmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
}

export function stripHeaderControls(value: string): string {
  return value.replace(/[\r\n\0]+/g, ' ').trim();
}

export function escapeHtml(unsafe: string): string {
  return unsafe
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeActionUrl(url: string | undefined, origin: string): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/')) {
    return `${origin}${trimmed}`;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function normalizeSmtpHost(rawHost: string | undefined, user: string): string {
  const cleaned = (rawHost || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^smtps?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '');

  const isGmailUser =
    user.toLowerCase().endsWith('@gmail.com') || user.toLowerCase().endsWith('@googlemail.com');

  if (!cleaned) return 'smtp.gmail.com';
  if (
    cleaned.includes('@') ||
    cleaned.includes(' ') ||
    !cleaned.includes('.') ||
    (cleaned.includes('gmail') && cleaned !== 'smtp.gmail.com') ||
    (cleaned.includes('google') && cleaned !== 'smtp.gmail.com' && cleaned !== 'smtp.googlemail.com')
  ) {
    return 'smtp.gmail.com';
  }
  // If user is a Gmail account and rawHost looks like a bare domain (e.g. staynestkolkata.app or typo), fall back to smtp.gmail.com
  if (isGmailUser && !cleaned.startsWith('smtp.') && !cleaned.startsWith('mail.') && !cleaned.includes('relay')) {
    return 'smtp.gmail.com';
  }
  return cleaned;
}

function normalizeSmtpUser(rawUser: string | undefined): string {
  const cleaned = (rawUser || '').trim();
  if (!cleaned) return '';
  if (
    !cleaned.includes('@') &&
    cleaned.toLowerCase().endsWith('gmail.com') &&
    cleaned.length > 'gmail.com'.length
  ) {
    const localPart = cleaned.slice(0, -'gmail.com'.length);
    return `${localPart}@gmail.com`;
  }
  return cleaned;
}

export function resolveSmtpConfig(): ResolvedSmtpConfig | null {
  const user = normalizeSmtpUser(process.env.SMTP_USER);
  const rawPass = process.env.SMTP_PASS?.trim() || '';
  if (!user || !rawPass) return null;

  const host = normalizeSmtpHost(process.env.SMTP_HOST, user);
  const parsedPort = Number(process.env.SMTP_PORT);
  let port =
    Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535
      ? parsedPort
      : 465;

  // Gmail SMTP only accepts 465 (SSL) or 587 (STARTTLS); port 25/others time out on cloud runtimes
  if ((host === 'smtp.gmail.com' || host === 'smtp.googlemail.com') && port !== 465 && port !== 587) {
    port = 465;
  }

  const pass =
    host === 'smtp.gmail.com' || host === 'smtp.googlemail.com'
      ? rawPass.replace(/\s+/g, '')
      : rawPass;
  const from = process.env.SMTP_FROM?.trim() || `Stay Nest Kolkata <${user}>`;

  return {
    host,
    port,
    secure: port === 465,
    user,
    pass,
    from,
  };
}

export function isSmtpConfigured(): boolean {
  return Boolean(resolveSmtpConfig());
}

export function getMaskedSmtpSender(): string | null {
  const cfg = resolveSmtpConfig();
  if (!cfg?.user) return null;
  const [local, domain] = cfg.user.split('@');
  if (!domain) return cfg.user;
  const maskedLocal =
    local.length <= 3 ? `${local[0] || '*'}***` : `${local.slice(0, 3)}***${local.slice(-1)}`;
  return `${maskedLocal}@${domain}`;
}

export interface SenderEmailConfig {
  senderEmail: string | null;
  senderName: string;
}

let cachedFirestoreSender: { config: SenderEmailConfig; fetchedAt: number } | null = null;
const SENDER_CACHE_TTL_MS = 15_000;

export function formatSenderHeader(email: string, name?: string): string {
  const cleanEmail = stripHeaderControls(email).toLowerCase();
  const cleanName = stripHeaderControls(name || 'Stay Nest Kolkata').replace(/"/g, '');
  return cleanName ? `"${cleanName}" <${cleanEmail}>` : cleanEmail;
}

export async function fetchConfiguredSenderConfig(forceRefresh = false): Promise<SenderEmailConfig> {
  const store = loadStore();
  if (!forceRefresh && store.senderConfig?.senderEmail && EMAIL_REGEX.test(store.senderConfig.senderEmail)) {
    return {
      senderEmail: store.senderConfig.senderEmail,
      senderName: store.senderConfig.senderName || 'Stay Nest Kolkata',
    };
  }

  if (!forceRefresh && cachedFirestoreSender && Date.now() - cachedFirestoreSender.fetchedAt < SENDER_CACHE_TTL_MS) {
    return cachedFirestoreSender.config;
  }

  const config = firebaseConfig as { projectId?: string; firestoreDatabaseId?: string };
  const projectId = config.projectId;
  const databaseId = config.firestoreDatabaseId || '(default)';
  if (projectId) {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/databases/${encodeURIComponent(databaseId)}/documents/app_settings/email_config`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const res = await fetch(url, {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });
      if (res.ok) {
        const json = await res.json();
        const rawEmail = json?.fields?.senderEmail?.stringValue;
        const rawName = json?.fields?.senderName?.stringValue;
        const cleanEmail =
          typeof rawEmail === 'string' && EMAIL_REGEX.test(rawEmail.trim())
            ? stripHeaderControls(rawEmail).toLowerCase()
            : null;
        const cleanName =
          typeof rawName === 'string' && rawName.trim()
            ? stripHeaderControls(rawName).slice(0, 100)
            : 'Stay Nest Kolkata';

        const resolved: SenderEmailConfig = {
          senderEmail: cleanEmail,
          senderName: cleanName,
        };
        cachedFirestoreSender = { config: resolved, fetchedAt: Date.now() };
        if (cleanEmail) {
          store.senderConfig = { senderEmail: cleanEmail, senderName: cleanName };
          saveStore(store);
        }
        return resolved;
      }
    } catch {
      // Fall back to local store / env defaults silently
    } finally {
      clearTimeout(timer);
    }
  }

  const fallback: SenderEmailConfig = {
    senderEmail: store.senderConfig?.senderEmail || null,
    senderName: store.senderConfig?.senderName || 'Stay Nest Kolkata',
  };
  cachedFirestoreSender = { config: fallback, fetchedAt: Date.now() };
  return fallback;
}

export function updateConfiguredSenderConfig(patch: {
  senderEmail?: string | null;
  senderName?: string | null;
}): SenderEmailConfig {
  const store = loadStore();
  const cleanEmail =
    typeof patch.senderEmail === 'string' && EMAIL_REGEX.test(patch.senderEmail.trim())
      ? stripHeaderControls(patch.senderEmail).toLowerCase()
      : null;
  const cleanName =
    typeof patch.senderName === 'string' && patch.senderName.trim()
      ? stripHeaderControls(patch.senderName).slice(0, 100)
      : 'Stay Nest Kolkata';

  store.senderConfig = {
    senderEmail: cleanEmail,
    senderName: cleanName,
  };
  saveStore(store);
  cachedFirestoreSender = {
    config: store.senderConfig,
    fetchedAt: Date.now(),
  };
  return store.senderConfig;
}

export async function verifyFirebaseIdToken(
  idToken: string
): Promise<{ uid: string; email?: string; emailVerified?: boolean } | null> {
  const apiKey = firebaseConfig.apiKey;
  if (!apiKey || !idToken) return null;
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        cache: 'no-store',
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    const user = data?.users?.[0];
    if (!user?.localId) return null;
    return {
      uid: user.localId,
      email: user.email,
      emailVerified: Boolean(user.emailVerified),
    };
  } catch (err) {
    console.error('Failed to verify Firebase ID token:', err);
    return null;
  }
}

/**
 * Builds the 24K Premium Gold Shining Stay Nest Kolkata email template.
 * All dynamic fields are strictly HTML-escaped.
 */
export function buildEmailContent(
  input: SendEmailInput,
  recipientName: string | undefined,
  origin: string
): { subject: string; textBody: string; htmlBody: string } {
  const safeGreeting = recipientName?.trim() ? `Hi ${recipientName.trim()},` : 'Hello,';
  const safeActionUrl = sanitizeActionUrl(input.actionUrl, origin);

  let subject = input.subject || 'Stay Nest Kolkata Notification';
  let headline = input.subject || 'Stay Nest Kolkata Update';
  let badgeLabel = input.categoryLabel || 'Stay Nest Notification';
  let bodyText = input.message || '';
  let ctaLabel = input.actionLabel?.trim() || 'Open Stay Nest Kolkata';
  let ctaUrl = safeActionUrl || origin;
  let otpHighlightHtml = '';

  if (input.type === 'verification_otp') {
    const code = stripHeaderControls(input.otpCode || '');
    subject = `${code} is your Stay Nest Kolkata verification code`;
    headline = 'Verify Your Real Email Address';
    badgeLabel = 'Account Security Verification';
    bodyText =
      'Enter this 6-digit verification code on Stay Nest Kolkata to confirm your real email address and finish creating your account. This code expires in 5 minutes and cannot be shared with anyone.';
    ctaLabel = 'Open Stay Nest Kolkata';
    ctaUrl = `${origin}/signup`;
    otpHighlightHtml = `
      <div style="margin:0 0 24px;padding:18px 20px;border-radius:12px;background-color:#fdf7e3;border:1.5px dashed #d4af37;text-align:center;">
        <div style="font-size:11px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;color:#8c5e00;margin-bottom:6px;">Your 6-Digit Verification Code</div>
        <div style="font-size:34px;font-weight:800;letter-spacing:0.24em;color:#241500;font-family:'Courier New',Courier,monospace;">${escapeHtml(code)}</div>
      </div>`;
  } else if (input.type === 'community_welcome') {
    const memberLabel = recipientName?.trim() || 'Friend';
    subject = `Welcome to Stay Nest Kolkata, ${memberLabel}!`;
    headline = 'Welcome to the Stay Nest Kolkata Community';
    badgeLabel = 'Welcome Notification';
    bodyText =
      `Welcome aboard, ${memberLabel}! You have officially joined the Stay Nest Kolkata community.\n\n` +
      'From now on, you will receive real-time email notifications whenever:\n' +
      '• New verified rooms, PGs, or hotels are listed across Kolkata\n' +
      '• Your Premium or Book Now subscription is expiring or needs renewal\n' +
      '• Daily curated room highlights and official app updates go live\n\n' +
      'Tip: Open your Stay Nest Kolkata inbox anytime to claim your complimentary 3-Day Premium welcome gift and browse verified stays.';
    ctaLabel = input.actionLabel?.trim() || 'Explore Verified Stays in Kolkata';
    ctaUrl = `${origin}/`;
  } else if (input.type === 'daily_digest') {
    const slotLabel = input.digestSlot === 'evening' ? 'Evening Highlights' : 'Morning Highlights';
    badgeLabel = input.categoryLabel || `Daily ${slotLabel}`;
    subject = input.subject || 'Today on Stay Nest Kolkata — Fresh Verified Stays';
    headline = input.subject || 'Discover Verified Rooms & PGs in Kolkata';
    bodyText =
      input.message ||
      'Fresh verified rooms, student PGs, and budget-friendly stays across Kolkata are waiting for you on Stay Nest Kolkata. Open the app today to browse listings, save favorites, and book instantly.';
    ctaLabel = input.actionLabel?.trim() || 'Explore Stay Nest Kolkata';
    ctaUrl = safeActionUrl || `${origin}/`;
  } else if (input.type === 'subscription_expired') {
    const plan = input.planName || 'Premium';
    subject = `Your Stay Nest Kolkata ${plan} Subscription Has Expired`;
    headline = 'Your Subscription Has Ended';
    badgeLabel = 'Subscription Expired';
    bodyText = `Your ${plan} plan on Stay Nest Kolkata has expired. Renew your plan anytime to regain instant Book Now access, direct landlord contact numbers, and your Premium badge.`;
    ctaLabel = input.actionLabel?.trim() || 'Renew Subscription';
    ctaUrl = `${origin}/pricing`;
  } else if (input.type === 'subscription_expiring') {
    const plan = input.planName || 'Premium';
    const days = input.daysRemaining ?? 1;
    const timing =
      days <= 0
        ? 'expires today'
        : days === 1
        ? 'expires tomorrow'
        : `expires in ${days} days`;
    subject = `Reminder: Your Stay Nest Kolkata ${plan} ${timing}`;
    headline = 'Subscription Expiring Soon';
    badgeLabel = 'Subscription Alert';
    bodyText = `Just a heads-up: your ${plan} subscription on Stay Nest Kolkata ${timing}. Renew early so you never lose access to Book Now reservations and verified landlord contact details.`;
    ctaLabel = input.actionLabel?.trim() || 'View Plans & Renew';
    ctaUrl = `${origin}/pricing`;
  } else if (input.type === 'new_listing') {
    const propTitle = input.propertyTitle || 'New Verified Property';
    const propLoc = input.propertyLocation || 'Kolkata';
    const propPrice =
      typeof input.propertyPrice === 'number' && input.propertyPrice > 0
        ? `₹${input.propertyPrice.toLocaleString('en-IN')}/month`
        : '';
    subject =
      input.subject || `New Listing in ${propLoc}: ${propTitle} — Stay Nest Kolkata`;
    headline = propTitle;
    badgeLabel = 'New Property Listed';
    bodyText =
      input.message ||
      `A new verified stay is now live in ${propLoc}${propPrice ? ` starting at ${propPrice}` : ''}. Check photos, amenities, and room availability before it gets booked.`;
    ctaLabel = input.actionLabel?.trim() || 'View Property Details';
    ctaUrl = safeActionUrl || `${origin}/`;
  }

  const cleanSubject = stripHeaderControls(subject);
  const textBody = [
    safeGreeting,
    '',
    headline,
    ...(input.type === 'verification_otp' && input.otpCode
      ? ['', `Verification Code: ${input.otpCode}`]
      : []),
    '',
    bodyText,
    '',
    `${ctaLabel}: ${ctaUrl}`,
    '',
    '— Stay Nest Kolkata Team',
    'Category: Housing/Education',
  ].join('\n');

  const escapedBodyHtml = escapeHtml(bodyText).replace(/\n/g, '<br/>');

  // 24K Premium Gold Shining Email Card & Shimmering Gold Button
  const htmlBody = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
</head>
<body style="margin:0;padding:0;background-color:#faf6ec;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1f1608;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#faf6ec;padding:28px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background-color:#ffffff;border-radius:14px;overflow:hidden;border:1.5px solid #d4af37;box-shadow:0 10px 30px rgba(184,134,11,0.18);">
          <tr>
            <td style="height:5px;line-height:5px;font-size:0;background-color:#d4af37;background:linear-gradient(90deg,#8c5e00 0%,#f6dd82 25%,#fff7cc 50%,#d4af37 75%,#8c5e00 100%);">&nbsp;</td>
          </tr>
          <tr>
            <td style="background-color:#b8860b;background:linear-gradient(135deg,#784c00 0%,#c49118 28%,#f7dc79 52%,#c49118 76%,#6e4300 100%);padding:26px 28px;color:#ffffff;">
              <div style="font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#fff8dc;text-shadow:0 1px 2px rgba(45,25,0,0.45);">${escapeHtml(badgeLabel)}</div>
              <div style="font-size:24px;font-weight:800;margin-top:6px;letter-spacing:-0.01em;color:#ffffff;text-shadow:0 1px 3px rgba(45,25,0,0.5);">Stay Nest Kolkata</div>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <p style="margin:0 0 12px;font-size:15px;color:#524328;">${escapeHtml(safeGreeting)}</p>
              <h1 style="margin:0 0 14px;font-size:21px;line-height:1.35;color:#1c1406;font-weight:700;">${escapeHtml(headline)}</h1>
              ${otpHighlightHtml}
              <p style="margin:0 0 26px;font-size:15px;line-height:1.68;color:#3f3524;">${escapedBodyHtml}</p>
              <table role="presentation" cellspacing="0" cellpadding="0">
                <tr>
                  <td style="border-radius:10px;background-color:#d4af37;background:linear-gradient(135deg,#a37200 0%,#e9c34d 34%,#fff0a8 52%,#d49f1f 74%,#8c5e00 100%);border:1px solid #e6c35c;box-shadow:0 4px 14px rgba(184,134,11,0.34);">
                    <a href="${escapeHtml(ctaUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 26px;font-size:14px;font-weight:700;letter-spacing:0.01em;color:#241500;text-decoration:none;text-shadow:0 1px 0 rgba(255,249,220,0.65);">${escapeHtml(ctaLabel)}</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="background-color:#fdfaf2;border-top:1px solid #f0e0b2;padding:18px 28px;font-size:12px;color:#786336;line-height:1.5;">
              You received this real-time notification from <strong style="color:#523c10;">Stay Nest Kolkata</strong> (Housing &amp; Education).
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject: cleanSubject, textBody, htmlBody };
}

function buildMimeMessage(params: {
  to: string;
  subject: string;
  textBody: string;
  htmlBody: string;
  fromHeader?: string;
  replyTo?: string;
}): string {
  const boundary = `staynest_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  const encodedSubject = `=?UTF-8?B?${Buffer.from(stripHeaderControls(params.subject), 'utf8').toString('base64')}?=`;
  const cleanTo = stripHeaderControls(params.to);

  const lines = [
    ...(params.fromHeader ? [`From: ${stripHeaderControls(params.fromHeader)}`] : []),
    ...(params.replyTo ? [`Reply-To: ${stripHeaderControls(params.replyTo)}`] : []),
    `To: ${cleanTo}`,
    `Subject: ${encodedSubject}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(params.textBody, 'utf8').toString('base64'),
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(params.htmlBody, 'utf8').toString('base64'),
    '',
    `--${boundary}--`,
  ];

  const raw = lines.join('\r\n');
  return Buffer.from(raw, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export async function sendViaGmailApi(
  accessToken: string,
  to: string,
  subject: string,
  textBody: string,
  htmlBody: string,
  options?: { senderEmail?: string | null; senderName?: string }
): Promise<{ ok: boolean; error?: string; authExpired?: boolean }> {
  const cleanSender =
    options?.senderEmail && EMAIL_REGEX.test(options.senderEmail.trim())
      ? stripHeaderControls(options.senderEmail).toLowerCase()
      : undefined;
  const raw = buildMimeMessage({
    to,
    subject,
    textBody,
    htmlBody,
    fromHeader: cleanSender ? formatSenderHeader(cleanSender, options?.senderName) : undefined,
    replyTo: cleanSender,
  });
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  });

  if (res.ok) {
    return { ok: true };
  }

  let errorDetail = `Gmail API HTTP ${res.status}`;
  try {
    const errJson = await res.json();
    if (errJson?.error?.message) {
      errorDetail = errJson.error.message;
    }
  } catch {
    // ignore JSON parse failure
  }

  return {
    ok: false,
    error: errorDetail,
    authExpired: res.status === 401 || res.status === 403,
  };
}

let lastWorkingSmtpEndpoint: { host: string; port: number; secure: boolean } | null = null;

function buildSmtpCandidates(
  smtpConfig: ResolvedSmtpConfig
): Array<{ host: string; port: number; secure: boolean; requireTLS?: boolean }> {
  const candidates: Array<{ host: string; port: number; secure: boolean; requireTLS?: boolean }> = [];
  const pushUnique = (item: { host: string; port: number; secure: boolean; requireTLS?: boolean }) => {
    if (!candidates.some((c) => c.host === item.host && c.port === item.port)) {
      candidates.push(item);
    }
  };

  if (lastWorkingSmtpEndpoint) {
    pushUnique({
      ...lastWorkingSmtpEndpoint,
      requireTLS: !lastWorkingSmtpEndpoint.secure,
    });
  }

  pushUnique({
    host: smtpConfig.host,
    port: smtpConfig.port,
    secure: smtpConfig.port === 465,
    requireTLS: smtpConfig.port === 587,
  });

  // Always offer automatic 465 <-> 587 fallback on the configured host
  if (smtpConfig.port !== 465) {
    pushUnique({ host: smtpConfig.host, port: 465, secure: true });
  }
  if (smtpConfig.port !== 587) {
    pushUnique({ host: smtpConfig.host, port: 587, secure: false, requireTLS: true });
  }

  // If the sender is a Gmail address and custom host failed, also try smtp.gmail.com directly
  const isGmailUser =
    smtpConfig.user.toLowerCase().endsWith('@gmail.com') ||
    smtpConfig.user.toLowerCase().endsWith('@googlemail.com');
  if (isGmailUser && smtpConfig.host !== 'smtp.gmail.com') {
    pushUnique({ host: 'smtp.gmail.com', port: 465, secure: true });
    pushUnique({ host: 'smtp.gmail.com', port: 587, secure: false, requireTLS: true });
  }

  return candidates;
}

function isNetworkOrConnectionError(err: any): boolean {
  const code = String(err?.code || '').toUpperCase();
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === 'ETIMEDOUT' ||
    code === 'ECONNECTION' ||
    code === 'ESOCKET' ||
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND' ||
    code === 'EHOSTUNREACH' ||
    msg.includes('timeout') ||
    msg.includes('connect') ||
    msg.includes('socket')
  );
}

function formatFriendlySmtpError(err: any): string {
  const code = String(err?.code || '').toUpperCase();
  const msg = String(err?.message || 'SMTP delivery error');
  if (code === 'EAUTH' || msg.includes('535') || msg.toLowerCase().includes('username and password not accepted')) {
    return 'Gmail rejected SMTP login. Use a 16-character Google App Password for SMTP_PASS, or connect Personal Gmail in Admin.';
  }
  if (isNetworkOrConnectionError(err)) {
    return `SMTP connection failed (${msg}). Verify SMTP_HOST=smtp.gmail.com and port 465/587, or connect Personal Gmail in Admin.`;
  }
  return msg;
}

let cachedSmtpHealth: { checkedAt: number; verified: boolean; error?: string } | null = null;
const SMTP_HEALTH_CACHE_MS = 120_000;

export async function verifySmtpHealth(force = false): Promise<{
  configured: boolean;
  verified: boolean;
  error?: string;
}> {
  const smtpConfig = resolveSmtpConfig();
  if (!smtpConfig) {
    return { configured: false, verified: false };
  }
  if (!force && cachedSmtpHealth && Date.now() - cachedSmtpHealth.checkedAt < SMTP_HEALTH_CACHE_MS) {
    return {
      configured: true,
      verified: cachedSmtpHealth.verified,
      error: cachedSmtpHealth.error,
    };
  }

  const candidates = buildSmtpCandidates(smtpConfig);
  let lastErr: any = null;
  for (const candidate of candidates) {
    const t = nodemailer.createTransport({
      host: candidate.host,
      port: candidate.port,
      secure: candidate.secure,
      requireTLS: candidate.requireTLS,
      auth: { user: smtpConfig.user, pass: smtpConfig.pass },
      connectionTimeout: 4_000,
      greetingTimeout: 4_000,
      socketTimeout: 6_000,
    });
    try {
      await t.verify();
      t.close();
      lastWorkingSmtpEndpoint = {
        host: candidate.host,
        port: candidate.port,
        secure: candidate.secure,
      };
      cachedSmtpHealth = { checkedAt: Date.now(), verified: true };
      return { configured: true, verified: true };
    } catch (err: any) {
      lastErr = err;
      try {
        t.close();
      } catch {
        // ignore
      }
      if (!isNetworkOrConnectionError(err)) {
        break;
      }
    }
  }

  const friendly = formatFriendlySmtpError(lastErr);
  cachedSmtpHealth = { checkedAt: Date.now(), verified: false, error: friendly };
  return { configured: true, verified: false, error: friendly };
}

export async function dispatchViaSmtp(
  payload: SendEmailInput,
  origin: string
): Promise<{
  ok: boolean;
  mode: 'smtp' | 'queued_only';
  delivered: number;
  failed: number;
  needsGmailConnection: boolean;
  error?: string;
  errors: string[];
}> {
  const smtpConfig = resolveSmtpConfig();
  if (!smtpConfig) {
    return {
      ok: false,
      mode: 'queued_only',
      delivered: 0,
      failed: 0,
      needsGmailConnection: true,
      errors: [],
    };
  }

  const uniqueRecipients = Array.from(
    new Map(payload.recipients.map((r) => [r.email.toLowerCase(), r])).values()
  );

  const candidates = buildSmtpCandidates(smtpConfig);
  let activeTransporter: ReturnType<typeof nodemailer.createTransport> | null = null;
  let lastConnectError: any = null;

  for (const candidate of candidates) {
    const transporter = nodemailer.createTransport({
      host: candidate.host,
      port: candidate.port,
      secure: candidate.secure,
      requireTLS: candidate.requireTLS,
      pool: true,
      maxConnections: 3,
      auth: {
        user: smtpConfig.user,
        pass: smtpConfig.pass,
      },
      connectionTimeout: 6_000,
      greetingTimeout: 6_000,
      socketTimeout: 12_000,
    });

    try {
      await transporter.verify();
      activeTransporter = transporter;
      lastWorkingSmtpEndpoint = {
        host: candidate.host,
        port: candidate.port,
        secure: candidate.secure,
      };
      break;
    } catch (verifyErr: any) {
      lastConnectError = verifyErr;
      try {
        transporter.close();
      } catch {
        // ignore close error
      }
      console.warn(
        `SMTP verify failed on ${candidate.host}:${candidate.port}:`,
        verifyErr?.message || verifyErr
      );
      // Auth failures won't be fixed by switching ports on the same server
      if (!isNetworkOrConnectionError(verifyErr)) {
        break;
      }
    }
  }

  if (!activeTransporter) {
    const friendlyError = formatFriendlySmtpError(lastConnectError);
    return {
      ok: false,
      mode: 'queued_only',
      delivered: 0,
      failed: uniqueRecipients.length,
      needsGmailConnection: true,
      error: friendlyError,
      errors: [friendlyError],
    };
  }

  let delivered = 0;
  let failed = 0;
  const errors: string[] = [];

  const configuredSender = await fetchConfiguredSenderConfig();
  const effectiveSenderEmail =
    payload.senderEmail && EMAIL_REGEX.test(payload.senderEmail.trim())
      ? stripHeaderControls(payload.senderEmail).toLowerCase()
      : configuredSender.senderEmail;
  const effectiveSenderName =
    payload.senderName?.trim() || configuredSender.senderName || 'Stay Nest Kolkata';
  const fromHeader = effectiveSenderEmail
    ? formatSenderHeader(effectiveSenderEmail, effectiveSenderName)
    : smtpConfig.from;

  try {
    for (const recipient of uniqueRecipients) {
      const { subject, textBody, htmlBody } = buildEmailContent(
        payload,
        recipient.name,
        origin
      );
      try {
        await activeTransporter.sendMail({
          from: fromHeader,
          ...(effectiveSenderEmail ? { replyTo: effectiveSenderEmail } : {}),
          envelope: {
            from: smtpConfig.user,
            to: recipient.email,
          },
          to: recipient.email,
          subject,
          text: textBody,
          html: htmlBody,
        });
        delivered++;
      } catch (err: any) {
        const friendly = formatFriendlySmtpError(err);
        console.warn(`SMTP sendMail failed for ${recipient.email}:`, err?.message || err);
        failed++;
        if (errors.length < 5) {
          errors.push(`${recipient.email}: ${friendly}`);
        }
        if (err?.code === 'ENOTFOUND' || err?.code === 'EAUTH' || err?.code === 'ECONNECTION') {
          break;
        }
      }
    }
  } finally {
    try {
      activeTransporter.close();
    } catch {
      // ignore
    }
  }

  return {
    ok: delivered > 0,
    mode: delivered > 0 ? 'smtp' : 'queued_only',
    delivered,
    failed,
    needsGmailConnection: delivered === 0,
    error:
      delivered === 0
        ? errors[0] ||
          'SMTP delivery failed. Verify SMTP_HOST=smtp.gmail.com, SMTP_USER, and Gmail App Password.'
        : undefined,
    errors,
  };
}

// =====================================================================
// Server-Side 24/7 Automation Store & Scheduler
// 1. Unattended New Listing Email + SMS Dispatch
// 2. Unattended Subscription Expiring / Expired Reminders
// 3. Automated 2x Daily App Engagement Emails (Morning & Evening IST)
// Zero developer login required once server SMTP is active.
// =====================================================================

export interface StoredSubscriber {
  email: string;
  name?: string;
  phone?: string;
  addedAt: number;
}

export interface StoredSubscriptionRecord {
  uid: string;
  email: string;
  name?: string;
  phone?: string;
  planName: string;
  expiresAtMs: number;
  lastNotifiedKey?: string;
}

export interface DailyDigestConfig {
  enabled: boolean;
  morningHourIst: number; // 0-23, default 9 (9:00 AM IST)
  eveningHourIst: number; // 0-23, default 18 (6:00 PM IST)
  actionLabel: string;
  customMorningSubject?: string;
  customMorningMessage?: string;
  customEveningSubject?: string;
  customEveningMessage?: string;
  lastSentKeys: string[]; // e.g. ["2026-12-05_morning", "2026-12-05_evening"]
  lastMorningSentAt?: number;
  lastEveningSentAt?: number;
  totalDailyEmailsSent: number;
}

interface AutoNotifyStore {
  subscribers: Record<string, StoredSubscriber>;
  subscriptions: Record<string, StoredSubscriptionRecord>;
  dailyDigest: DailyDigestConfig;
  senderConfig?: SenderEmailConfig;
  lastOrigin: string;
}

const DEFAULT_DAILY_DIGEST: DailyDigestConfig = {
  enabled: true,
  morningHourIst: 9,
  eveningHourIst: 18,
  actionLabel: 'Open Stay Nest Kolkata',
  lastSentKeys: [],
  totalDailyEmailsSent: 0,
};

const MORNING_ROTATING_CAMPAIGNS: Array<{ subject: string; message: string; actionUrl: string }> = [
  {
    subject: 'Good Morning! Fresh Verified Rooms & PGs in Kolkata Await You',
    message:
      'Start your day by checking the newest verified student rooms, single PGs, and budget hotels across Salt Lake, New Town, Jadavpur, and South Kolkata.\n\nSave your top picks to your Wishlist before they get booked out!',
    actionUrl: '/',
  },
  {
    subject: 'Don’t Miss Your Complimentary 3-Day Premium Gift on Stay Nest Kolkata',
    message:
      'Have you checked your Stay Nest Kolkata inbox yet? Unlock verified landlord contact details, instant Book Now access, and curated student stays across Kolkata with zero brokerage.',
    actionUrl: '/pricing',
  },
  {
    subject: 'Morning Stay Pick: Find Safe, Verified PGs Near Your College',
    message:
      'Looking for a comfortable room near your college or coaching hub? Stay Nest Kolkata lists real landlord-verified stays with transparent monthly rent, photos, and amenities.',
    actionUrl: '/',
  },
  {
    subject: 'Instant Room Booking Starts at Just ₹19 on Stay Nest Kolkata',
    message:
      'Need to lock in a room fast? Grab the 3-Day Book Now Pass for just ₹19 or go Golden 1-Week Premium to contact landlords directly and book your stay in minutes.',
    actionUrl: '/pricing',
  },
  {
    subject: 'Explore Top-Rated Boys, Girls & Co-ed PGs in Kolkata Today',
    message:
      'Filter verified Kolkata stays by locality, budget, Wi-Fi, AC, and gender preference in seconds. Come back to Stay Nest Kolkata and see what is newly available today.',
    actionUrl: '/',
  },
  {
    subject: 'Weekend Housing Alert: Best Value Rooms Available Across Kolkata',
    message:
      'Weekends are the best time to shortlist rooms and schedule visits! Open Stay Nest Kolkata to browse verified photos, compare rents, and request a guided visit.',
    actionUrl: '/',
  },
  {
    subject: 'Your Smart Housing Companion in Kolkata — Check Today’s Updates',
    message:
      'From Salt Lake Sector V to Park Street and Gariahat, Stay Nest Kolkata brings verified PGs, rooms, and hotels right to your fingertips. Tap below to explore today’s listings.',
    actionUrl: '/',
  },
];

const EVENING_ROTATING_CAMPAIGNS: Array<{ subject: string; message: string; actionUrl: string }> = [
  {
    subject: 'Evening Check-In: Top Trending Stays in Kolkata Today',
    message:
      'Before you wrap up your day, take 60 seconds to browse the most-viewed rooms and PGs on Stay Nest Kolkata. Shortlist your favorites now so you never miss a great deal!',
    actionUrl: '/',
  },
  {
    subject: 'Still Searching for a Room in Kolkata? Let Stay Nest Help!',
    message:
      'Skip brokers and fake listings. Every property on Stay Nest Kolkata is built to help students and professionals find trustworthy stays quickly and safely. Tap below to explore.',
    actionUrl: '/',
  },
  {
    subject: 'Evening Reminder: Compare Rents & Amenities in Your Wishlist',
    message:
      'Open your Stay Nest Kolkata Wishlist tonight to compare your saved rooms, check availability, and reserve your preferred room with Book Now before someone else does.',
    actionUrl: '/wishlist',
  },
  {
    subject: 'Upgrade Your Stay Search with Golden Premium on Stay Nest Kolkata',
    message:
      'Unlock direct verified landlord numbers, instant booking access, and priority agent-guided visits across Kolkata. Check our pocket-friendly student plans tonight.',
    actionUrl: '/pricing',
  },
  {
    subject: 'Landlords Are Listing New Kolkata Rooms Every Day',
    message:
      'Fresh single rooms, shared PGs, and student-friendly flats are added regularly on Stay Nest Kolkata. Open the app this evening to discover newly posted spaces.',
    actionUrl: '/',
  },
  {
    subject: 'Get the Stay Nest Kolkata App Experience on Android & iOS',
    message:
      'Want faster access to verified Kolkata housing, instant booking alerts, and live updates? Visit our Download page and keep Stay Nest Kolkata just one tap away.',
    actionUrl: '/download',
  },
  {
    subject: 'Ready for a Fresh Week? Lock In Your Ideal Kolkata Stay Tonight',
    message:
      'Plan ahead for the week! Browse verified stays near colleges, IT parks, and metro stations on Stay Nest Kolkata and book your next home with confidence.',
    actionUrl: '/',
  },
];

const STORE_FILE = path.join('/tmp', 'staynest-auto-notify-store.json');
let memoryStore: AutoNotifyStore | null = null;
let schedulerStarted = false;
let autoCheckRunning = false;
let dailyDigestRunning = false;

function getIstDateParts(nowDate: Date = new Date()): {
  dateKey: string;
  hour: number;
  minute: number;
  dayOfWeek: number;
} {
  // IST is UTC + 5 hours 30 minutes (no DST)
  const istMs = nowDate.getTime() + 5.5 * 60 * 60 * 1000;
  const ist = new Date(istMs);
  const year = ist.getUTCFullYear();
  const month = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const day = String(ist.getUTCDate()).padStart(2, '0');
  return {
    dateKey: `${year}-${month}-${day}`,
    hour: ist.getUTCHours(),
    minute: ist.getUTCMinutes(),
    dayOfWeek: ist.getUTCDay(),
  };
}

function loadStore(): AutoNotifyStore {
  if (memoryStore) return memoryStore;
  try {
    if (fs.existsSync(STORE_FILE)) {
      const raw = fs.readFileSync(STORE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<AutoNotifyStore>;
      if (parsed && typeof parsed === 'object') {
        memoryStore = {
          subscribers: parsed.subscribers || {},
          subscriptions: parsed.subscriptions || {},
          dailyDigest: {
            ...DEFAULT_DAILY_DIGEST,
            ...(parsed.dailyDigest || {}),
            lastSentKeys: Array.isArray(parsed.dailyDigest?.lastSentKeys)
              ? parsed.dailyDigest!.lastSentKeys.slice(-20)
              : [],
          },
          senderConfig: parsed.senderConfig,
          lastOrigin: parsed.lastOrigin || 'https://staynestkolkata.app',
        };
        return memoryStore;
      }
    }
  } catch (err) {
    console.warn('Could not read auto-notify cache file, starting fresh:', err);
  }
  memoryStore = {
    subscribers: {},
    subscriptions: {},
    dailyDigest: { ...DEFAULT_DAILY_DIGEST },
    lastOrigin: 'https://staynestkolkata.app',
  };
  return memoryStore;
}

function saveStore(store: AutoNotifyStore) {
  memoryStore = store;
  try {
    fs.writeFileSync(STORE_FILE, JSON.stringify(store), 'utf8');
  } catch (err) {
    console.warn('Could not persist auto-notify cache file:', err);
  }
}

export function registerServerSubscribers(
  items: Array<{ email: string; name?: string; phone?: string }>,
  origin?: string
) {
  const store = loadStore();
  let changed = false;
  if (origin && origin.startsWith('http')) {
    store.lastOrigin = origin;
  }
  for (const item of items) {
    const cleanEmail = item.email?.trim().toLowerCase();
    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) continue;
    const phoneCheck = item.phone ? validateStrictPhone(item.phone) : null;
    const cleanPhone = phoneCheck?.valid ? phoneCheck.e164 : undefined;
    const existing = store.subscribers[cleanEmail];
    if (
      !existing ||
      (item.name && item.name.trim() !== existing.name) ||
      (cleanPhone && cleanPhone !== existing.phone)
    ) {
      store.subscribers[cleanEmail] = {
        email: cleanEmail,
        name: item.name?.trim() || existing?.name,
        phone: cleanPhone || existing?.phone,
        addedAt: existing?.addedAt || Date.now(),
      };
      changed = true;
    }
  }
  if (changed) saveStore(store);
}

export function registerServerSubscription(record: {
  uid: string;
  email: string;
  name?: string;
  phone?: string;
  planName: string;
  expiresAtMs: number;
  origin?: string;
}) {
  const cleanEmail = record.email?.trim().toLowerCase();
  if (!record.uid || !cleanEmail || !EMAIL_REGEX.test(cleanEmail) || !record.planName) {
    return;
  }
  const store = loadStore();
  if (record.origin && record.origin.startsWith('http')) {
    store.lastOrigin = record.origin;
  }
  const phoneCheck = record.phone ? validateStrictPhone(record.phone) : null;
  const cleanPhone = phoneCheck?.valid ? phoneCheck.e164 : undefined;
  const existing = store.subscriptions[record.uid];
  store.subscriptions[record.uid] = {
    uid: record.uid,
    email: cleanEmail,
    name: record.name?.trim() || existing?.name,
    phone: cleanPhone || existing?.phone,
    planName: record.planName,
    expiresAtMs: record.expiresAtMs,
    lastNotifiedKey: existing?.lastNotifiedKey,
  };
  // Also make sure subscribed users are in the general subscriber pool for 2x daily digests
  if (!store.subscribers[cleanEmail]) {
    store.subscribers[cleanEmail] = {
      email: cleanEmail,
      name: record.name?.trim(),
      phone: cleanPhone,
      addedAt: Date.now(),
    };
  }
  saveStore(store);
  ensureBackgroundScheduler();
}

export function getRegisteredSubscribers(): Array<{ email: string; name?: string; phone?: string }> {
  const store = loadStore();
  return Object.values(store.subscribers).map((s) => ({
    email: s.email,
    name: s.name,
    phone: s.phone,
  }));
}

export function getDailyDigestStatus() {
  const store = loadStore();
  const ist = getIstDateParts();
  return {
    ...store.dailyDigest,
    currentIstDate: ist.dateKey,
    currentIstTime: `${String(ist.hour).padStart(2, '0')}:${String(ist.minute).padStart(2, '0')} IST`,
    morningSentToday: store.dailyDigest.lastSentKeys.includes(`${ist.dateKey}_morning`),
    eveningSentToday: store.dailyDigest.lastSentKeys.includes(`${ist.dateKey}_evening`),
    subscriberCount: Object.keys(store.subscribers).length,
  };
}

export function updateDailyDigestConfig(patch: Partial<{
  enabled: boolean;
  morningHourIst: number;
  eveningHourIst: number;
  actionLabel: string;
  customMorningSubject: string;
  customMorningMessage: string;
  customEveningSubject: string;
  customEveningMessage: string;
}>) {
  const store = loadStore();
  const cfg = store.dailyDigest;
  if (typeof patch.enabled === 'boolean') cfg.enabled = patch.enabled;
  if (typeof patch.morningHourIst === 'number' && patch.morningHourIst >= 0 && patch.morningHourIst <= 23) {
    cfg.morningHourIst = Math.floor(patch.morningHourIst);
  }
  if (typeof patch.eveningHourIst === 'number' && patch.eveningHourIst >= 0 && patch.eveningHourIst <= 23) {
    cfg.eveningHourIst = Math.floor(patch.eveningHourIst);
  }
  if (typeof patch.actionLabel === 'string') {
    cfg.actionLabel = patch.actionLabel.trim().slice(0, 80) || 'Open Stay Nest Kolkata';
  }
  if (typeof patch.customMorningSubject === 'string') {
    cfg.customMorningSubject = patch.customMorningSubject.trim().slice(0, 180) || undefined;
  }
  if (typeof patch.customMorningMessage === 'string') {
    cfg.customMorningMessage = patch.customMorningMessage.trim().slice(0, 2000) || undefined;
  }
  if (typeof patch.customEveningSubject === 'string') {
    cfg.customEveningSubject = patch.customEveningSubject.trim().slice(0, 180) || undefined;
  }
  if (typeof patch.customEveningMessage === 'string') {
    cfg.customEveningMessage = patch.customEveningMessage.trim().slice(0, 2000) || undefined;
  }
  saveStore(store);
  return getDailyDigestStatus();
}

export async function dispatchDailyDigestSlot(
  slot: 'morning' | 'evening',
  options?: { originOverride?: string; forceSend?: boolean; explicitRecipients?: Array<{ email: string; name?: string }> }
): Promise<{ ok: boolean; slot: 'morning' | 'evening'; delivered: number; failed: number; skippedReason?: string }> {
  if (!isSmtpConfigured()) {
    return { ok: false, slot, delivered: 0, failed: 0, skippedReason: 'SMTP not configured' };
  }

  const store = loadStore();
  const ist = getIstDateParts();
  const slotKey = `${ist.dateKey}_${slot}`;

  if (!options?.forceSend && store.dailyDigest.lastSentKeys.includes(slotKey)) {
    return { ok: true, slot, delivered: 0, failed: 0, skippedReason: 'Already sent today' };
  }

  const recipients =
    options?.explicitRecipients && options.explicitRecipients.length > 0
      ? options.explicitRecipients
      : Object.values(store.subscribers).map((s) => ({ email: s.email, name: s.name }));

  if (recipients.length === 0) {
    return { ok: false, slot, delivered: 0, failed: 0, skippedReason: 'No subscribers registered yet' };
  }

  const origin = options?.originOverride || store.lastOrigin || 'https://staynestkolkata.app';
  const defaultCampaign =
    slot === 'morning'
      ? MORNING_ROTATING_CAMPAIGNS[ist.dayOfWeek % MORNING_ROTATING_CAMPAIGNS.length]
      : EVENING_ROTATING_CAMPAIGNS[ist.dayOfWeek % EVENING_ROTATING_CAMPAIGNS.length];

  const subject =
    slot === 'morning'
      ? store.dailyDigest.customMorningSubject || defaultCampaign.subject
      : store.dailyDigest.customEveningSubject || defaultCampaign.subject;

  const message =
    slot === 'morning'
      ? store.dailyDigest.customMorningMessage || defaultCampaign.message
      : store.dailyDigest.customEveningMessage || defaultCampaign.message;

  const res = await dispatchViaSmtp(
    {
      type: 'daily_digest',
      digestSlot: slot,
      recipients,
      subject,
      message,
      categoryLabel: slot === 'morning' ? 'Daily Morning Highlight' : 'Daily Evening Highlight',
      actionUrl: defaultCampaign.actionUrl,
      actionLabel: store.dailyDigest.actionLabel || 'Open Stay Nest Kolkata',
    },
    origin
  );

  if (res.ok && res.delivered > 0) {
    if (!store.dailyDigest.lastSentKeys.includes(slotKey)) {
      store.dailyDigest.lastSentKeys = [...store.dailyDigest.lastSentKeys.slice(-19), slotKey];
    }
    if (slot === 'morning') {
      store.dailyDigest.lastMorningSentAt = Date.now();
    } else {
      store.dailyDigest.lastEveningSentAt = Date.now();
    }
    store.dailyDigest.totalDailyEmailsSent += res.delivered;
    saveStore(store);
  }

  return { ok: res.ok, slot, delivered: res.delivered, failed: res.failed };
}

export async function runDailyEngagementDigests(originOverride?: string): Promise<{
  checked: boolean;
  delivered: number;
}> {
  if (dailyDigestRunning || !isSmtpConfigured()) {
    return { checked: false, delivered: 0 };
  }
  dailyDigestRunning = true;
  try {
    const store = loadStore();
    if (!store.dailyDigest.enabled) {
      return { checked: true, delivered: 0 };
    }

    const ist = getIstDateParts();
    let totalDelivered = 0;

    // Morning slot fires once on or after morningHourIst (and before eveningHourIst)
    const morningKey = `${ist.dateKey}_morning`;
    if (
      ist.hour >= store.dailyDigest.morningHourIst &&
      ist.hour < store.dailyDigest.eveningHourIst &&
      !store.dailyDigest.lastSentKeys.includes(morningKey)
    ) {
      const mRes = await dispatchDailyDigestSlot('morning', { originOverride });
      totalDelivered += mRes.delivered;
    }

    // Evening slot fires once on or after eveningHourIst (until 23:59 IST)
    const eveningKey = `${ist.dateKey}_evening`;
    if (
      ist.hour >= store.dailyDigest.eveningHourIst &&
      !store.dailyDigest.lastSentKeys.includes(eveningKey)
    ) {
      const eRes = await dispatchDailyDigestSlot('evening', { originOverride });
      totalDelivered += eRes.delivered;
    }

    return { checked: true, delivered: totalDelivered };
  } catch (err) {
    console.warn('Daily engagement digest sweep skipped:', err);
    return { checked: false, delivered: 0 };
  } finally {
    dailyDigestRunning = false;
  }
}

export async function runAutomaticSubscriptionSweep(originOverride?: string): Promise<{
  checked: number;
  delivered: number;
}> {
  if (autoCheckRunning || !isSmtpConfigured()) {
    return { checked: 0, delivered: 0 };
  }
  autoCheckRunning = true;
  try {
    const store = loadStore();
    const origin = originOverride || store.lastOrigin || 'https://staynestkolkata.app';
    const now = Date.now();
    const todayKey = new Date().toISOString().slice(0, 10);
    let checked = 0;
    let delivered = 0;
    let mutated = false;

    for (const record of Object.values(store.subscriptions)) {
      checked++;
      const msLeft = record.expiresAtMs - now;
      const daysRemaining = Math.ceil(msLeft / (24 * 60 * 60 * 1000));

      let status: 'subscription_expired' | 'subscription_expiring' | null = null;
      if (msLeft <= 0) {
        status = 'subscription_expired';
      } else if (daysRemaining <= 3) {
        status = 'subscription_expiring';
      }

      if (!status) continue;

      const dedupKey = `${status}_${todayKey}`;
      if (record.lastNotifiedKey === dedupKey) continue;

      const result = await dispatchViaSmtp(
        {
          type: status,
          recipients: [{ email: record.email, name: record.name }],
          planName: record.planName,
          daysRemaining: Math.max(0, daysRemaining),
          actionUrl: '/pricing',
        },
        origin
      );

      if (result.ok && result.delivered > 0) {
        record.lastNotifiedKey = dedupKey;
        delivered += result.delivered;
        mutated = true;
      }
    }

    if (mutated) {
      saveStore(store);
    }

    return { checked, delivered };
  } catch (err) {
    console.warn('Automatic subscription sweep skipped:', err);
    return { checked: 0, delivered: 0 };
  } finally {
    autoCheckRunning = false;
  }
}

export function ensureBackgroundScheduler() {
  if (schedulerStarted) return;
  schedulerStarted = true;
  const runAll = () => {
    void runAutomaticSubscriptionSweep();
    void runDailyEngagementDigests();
  };
  // Check 15 seconds after boot and every 5 minutes thereafter
  const bootTimer = setTimeout(runAll, 15_000);
  if (typeof bootTimer.unref === 'function') {
    bootTimer.unref();
  }
  const interval = setInterval(runAll, 5 * 60 * 1000);
  if (typeof interval.unref === 'function') {
    interval.unref();
  }
}
