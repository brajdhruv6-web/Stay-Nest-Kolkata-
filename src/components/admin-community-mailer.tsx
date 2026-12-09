'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { differenceInCalendarDays, formatDistanceToNow } from 'date-fns';
import {
  AlertTriangle,
  BellRing,
  CalendarClock,
  CheckCircle2,
  Clock,
  Loader2,
  Mail,
  MessageSquare,
  Save,
  Search,
  Send,
  ShieldCheck,
  Smartphone,
  Sun,
  Moon,
  Trash2,
  UserCheck,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { useAuth, useFirestore, useUser } from '@/firebase';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { ConnectGmailButton } from '@/components/connect-gmail-button';
import {
  attachGmailAuthCleanup,
  clearGmailAccessToken,
  connectGmailWithPermission,
  getGmailAccessToken,
  getGmailSession,
  subscribeGmailSession,
} from '@/lib/gmail-auth';
import {
  callAutoDispatch,
  EmailRecipient,
  sendRealEmailNotifications,
} from '@/lib/email-notifications';
import { sendRealSmsNotifications, SmsRecipientInput } from '@/lib/sms-notifications';
import { validateStrictPhone } from '@/lib/strict-validation';

interface CommunityMemberDoc {
  id: string;
  name: string;
  email: string;
  phoneNumber?: string;
  subscribed?: boolean;
  createdAt?: any;
}

interface RegisteredUserDoc {
  id: string;
  name?: string;
  email?: string;
  phoneNumber?: string;
  role?: string;
  subscriptionPlan?: string;
  subscriptionExpires?: any;
}

interface QueuedEmailDoc {
  id: string;
  type: 'community_welcome' | 'new_listing' | 'subscription_expiring' | 'subscription_expired';
  subject: string;
  message: string;
  status: string;
  targetEmail?: string;
  targetName?: string;
  propertyId?: string;
  actionUrl?: string;
  createdAt?: any;
}

interface SmsLogDoc {
  id: string;
  message: string;
  recipientCount: number;
  delivered: number;
  failed: number;
  provider: string;
  createdAt?: any;
}

interface SelectableRecipient {
  email: string;
  name: string;
  phone?: string;
  source: 'Community' | 'Registered' | 'Both';
}

interface SelectableSmsRecipient {
  phone: string;
  displayPhone: string;
  name: string;
  email?: string;
  source: 'Community' | 'Registered' | 'Both';
}

interface DailyDigestState {
  enabled: boolean;
  morningHourIst: number;
  eveningHourIst: number;
  actionLabel: string;
  customMorningSubject?: string;
  customMorningMessage?: string;
  customEveningSubject?: string;
  customEveningMessage?: string;
  currentIstDate?: string;
  currentIstTime?: string;
  morningSentToday?: boolean;
  eveningSentToday?: boolean;
  totalDailyEmailsSent?: number;
  subscriberCount?: number;
}

type ActivePanelTab = 'email' | 'sms' | 'daily';
type RecipientMode = 'everyone' | 'community' | 'selected';
type SmsRecipientMode = 'everyone' | 'selected' | 'direct';

type ConfirmAction =
  | {
      kind: 'broadcast';
      recipientCount: number;
      sampleEmails: string[];
      subject: string;
      buttonText: string;
    }
  | {
      kind: 'dispatch_queue';
      queueCount: number;
      communityCount: number;
    }
  | {
      kind: 'subscription_scan';
      expiringCount: number;
      expiredCount: number;
      targets: Array<{
        uid: string;
        email: string;
        name?: string;
        planName: string;
        status: 'expiring' | 'expired';
        daysRemaining: number;
      }>;
    }
  | {
      kind: 'sms_broadcast';
      recipientCount: number;
      samplePhones: string[];
      messagePreview: string;
    }
  | {
      kind: 'daily_digest_now';
      slot: 'morning' | 'evening';
      recipientCount: number;
    };

function toDateSafe(ts: any): Date | null {
  if (!ts) return null;
  if (typeof ts?.toDate === 'function') return ts.toDate();
  if (typeof ts?.seconds === 'number') return new Date(ts.seconds * 1000);
  return null;
}

function formatHourIst(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:00 ${suffix} IST`;
}

export function AdminCommunityMailer() {
  const firestore = useFirestore();
  const auth = useAuth();
  const { user } = useUser();
  const { toast } = useToast();

  const [activeTab, setActiveTab] = useState<ActivePanelTab>('email');

  // Server automation & optional personal Gmail OAuth state
  const [gmailEmail, setGmailEmail] = useState<string | null>(null);
  const [hasGmailToken, setHasGmailToken] = useState(false);
  const [smtpConfigured, setSmtpConfigured] = useState(false);
  const [smtpVerified, setSmtpVerified] = useState(false);
  const [smtpError, setSmtpError] = useState<string | null>(null);
  const [smtpSenderDisplay, setSmtpSenderDisplay] = useState<string | null>(null);
  const [defaultSmtpSender, setDefaultSmtpSender] = useState<string | null>(null);
  const [savedSenderEmail, setSavedSenderEmail] = useState<string | null>(null);
  const [senderEmailInput, setSenderEmailInput] = useState('');
  const [senderNameInput, setSenderNameInput] = useState('Stay Nest Kolkata');
  const [savingSenderEmail, setSavingSenderEmail] = useState(false);
  const [showPersonalOAuthOption, setShowPersonalOAuthOption] = useState(false);
  const [connectingGmail, setConnectingGmail] = useState(false);

  // SMS Gateway state
  const [smsConfigured, setSmsConfigured] = useState(false);
  const [smsProviderLabel, setSmsProviderLabel] = useState('Not Configured');

  // Firestore collections
  const [members, setMembers] = useState<CommunityMemberDoc[]>([]);
  const [registeredUsers, setRegisteredUsers] = useState<RegisteredUserDoc[]>([]);
  const [queuedItems, setQueuedItems] = useState<QueuedEmailDoc[]>([]);
  const [smsLogs, setSmsLogs] = useState<SmsLogDoc[]>([]);

  // Email Composer state
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [categoryLabel, setCategoryLabel] = useState('App Update');
  const [actionUrl, setActionUrl] = useState('/');
  const [actionLabel, setActionLabel] = useState('Open Stay Nest Kolkata');
  const [recipientMode, setRecipientMode] = useState<RecipientMode>('everyone');
  const [selectedEmails, setSelectedEmails] = useState<string[]>([]);
  const [recipientSearch, setRecipientSearch] = useState('');
  const [alsoPostInApp, setAlsoPostInApp] = useState(true);

  // SMS Composer state
  const [smsMode, setSmsMode] = useState<SmsRecipientMode>('everyone');
  const [smsSelectedPhones, setSmsSelectedPhones] = useState<string[]>([]);
  const [smsSearch, setSmsSearch] = useState('');
  const [directPhoneInput, setDirectPhoneInput] = useState('');
  const [smsMessage, setSmsMessage] = useState('');

  // Daily 2x Automated Emails state
  const [dailyDigest, setDailyDigest] = useState<DailyDigestState>({
    enabled: true,
    morningHourIst: 9,
    eveningHourIst: 18,
    actionLabel: 'Open Stay Nest Kolkata',
  });
  const [savingDailyConfig, setSavingDailyConfig] = useState(false);

  // Shared dispatch & confirmation modal state
  const [sending, setSending] = useState(false);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);

  // Auto-pilot state
  const [autoRunningQueue, setAutoRunningQueue] = useState(false);
  const [autoRunningExpiry, setAutoRunningExpiry] = useState(false);
  const [autoDispatchedCount, setAutoDispatchedCount] = useState(0);
  const queueBusyRef = useRef(false);
  const expiryBusyRef = useRef(false);
  const lastSubscriberSyncRef = useRef('');

  // Load server SMTP, SMS, and Daily 2x Digest status once on mount
  useEffect(() => {
    attachGmailAuthCleanup(auth);
    const syncState = () => {
      const token = getGmailAccessToken();
      const session = getGmailSession();
      setHasGmailToken(Boolean(token));
      setGmailEmail(token ? session.email : null);
    };
    syncState();
    const unsub = subscribeGmailSession(syncState);

    fetch('/api/notifications/send-email', { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => {
        if (typeof data?.smtpConfigured === 'boolean') {
          setSmtpConfigured(data.smtpConfigured);
        }
        if (typeof data?.smtpVerified === 'boolean') {
          setSmtpVerified(data.smtpVerified);
        }
        if (typeof data?.smtpError === 'string' && data.smtpError) {
          setSmtpError(data.smtpError);
          setShowPersonalOAuthOption(true);
        } else {
          setSmtpError(null);
        }
        if (typeof data?.smtpSenderDisplay === 'string') {
          setSmtpSenderDisplay(data.smtpSenderDisplay);
        }
        if (typeof data?.defaultSmtpSender === 'string') {
          setDefaultSmtpSender(data.defaultSmtpSender);
        }
        if (typeof data?.customSenderEmail === 'string' && data.customSenderEmail.trim()) {
          setSavedSenderEmail(data.customSenderEmail.trim());
          setSenderEmailInput((prev) => prev || data.customSenderEmail.trim());
        }
        if (typeof data?.customSenderName === 'string' && data.customSenderName.trim()) {
          setSenderNameInput(data.customSenderName.trim());
        }
        if (typeof data?.smsConfigured === 'boolean') {
          setSmsConfigured(data.smsConfigured);
        }
        if (typeof data?.smsProviderLabel === 'string') {
          setSmsProviderLabel(data.smsProviderLabel);
        }
        if (data?.dailyDigest) {
          setDailyDigest((prev) => ({ ...prev, ...data.dailyDigest }));
        }
      })
      .catch((err) => {
        console.error('Failed to check notification engine status:', err);
      });

    return () => unsub();
  }, [auth]);

  // Real-time Firestore listeners
  useEffect(() => {
    if (!firestore) return;
    const q = query(
      collection(firestore, 'community_members'),
      orderBy('createdAt', 'desc'),
      limit(250)
    );
    return onSnapshot(
      q,
      (snap) => {
        setMembers(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<CommunityMemberDoc, 'id'>),
          }))
        );
      },
      (err) => console.error('Failed to load community members:', err)
    );
  }, [firestore]);

  useEffect(() => {
    if (!firestore) return;
    const q = query(collection(firestore, 'users'), limit(350));
    return onSnapshot(
      q,
      (snap) => {
        setRegisteredUsers(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<RegisteredUserDoc, 'id'>),
          }))
        );
      },
      (err) => console.error('Failed to load registered users:', err)
    );
  }, [firestore]);

  useEffect(() => {
    if (!firestore) return;
    const q = query(
      collection(firestore, 'email_notification_queue'),
      where('status', '==', 'pending'),
      limit(50)
    );
    return onSnapshot(
      q,
      (snap) => {
        setQueuedItems(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<QueuedEmailDoc, 'id'>),
          }))
        );
      },
      (err) => console.error('Failed to load email queue:', err)
    );
  }, [firestore]);

  useEffect(() => {
    if (!firestore) return;
    const q = query(
      collection(firestore, 'sms_notification_logs'),
      orderBy('createdAt', 'desc'),
      limit(15)
    );
    return onSnapshot(
      q,
      (snap) => {
        setSmsLogs(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<SmsLogDoc, 'id'>),
          }))
        );
      },
      () => {
        // Collection may not have documents yet
      }
    );
  }, [firestore]);

  useEffect(() => {
    if (!firestore) return;
    return onSnapshot(
      doc(firestore, 'app_settings', 'email_config'),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as { senderEmail?: string; senderName?: string };
        const cleanEmail =
          typeof data?.senderEmail === 'string' && data.senderEmail.trim()
            ? data.senderEmail.trim().toLowerCase()
            : null;
        const cleanName =
          typeof data?.senderName === 'string' && data.senderName.trim()
            ? data.senderName.trim()
            : 'Stay Nest Kolkata';
        setSavedSenderEmail(cleanEmail);
        if (cleanEmail) {
          setSenderEmailInput(cleanEmail);
          setSmtpSenderDisplay(cleanEmail);
        }
        setSenderNameInput(cleanName);
      },
      () => {
        // Ignore if email_config doc has not been created yet
      }
    );
  }, [firestore]);

  // Unique community members by email
  const uniqueCommunityMembers = useMemo(() => {
    const map = new Map<string, CommunityMemberDoc>();
    for (const m of members) {
      if (m.subscribed === false || !m.email) continue;
      const key = m.email.trim().toLowerCase();
      if (!map.has(key)) map.set(key, m);
    }
    return Array.from(map.values());
  }, [members]);

  // Unified selectable email recipients
  const allSelectableRecipients = useMemo(() => {
    const map = new Map<string, SelectableRecipient>();
    for (const m of uniqueCommunityMembers) {
      const email = m.email.trim().toLowerCase();
      map.set(email, {
        email,
        name: m.name?.trim() || email.split('@')[0],
        phone: m.phoneNumber,
        source: 'Community',
      });
    }
    for (const u of registeredUsers) {
      if (!u.email || !u.email.includes('@')) continue;
      const email = u.email.trim().toLowerCase();
      if (email === 'developer@staynestkolkata.app') continue;
      const existing = map.get(email);
      if (existing) {
        map.set(email, {
          ...existing,
          name: existing.name || u.name?.trim() || email.split('@')[0],
          phone: existing.phone || u.phoneNumber,
          source: 'Both',
        });
      } else {
        map.set(email, {
          email,
          name: u.name?.trim() || email.split('@')[0],
          phone: u.phoneNumber,
          source: 'Registered',
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [uniqueCommunityMembers, registeredUsers]);

  // Unified selectable mobile SMS recipients (strictly valid real phone numbers only)
  const allSmsRecipients = useMemo(() => {
    const map = new Map<string, SelectableSmsRecipient>();
    for (const m of uniqueCommunityMembers) {
      if (!m.phoneNumber) continue;
      const check = validateStrictPhone(m.phoneNumber);
      if (!check.valid) continue;
      map.set(check.e164, {
        phone: check.e164,
        displayPhone: check.e164,
        name: m.name?.trim() || 'Community Member',
        email: m.email,
        source: 'Community',
      });
    }
    for (const u of registeredUsers) {
      if (!u.phoneNumber) continue;
      const check = validateStrictPhone(u.phoneNumber);
      if (!check.valid) continue;
      const existing = map.get(check.e164);
      if (existing) {
        map.set(check.e164, {
          ...existing,
          name: u.name?.trim() || existing.name,
          email: u.email || existing.email,
          source: 'Both',
        });
      } else {
        map.set(check.e164, {
          phone: check.e164,
          displayPhone: check.e164,
          name: u.name?.trim() || 'Registered User',
          email: u.email,
          source: 'Registered',
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [uniqueCommunityMembers, registeredUsers]);

  const filteredSelectableRecipients = useMemo(() => {
    const q = recipientSearch.trim().toLowerCase();
    if (!q) return allSelectableRecipients;
    return allSelectableRecipients.filter(
      (r) => r.name.toLowerCase().includes(q) || r.email.toLowerCase().includes(q)
    );
  }, [allSelectableRecipients, recipientSearch]);

  const filteredSmsRecipients = useMemo(() => {
    const q = smsSearch.trim().toLowerCase();
    if (!q) return allSmsRecipients;
    return allSmsRecipients.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.phone.toLowerCase().includes(q) ||
        (r.email || '').toLowerCase().includes(q)
    );
  }, [allSmsRecipients, smsSearch]);

  const broadcastRecipients: EmailRecipient[] = useMemo(() => {
    if (recipientMode === 'community') {
      return uniqueCommunityMembers.map((m) => ({
        email: m.email.trim().toLowerCase(),
        name: m.name,
      }));
    }
    if (recipientMode === 'selected') {
      const selectedSet = new Set(selectedEmails);
      return allSelectableRecipients
        .filter((r) => selectedSet.has(r.email))
        .map((r) => ({ email: r.email, name: r.name }));
    }
    return allSelectableRecipients.map((r) => ({ email: r.email, name: r.name }));
  }, [recipientMode, uniqueCommunityMembers, allSelectableRecipients, selectedEmails]);

  const smsBroadcastTargets: SmsRecipientInput[] = useMemo(() => {
    if (smsMode === 'direct') {
      const check = validateStrictPhone(directPhoneInput);
      return check.valid ? [{ phone: check.e164, name: 'Recipient' }] : [];
    }
    if (smsMode === 'selected') {
      const set = new Set(smsSelectedPhones);
      return allSmsRecipients
        .filter((r) => set.has(r.phone))
        .map((r) => ({ phone: r.phone, name: r.name }));
    }
    return allSmsRecipients.map((r) => ({ phone: r.phone, name: r.name }));
  }, [smsMode, directPhoneInput, smsSelectedPhones, allSmsRecipients]);

  // Expiring (<= 3 days) or expired subscriptions
  const subscriptionAlertTargets = useMemo(() => {
    const now = new Date();
    const targets: Array<{
      uid: string;
      email: string;
      name?: string;
      planName: string;
      status: 'expiring' | 'expired';
      daysRemaining: number;
    }> = [];

    for (const u of registeredUsers) {
      const cleanEmail = (u.email || '').trim().toLowerCase();
      if (
        !cleanEmail ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) ||
        cleanEmail.endsWith('@staynestkolkata.app') ||
        !u.subscriptionPlan ||
        !u.subscriptionExpires
      ) {
        continue;
      }
      const expDate = toDateSafe(u.subscriptionExpires);
      if (!expDate) continue;
      const daysLeft = differenceInCalendarDays(expDate, now);
      if (expDate.getTime() <= now.getTime()) {
        targets.push({
          uid: u.id,
          email: cleanEmail,
          name: u.name,
          planName: u.subscriptionPlan,
          status: 'expired',
          daysRemaining: Math.max(-36500, Math.min(0, daysLeft)),
        });
      } else if (daysLeft <= 3) {
        targets.push({
          uid: u.id,
          email: cleanEmail,
          name: u.name,
          planName: u.subscriptionPlan,
          status: 'expiring',
          daysRemaining: Math.max(0, Math.min(365, daysLeft)),
        });
      }
    }
    return targets;
  }, [registeredUsers]);

  // Sync all Firestore emails + mobile numbers to the 24/7 server auto-dispatch registry (no Google OAuth login needed!)
  useEffect(() => {
    if (!user || allSelectableRecipients.length === 0) return;
    const signature = allSelectableRecipients
      .map((r) => `${r.email}:${r.phone || ''}`)
      .join('|');
    if (signature === lastSubscriberSyncRef.current) return;
    lastSubscriberSyncRef.current = signature;

    void callAutoDispatch(
      {
        action: 'sync_subscribers',
        subscribers: allSelectableRecipients.map((r) => ({
          email: r.email,
          name: r.name,
          ...(r.phone ? { phone: r.phone } : {}),
        })),
      },
      user
    ).then((res) => {
      if (res?.dailyDigest) {
        setDailyDigest((prev) => ({ ...prev, ...res.dailyDigest }));
      }
    });
  }, [user, allSelectableRecipients]);

  // AUTO-PILOT 1: Automatically flush pending email_notification_queue when Server SMTP is verified or Gmail is connected
  useEffect(() => {
    if ((!smtpVerified && !hasGmailToken) || !firestore || !user || queuedItems.length === 0) return;
    if (queueBusyRef.current) return;

    queueBusyRef.current = true;
    setAutoRunningQueue(true);

    const runAutoQueue = async () => {
      let deliveredNow = 0;
      try {
        const communityRecipients: EmailRecipient[] = uniqueCommunityMembers.map((m) => ({
          email: m.email.trim().toLowerCase(),
          name: m.name,
        }));

        for (const item of queuedItems) {
          const recipients: EmailRecipient[] = item.targetEmail
            ? [{ email: item.targetEmail, name: item.targetName }]
            : communityRecipients;

          if (recipients.length === 0) {
            await updateDoc(doc(firestore, 'email_notification_queue', item.id), {
              status: 'skipped_no_recipients',
              sentAt: serverTimestamp(),
            });
            continue;
          }

          const res = await sendRealEmailNotifications(
            {
              type: item.type,
              recipients,
              subject: item.subject,
              message: item.message,
              actionUrl: item.actionUrl || '/',
            },
            user
          );

          if (res.ok && res.delivered > 0) {
            deliveredNow += res.delivered;
            await updateDoc(doc(firestore, 'email_notification_queue', item.id), {
              status: 'sent',
              deliveredCount: res.delivered,
              sentAt: serverTimestamp(),
            });
          }
        }

        if (deliveredNow > 0) {
          setAutoDispatchedCount((prev) => prev + deliveredNow);
          toast({
            title: 'Auto-Queue Dispatched Automatically',
            description: `Sent ${deliveredNow} queued 24K Gold Gmail notification(s) via server automation.`,
          });
        }
      } catch (err) {
        console.error('Auto-queue dispatch failed:', err);
      } finally {
        queueBusyRef.current = false;
        setAutoRunningQueue(false);
      }
    };

    void runAutoQueue();
  }, [smtpVerified, hasGmailToken, firestore, user, queuedItems, uniqueCommunityMembers, toast]);

  // AUTO-PILOT 2: Automatically notify expiring / expired subscriptions once per day when SMTP is verified or Gmail is connected
  useEffect(() => {
    if ((!smtpVerified && !hasGmailToken) || !firestore || !user || subscriptionAlertTargets.length === 0) return;
    if (expiryBusyRef.current) return;

    const todayKey = new Date().toISOString().slice(0, 10);
    const unsentTargets = subscriptionAlertTargets.filter((t) => {
      try {
        return localStorage.getItem(`auto_sub_notified_${t.uid}_${t.status}_${todayKey}`) !== 'true';
      } catch {
        return true;
      }
    });
    if (unsentTargets.length === 0) return;

    expiryBusyRef.current = true;
    setAutoRunningExpiry(true);

    const runAutoExpiry = async () => {
      let deliveredNow = 0;
      try {
        for (const target of unsentTargets) {
          try {
            await setDoc(
              doc(
                firestore,
                'users',
                target.uid,
                'notifications',
                `sub_${target.status}_${todayKey}`
              ),
              {
                title:
                  target.status === 'expired'
                    ? `Your ${target.planName} Subscription Expired`
                    : `Your ${target.planName} Expires Soon`,
                message:
                  target.status === 'expired'
                    ? `Your ${target.planName} plan has ended. Renew anytime to keep Book Now and landlord contact access.`
                    : `Your ${target.planName} plan expires in ${Math.max(0, target.daysRemaining)} day(s). Renew early to keep your benefits.`,
                type:
                  target.status === 'expired'
                    ? 'subscription_expired'
                    : 'subscription_expiring',
                actionUrl: '/pricing',
                read: false,
                createdAt: serverTimestamp(),
              },
              { merge: true }
            );
          } catch {
            // non-fatal
          }

          const res = await sendRealEmailNotifications(
            {
              type:
                target.status === 'expired'
                  ? 'subscription_expired'
                  : 'subscription_expiring',
              recipients: [{ email: target.email, name: target.name }],
              planName: target.planName,
              daysRemaining: target.daysRemaining,
              actionUrl: '/pricing',
            },
            user
          );

          if (res.ok && res.delivered > 0) {
            deliveredNow += res.delivered;
            try {
              localStorage.setItem(
                `auto_sub_notified_${target.uid}_${target.status}_${todayKey}`,
                'true'
              );
            } catch {
              // ignore
            }
          }
        }

        if (deliveredNow > 0) {
          toast({
            title: 'Subscription Alerts Auto-Sent',
            description: `Automatically notified ${deliveredNow} user(s) with expiring/expired plans.`,
          });
        }
      } catch (err) {
        console.error('Auto-subscription notify error:', err);
      } finally {
        expiryBusyRef.current = false;
        setAutoRunningExpiry(false);
      }
    };

    void runAutoExpiry();
  }, [smtpVerified, hasGmailToken, firestore, user, subscriptionAlertTargets, toast]);

  const canSendRealEmails = smtpVerified || hasGmailToken;

  const handleConnectGmail = async () => {
    setConnectingGmail(true);
    try {
      const session = await connectGmailWithPermission(auth, firestore);
      toast({
        title: 'Gmail Connected!',
        description: `Authorized ${session.email || 'your Google account'} for sending real-time notifications.`,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Gmail Authorization Failed',
        description: err?.message || 'Could not authorize Gmail sending.',
      });
    } finally {
      setConnectingGmail(false);
    }
  };

  const handleDisconnectGmail = () => {
    clearGmailAccessToken();
    toast({ title: 'Personal Gmail Disconnected' });
  };

  const handleSaveSenderEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firestore || !user) return;

    const cleanEmail = senderEmailInput.trim().toLowerCase();
    const cleanName = senderNameInput.trim().slice(0, 100) || 'Stay Nest Kolkata';

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 160) {
      toast({
        variant: 'destructive',
        title: 'Invalid Sending Email',
        description: 'Enter a valid email address (for example: staynestkolkata@gmail.com).',
      });
      return;
    }

    setSavingSenderEmail(true);
    try {
      await setDoc(
        doc(firestore, 'app_settings', 'email_config'),
        {
          senderEmail: cleanEmail,
          senderName: cleanName,
          updatedAt: serverTimestamp(),
          updatedBy: user.email || user.uid,
        },
        { merge: true }
      );

      await callAutoDispatch(
        {
          action: 'update_sender_email',
          senderEmail: cleanEmail,
          senderName: cleanName,
        },
        user
      );

      setSavedSenderEmail(cleanEmail);
      setSmtpSenderDisplay(cleanEmail);
      toast({
        title: 'Sending Email Updated',
        description: `Outgoing notifications will now use "${cleanName}" <${cleanEmail}>.`,
      });
    } catch (err: any) {
      console.error('Failed to save sending email:', err);
      toast({
        variant: 'destructive',
        title: 'Could Not Save Sending Email',
        description: err?.message || 'Make sure you are signed in as Developer and try again.',
      });
    } finally {
      setSavingSenderEmail(false);
    }
  };

  const handleResetSenderEmail = async () => {
    if (!firestore || !user) return;
    setSavingSenderEmail(true);
    try {
      await setDoc(
        doc(firestore, 'app_settings', 'email_config'),
        {
          senderEmail: '',
          senderName: 'Stay Nest Kolkata',
          updatedAt: serverTimestamp(),
          updatedBy: user.email || user.uid,
        },
        { merge: true }
      );

      await callAutoDispatch(
        {
          action: 'update_sender_email',
          senderEmail: null,
          senderName: 'Stay Nest Kolkata',
        },
        user
      );

      setSavedSenderEmail(null);
      setSenderEmailInput('');
      setSenderNameInput('Stay Nest Kolkata');
      setSmtpSenderDisplay(defaultSmtpSender);
      toast({
        title: 'Sending Email Reset',
        description: 'Reverted to the default server/Gmail sender account.',
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Reset Failed',
        description: err?.message || 'Could not reset sending email.',
      });
    } finally {
      setSavingSenderEmail(false);
    }
  };

  const toggleSelectEmail = (email: string) => {
    setSelectedEmails((prev) =>
      prev.includes(email) ? prev.filter((e) => e !== email) : [...prev, email]
    );
  };

  const toggleSelectSmsPhone = (phone: string) => {
    setSmsSelectedPhones((prev) =>
      prev.includes(phone) ? prev.filter((p) => p !== phone) : [...prev, phone]
    );
  };

  const handleRemoveMember = async (member: CommunityMemberDoc) => {
    if (!firestore) return;
    try {
      await deleteDoc(doc(firestore, 'community_members', member.id));
      toast({
        title: 'Subscriber Removed',
        description: `${member.email} has been removed from community alerts.`,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Remove Failed',
        description: err?.message || 'Could not remove subscriber.',
      });
    }
  };

  const handleRequestBroadcastConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !message.trim()) {
      toast({
        variant: 'destructive',
        title: 'Subject & Message Required',
        description: 'Enter both a subject and message before sending.',
      });
      return;
    }
    if (recipientMode === 'selected' && selectedEmails.length === 0) {
      toast({
        variant: 'destructive',
        title: 'Select at Least One User',
        description: 'Pick one or more users from the list, or switch to Everyone.',
      });
      return;
    }
    if (broadcastRecipients.length === 0 && !alsoPostInApp) {
      toast({
        variant: 'destructive',
        title: 'No Recipients Selected',
        description: 'There are no email recipients to deliver to yet.',
      });
      return;
    }
    if (broadcastRecipients.length > 0 && !canSendRealEmails) {
      toast({
        variant: 'destructive',
        title: 'Email Sender Not Connected',
        description: 'Connect Gmail above or configure server SMTP credentials first.',
      });
      return;
    }
    setConfirmAction({
      kind: 'broadcast',
      recipientCount: broadcastRecipients.length,
      sampleEmails: broadcastRecipients.slice(0, 4).map((r) => r.email),
      subject: subject.trim(),
      buttonText: actionLabel.trim() || 'Open Stay Nest Kolkata',
    });
  };

  const handleRequestSmsConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!smsMessage.trim() || smsMessage.trim().length < 2) {
      toast({
        variant: 'destructive',
        title: 'Enter SMS Message',
        description: 'Write the SMS text you want to send.',
      });
      return;
    }
    if (smsMode === 'direct') {
      const phoneCheck = validateStrictPhone(directPhoneInput);
      if (!phoneCheck.valid) {
        toast({
          variant: 'destructive',
          title: 'Invalid Mobile Number',
          description: phoneCheck.error || 'Enter a valid 10-digit Indian mobile number.',
        });
        return;
      }
    }
    if (smsBroadcastTargets.length === 0) {
      toast({
        variant: 'destructive',
        title: 'No Mobile Recipients',
        description: 'Select at least one mobile number or enter a direct number.',
      });
      return;
    }
    setConfirmAction({
      kind: 'sms_broadcast',
      recipientCount: smsBroadcastTargets.length,
      samplePhones: smsBroadcastTargets.slice(0, 4).map((t) => t.phone),
      messagePreview: smsMessage.trim(),
    });
  };

  const handleRequestQueueConfirm = () => {
    if (queuedItems.length === 0) return;
    if (!canSendRealEmails) {
      toast({
        variant: 'destructive',
        title: 'Email Sender Not Ready',
        description: 'Configure server SMTP or connect Gmail first.',
      });
      return;
    }
    setConfirmAction({
      kind: 'dispatch_queue',
      queueCount: queuedItems.length,
      communityCount: uniqueCommunityMembers.length,
    });
  };

  const handleRequestSubScanConfirm = () => {
    if (subscriptionAlertTargets.length === 0) {
      toast({
        title: 'All Subscriptions Healthy',
        description: 'No users currently have an expiring (<= 3 days) or expired subscription.',
      });
      return;
    }
    if (!canSendRealEmails) {
      toast({
        variant: 'destructive',
        title: 'Email Sender Not Ready',
        description: 'Configure server SMTP or connect Gmail first.',
      });
      return;
    }
    setConfirmAction({
      kind: 'subscription_scan',
      expiringCount: subscriptionAlertTargets.filter((t) => t.status === 'expiring').length,
      expiredCount: subscriptionAlertTargets.filter((t) => t.status === 'expired').length,
      targets: subscriptionAlertTargets,
    });
  };

  const handleSaveDailyDigestConfig = async () => {
    if (!user) return;
    setSavingDailyConfig(true);
    try {
      const res = await callAutoDispatch(
        {
          action: 'update_daily_digest',
          enabled: dailyDigest.enabled,
          morningHourIst: dailyDigest.morningHourIst,
          eveningHourIst: dailyDigest.eveningHourIst,
          actionLabel: dailyDigest.actionLabel,
          customMorningSubject: dailyDigest.customMorningSubject || '',
          customMorningMessage: dailyDigest.customMorningMessage || '',
          customEveningSubject: dailyDigest.customEveningSubject || '',
          customEveningMessage: dailyDigest.customEveningMessage || '',
        },
        user
      );
      if (res?.ok && res?.dailyDigest) {
        setDailyDigest((prev) => ({ ...prev, ...res.dailyDigest }));
        toast({
          title: 'Daily 2× Auto-Email Schedule Saved',
          description: dailyDigest.enabled
            ? `Automated emails will send daily at ${formatHourIst(dailyDigest.morningHourIst)} and ${formatHourIst(dailyDigest.eveningHourIst)} with zero login needed.`
            : 'Daily automated engagement emails are paused.',
        });
      } else {
        toast({
          variant: 'destructive',
          title: 'Could Not Save Schedule',
          description: res?.error || 'Please try again.',
        });
      }
    } finally {
      setSavingDailyConfig(false);
    }
  };

  const handleConfirmExecute = async () => {
    if (!confirmAction || !firestore) return;
    const action = confirmAction;
    setConfirmAction(null);
    setSending(true);

    try {
      if (action.kind === 'broadcast') {
        const cleanSubject = subject.trim();
        const cleanMessage = message.trim();
        const cleanActionUrl = actionUrl.trim() || '/';
        const cleanButtonText = actionLabel.trim() || 'Open Stay Nest Kolkata';

        if (alsoPostInApp && broadcastRecipients.length > 0 && registeredUsers) {
          const targetEmailSet = new Set(
            broadcastRecipients.map((r) => r.email.trim().toLowerCase())
          );
          const matchedUids = registeredUsers
            .filter(
              (u) =>
                u.id &&
                typeof u.email === 'string' &&
                targetEmailSet.has(u.email.trim().toLowerCase())
            )
            .map((u) => u.id);

          await Promise.allSettled(
            matchedUids.map((targetUid) =>
              addDoc(collection(firestore, 'users', targetUid, 'notifications'), {
                userId: targetUid,
                title: cleanSubject.slice(0, 140),
                message: cleanMessage.slice(0, 1500),
                type:
                  categoryLabel === 'New Listing'
                    ? 'new_listing'
                    : categoryLabel === 'Subscription Reminder'
                    ? 'subscription_expiring'
                    : 'account',
                actionUrl: cleanActionUrl.startsWith('/') ? cleanActionUrl : '/',
                read: false,
                createdAt: serverTimestamp(),
              })
            )
          );
        }

        if (broadcastRecipients.length > 0) {
          const res = await sendRealEmailNotifications(
            {
              type: 'broadcast',
              recipients: broadcastRecipients,
              subject: cleanSubject,
              message: cleanMessage,
              categoryLabel,
              actionUrl: cleanActionUrl,
              actionLabel: cleanButtonText,
              ...(savedSenderEmail ? { senderEmail: savedSenderEmail } : {}),
              ...(senderNameInput.trim() ? { senderName: senderNameInput.trim() } : {}),
            },
            user
          );

          if (res.ok) {
            toast({
              title: 'Real-Time 24K Gold Email Sent!',
              description: `Delivered to ${res.delivered} recipient(s)${res.failed ? ` (${res.failed} failed)` : ''}${alsoPostInApp && recipientMode !== 'selected' ? ' + live website alert.' : '.'}`,
            });
            setSubject('');
            setMessage('');
          } else {
            toast({
              variant: 'destructive',
              title: 'Email Delivery Incomplete',
              description: res.error || 'Could not deliver emails. Please check server SMTP status.',
            });
          }
        } else {
          toast({
            title: 'In-App Notification Published',
            description: 'Live announcement is now visible to all visitors.',
          });
          setSubject('');
          setMessage('');
        }
      } else if (action.kind === 'sms_broadcast') {
        const res = await sendRealSmsNotifications(
          smsBroadcastTargets,
          smsMessage.trim(),
          user
        );

        try {
          await addDoc(collection(firestore, 'sms_notification_logs'), {
            message: smsMessage.trim().slice(0, 480),
            recipientCount: smsBroadcastTargets.length,
            delivered: res.delivered,
            failed: res.failed,
            provider: res.provider || 'none',
            createdAt: serverTimestamp(),
          });
        } catch {
          // non-fatal log
        }

        if (res.ok && res.delivered > 0) {
          toast({
            title: 'Real-Time SMS Sent!',
            description: `Delivered SMS to ${res.delivered} mobile number(s) via ${res.provider}${res.failed ? ` (${res.failed} failed)` : ''}.`,
          });
          setSmsMessage('');
          if (smsMode === 'direct') setDirectPhoneInput('');
        } else {
          toast({
            variant: 'destructive',
            title: res.gatewayConfigured ? 'SMS Delivery Failed' : 'SMS Gateway Not Configured Yet',
            description:
              res.error ||
              'Add FAST2SMS_API_KEY or Twilio credentials in Settings → Secrets for live mobile SMS.',
          });
        }
      } else if (action.kind === 'daily_digest_now') {
        const res = await callAutoDispatch(
          {
            action: 'trigger_daily_digest',
            slot: action.slot,
            forceSend: true,
            recipients: allSelectableRecipients.map((r) => ({ email: r.email, name: r.name })),
          },
          user
        );
        if (res?.dailyDigest) {
          setDailyDigest((prev) => ({ ...prev, ...res.dailyDigest }));
        }
        if (res?.ok && res?.delivered > 0) {
          toast({
            title: `${action.slot === 'morning' ? 'Morning' : 'Evening'} Daily Digest Sent!`,
            description: `Delivered 24K Gold engagement email to ${res.delivered} subscriber(s).`,
          });
        } else {
          toast({
            variant: 'destructive',
            title: 'Could Not Send Daily Digest',
            description: res?.skippedReason || res?.error || 'Verify recipients and SMTP setup.',
          });
        }
      } else if (action.kind === 'dispatch_queue') {
        let totalDelivered = 0;
        let totalFailed = 0;
        let lastError = '';
        let needsGmail = false;
        const communityRecipients: EmailRecipient[] = uniqueCommunityMembers.map((m) => ({
          email: m.email.trim().toLowerCase(),
          name: m.name,
        }));

        for (const item of queuedItems) {
          const recipients: EmailRecipient[] = item.targetEmail
            ? [{ email: item.targetEmail.trim().toLowerCase(), name: item.targetName }]
            : communityRecipients;

          if (recipients.length === 0) {
            await updateDoc(doc(firestore, 'email_notification_queue', item.id), {
              status: 'skipped_no_recipients',
              sentAt: serverTimestamp(),
            });
            continue;
          }

          const res = await sendRealEmailNotifications(
            {
              type: item.type,
              recipients,
              subject: item.subject,
              message: item.message,
              actionUrl: item.actionUrl || '/',
            },
            user
          );

          if (res.ok && res.delivered > 0) {
            totalDelivered += res.delivered;
            totalFailed += res.failed;
            await updateDoc(doc(firestore, 'email_notification_queue', item.id), {
              status: 'sent',
              deliveredCount: res.delivered,
              sentAt: serverTimestamp(),
            });
          } else {
            totalFailed += recipients.length;
            if (res.error) lastError = res.error;
            if (res.needsGmailConnection) needsGmail = true;
          }
        }

        if (totalDelivered > 0) {
          toast({
            title: 'Queued Alerts Dispatched',
            description: `Sent ${totalDelivered} real email(s)${totalFailed ? ` (${totalFailed} failed)` : ''}.`,
          });
        } else {
          if (needsGmail) setShowPersonalOAuthOption(true);
          toast({
            variant: 'destructive',
            title: 'Queue Dispatch Failed',
            description:
              lastError ||
              'Could not send queued emails. Check SMTP settings or connect Personal Gmail above.',
          });
        }
      } else if (action.kind === 'subscription_scan') {
        let delivered = 0;
        let failed = 0;
        let inAppSaved = 0;
        let lastError = '';
        let needsGmail = false;
        const todayKey = new Date().toISOString().slice(0, 10);

        // 1. Write personal in-app notifications in parallel
        await Promise.all(
          action.targets.map(async (target) => {
            try {
              await setDoc(
                doc(
                  firestore,
                  'users',
                  target.uid,
                  'notifications',
                  `sub_${target.status}_${todayKey}`
                ),
                {
                  title:
                    target.status === 'expired'
                      ? `Your ${target.planName} Subscription Expired`
                      : `Your ${target.planName} Expires Soon`,
                  message:
                    target.status === 'expired'
                      ? `Your ${target.planName} plan has ended. Renew anytime to keep Book Now and landlord contact access.`
                      : `Your ${target.planName} plan expires in ${Math.max(0, target.daysRemaining)} day(s). Renew early to keep your benefits.`,
                  type:
                    target.status === 'expired'
                      ? 'subscription_expired'
                      : 'subscription_expiring',
                  actionUrl: '/pricing',
                  read: false,
                  createdAt: serverTimestamp(),
                },
                { merge: true }
              );
              inAppSaved++;
            } catch {
              // non-fatal
            }
          })
        );

        // 2. Group email sends by (status, planName, daysRemaining) to stay fast and avoid per-user rate limits
        const grouped = new Map<
          string,
          {
            type: 'subscription_expired' | 'subscription_expiring';
            planName: string;
            daysRemaining: number;
            recipients: EmailRecipient[];
          }
        >();

        for (const target of action.targets) {
          const emailType =
            target.status === 'expired' ? 'subscription_expired' : 'subscription_expiring';
          const safeDays =
            target.status === 'expired' ? 0 : Math.max(0, Math.min(365, Math.round(target.daysRemaining)));
          const key = `${emailType}__${target.planName}__${safeDays}`;
          const bucket = grouped.get(key) || {
            type: emailType,
            planName: target.planName,
            daysRemaining: safeDays,
            recipients: [],
          };
          bucket.recipients.push({ email: target.email, name: target.name });
          grouped.set(key, bucket);
        }

        for (const group of grouped.values()) {
          const res = await sendRealEmailNotifications(
            {
              type: group.type,
              recipients: group.recipients,
              planName: group.planName,
              daysRemaining: group.daysRemaining,
              actionUrl: '/pricing',
            },
            user
          );

          if (res.ok && res.delivered > 0) {
            delivered += res.delivered;
            failed += res.failed;
          } else {
            failed += group.recipients.length;
            if (res.error) lastError = res.error;
            if (res.needsGmailConnection) needsGmail = true;
          }
        }

        if (delivered > 0) {
          toast({
            title: 'Subscription Alerts Sent!',
            description: `Emailed ${delivered} user(s) & updated ${inAppSaved} in-app inbox alert(s)${failed ? ` (${failed} failed)` : ''}.`,
          });
        } else {
          if (needsGmail) setShowPersonalOAuthOption(true);
          toast({
            variant: 'destructive',
            title: 'Email Notification Failed',
            description:
              (lastError ? `${lastError}` : 'Could not deliver subscription emails.') +
              (inAppSaved > 0 ? ` (${inAppSaved} in-app inbox alert(s) were still delivered.)` : ''),
          });
        }
      }
    } catch (err: any) {
      console.error('Notification action failed:', err);
      toast({
        variant: 'destructive',
        title: 'Notification Action Failed',
        description: err?.message || 'Something went wrong while sending notifications.',
      });
    } finally {
      setSending(false);
    }
  };

  const smsCharCount = smsMessage.length;
  const smsSegments = smsCharCount === 0 ? 0 : Math.ceil(smsCharCount / 160);

  return (
    <Card className="mt-8 border-amber-500/35 bg-card shadow-sm">
      <CardHeader className="pb-4 border-b border-border/60">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-500">
              <Mail className="h-5 w-5" />
            </div>
            <div>
              <CardTitle className="font-headline text-xl">
                Real-Time Email, SMS &amp; Daily Automation Center
              </CardTitle>
              <CardDescription>
                24/7 server-side automation delivers 24K Gold Gmail alerts, real-time mobile SMS, and 2× daily engagement digests without needing repeated Google sign-ins.
              </CardDescription>
            </div>
          </div>

          {/* Gmail & Server SMTP Connection Status */}
          <div className="flex flex-wrap items-center gap-2.5">
            {hasGmailToken ? (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs">
                <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                <div className="leading-tight">
                  <p className="font-semibold text-emerald-700 dark:text-emerald-400">
                    Gmail Connected{gmailEmail ? `: ${gmailEmail}` : ''}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Ready to send real-time 24K Gold notifications via Gmail API
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDisconnectGmail}
                  className="ml-1 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                  title="Disconnect Gmail"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : smtpConfigured && smtpVerified ? (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2 text-xs">
                <ShieldCheck className="h-4 w-4 text-emerald-500 shrink-0" />
                <div className="leading-tight">
                  <p className="font-semibold text-emerald-700 dark:text-emerald-400">
                    24/7 Server Gmail Active — No Re-Login Needed
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Sender: {smtpSenderDisplay || 'Server SMTP'} · Auto-Queue, Expiry &amp; 2× Daily running
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPersonalOAuthOption((v) => !v)}
                  className="ml-1 text-[11px] font-medium text-muted-foreground underline hover:text-foreground"
                >
                  {showPersonalOAuthOption ? 'Hide' : 'Personal Gmail?'}
                </button>
              </div>
            ) : smtpConfigured && !smtpVerified ? (
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex items-start gap-2 rounded-lg border border-amber-500/45 bg-amber-500/10 px-3.5 py-2 text-xs max-w-md">
                  <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                  <div className="leading-tight">
                    <p className="font-semibold text-amber-800 dark:text-amber-300">
                      Server SMTP Login Needs App Password
                    </p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      {smtpError || 'Update SMTP_PASS with a 16-char Google App Password, or sign in with Google now to send immediately.'}
                    </p>
                  </div>
                </div>
                <ConnectGmailButton
                  onClick={handleConnectGmail}
                  loading={connectingGmail}
                  label="Sign in with Google"
                />
              </div>
            ) : (
              <ConnectGmailButton
                onClick={handleConnectGmail}
                loading={connectingGmail}
                label="Sign in with Google"
              />
            )}

            {smtpConfigured && smtpVerified && showPersonalOAuthOption && !hasGmailToken && (
              <ConnectGmailButton
                onClick={handleConnectGmail}
                loading={connectingGmail}
                label="Sign in with Google"
              />
            )}
          </div>
        </div>

        {/* Clean Segmented Mode Tabs */}
        <div className="mt-4 flex flex-wrap items-center gap-1.5 rounded-lg bg-muted/60 p-1 w-fit">
          <button
            type="button"
            onClick={() => setActiveTab('email')}
            className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
              activeTab === 'email'
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Mail className="h-3.5 w-3.5 text-amber-500" />
            <span>Email Broadcast &amp; Queue</span>
            <span className="text-[11px] tabular-nums text-muted-foreground">
              ({allSelectableRecipients.length})
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('sms')}
            className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
              activeTab === 'sms'
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Smartphone className="h-3.5 w-3.5 text-emerald-500" />
            <span>Real-Time SMS</span>
            <span className="text-[11px] tabular-nums text-muted-foreground">
              ({allSmsRecipients.length})
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('daily')}
            className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
              activeTab === 'daily'
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <CalendarClock className="h-3.5 w-3.5 text-amber-500" />
            <span>Daily 2× Auto-Emails</span>
            <span className="text-[11px] text-emerald-600 dark:text-emerald-400">
              {dailyDigest.enabled ? 'On' : 'Paused'}
            </span>
          </button>
        </div>
      </CardHeader>

      <CardContent className="pt-6 space-y-6">
        {/* ================= TAB 1: EMAIL BROADCAST & AUTO-QUEUE ================= */}
        {activeTab === 'email' && (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-lg border bg-background/80 p-3.5 flex items-center justify-between">
                <div>
                  <p className="text-xs text-muted-foreground">Community Subscribers</p>
                  <p className="font-headline text-2xl font-bold tabular-nums">
                    {uniqueCommunityMembers.length}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {allSelectableRecipients.length} total reachable users
                  </p>
                </div>
                <Users className="h-5 w-5 text-amber-500" />
              </div>

              <div className="rounded-lg border bg-background/80 p-3.5 flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs text-muted-foreground">Expiring / Expired Plans</p>
                  <p className="font-headline text-2xl font-bold tabular-nums">
                    {subscriptionAlertTargets.length}
                  </p>
                  <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                    {autoRunningExpiry
                      ? 'Auto-notifying now...'
                      : hasGmailToken
                      ? 'Ready via connected Gmail'
                      : smtpVerified
                      ? '24/7 automatic (zero login)'
                      : 'Sign in with Google above to notify'}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={sending || autoRunningExpiry || subscriptionAlertTargets.length === 0}
                  onClick={handleRequestSubScanConfirm}
                >
                  {autoRunningExpiry ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <AlertTriangle className="mr-1.5 h-3.5 w-3.5 text-amber-500" />
                  )}
                  Notify Now
                </Button>
              </div>

              <div className="rounded-lg border bg-background/80 p-3.5 flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs text-muted-foreground">Queued Auto-Emails</p>
                  <p className="font-headline text-2xl font-bold tabular-nums">
                    {queuedItems.length}
                  </p>
                  <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                    {autoRunningQueue
                      ? 'Auto-sending queue...'
                      : autoDispatchedCount > 0
                      ? `${autoDispatchedCount} auto-sent this session`
                      : hasGmailToken
                      ? 'Ready via connected Gmail'
                      : smtpVerified
                      ? '24/7 automatic (zero login)'
                      : 'Sign in with Google above to dispatch'}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant={queuedItems.length > 0 ? 'default' : 'outline'}
                  disabled={sending || autoRunningQueue || queuedItems.length === 0}
                  onClick={handleRequestQueueConfirm}
                >
                  {autoRunningQueue ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <BellRing className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  Send Queue
                </Button>
              </div>
            </div>

            {/* Developer Sending Email Configuration */}
            <form
              onSubmit={handleSaveSenderEmail}
              className="rounded-lg border border-amber-500/30 bg-background/80 p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold flex items-center gap-2">
                    <Mail className="h-4 w-4 text-amber-500" />
                    Developer Sending Email ID
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Change the email address used as the sender / Reply-To for outgoing email notifications.
                  </p>
                </div>
                <span className="text-xs text-muted-foreground">
                  Active:{' '}
                  <strong className="text-foreground">
                    {savedSenderEmail || gmailEmail || smtpSenderDisplay || 'Default Server Email'}
                  </strong>
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
                <div className="sm:col-span-5 space-y-1">
                  <Label htmlFor="dev-sender-email" className="text-xs">
                    Sending Email Address
                  </Label>
                  <Input
                    id="dev-sender-email"
                    type="email"
                    value={senderEmailInput}
                    onChange={(e) => setSenderEmailInput(e.target.value)}
                    placeholder="developer-sender@gmail.com"
                    maxLength={160}
                    required
                  />
                </div>
                <div className="sm:col-span-4 space-y-1">
                  <Label htmlFor="dev-sender-name" className="text-xs">
                    Sender Display Name
                  </Label>
                  <Input
                    id="dev-sender-name"
                    type="text"
                    value={senderNameInput}
                    onChange={(e) => setSenderNameInput(e.target.value)}
                    placeholder="Stay Nest Kolkata"
                    maxLength={100}
                  />
                </div>
                <div className="sm:col-span-3 flex items-center gap-2">
                  <Button
                    type="submit"
                    size="sm"
                    className="flex-1"
                    disabled={savingSenderEmail}
                  >
                    {savingSenderEmail ? (
                      <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="mr-1.5 h-3.5 w-3.5" />
                    )}
                    Save Email
                  </Button>
                  {savedSenderEmail && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleResetSenderEmail}
                      disabled={savingSenderEmail}
                      title="Reset to default sender"
                    >
                      Reset
                    </Button>
                  )}
                </div>
              </div>
            </form>

            {queuedItems.length > 0 && (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5" />
                    Pending Automatic Alerts ({queuedItems.length})
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleRequestQueueConfirm}
                    disabled={sending || autoRunningQueue}
                  >
                    {sending || autoRunningQueue ? (
                      <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="mr-1.5 h-3.5 w-3.5" />
                    )}
                    Dispatch Now
                  </Button>
                </div>
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {queuedItems.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 rounded-md border bg-background px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-medium truncate">{item.subject}</p>
                        <p className="text-muted-foreground truncate">
                          {item.targetEmail
                            ? `To: ${item.targetEmail}`
                            : `To: All ${uniqueCommunityMembers.length} community member(s)`}
                        </p>
                      </div>
                      <span className="shrink-0 text-[11px] text-muted-foreground capitalize">
                        {item.type.replace(/_/g, ' ')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <form
              onSubmit={handleRequestBroadcastConfirm}
              className="space-y-4 rounded-lg border bg-background/70 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-headline text-base font-semibold">
                  Compose Real-Time 24K Gold Email Broadcast
                </h3>
                <span className="text-xs text-muted-foreground tabular-nums">
                  Recipients: <strong className="text-foreground">{broadcastRecipients.length}</strong>
                </span>
              </div>

              {/* Audience Selector */}
              <div className="space-y-2.5 rounded-lg border bg-muted/20 p-3.5">
                <Label className="text-xs font-semibold text-muted-foreground">
                  Send Email To
                </Label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <button
                    type="button"
                    onClick={() => setRecipientMode('everyone')}
                    className={`flex items-center justify-between rounded-md border px-3 py-2 text-left text-xs font-medium transition-colors ${
                      recipientMode === 'everyone'
                        ? 'border-amber-500 bg-amber-500/15 text-foreground'
                        : 'border-border bg-background text-muted-foreground hover:bg-muted/40'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Users className="h-3.5 w-3.5 text-amber-500" />
                      Everyone
                    </span>
                    <span className="text-[11px] tabular-nums">{allSelectableRecipients.length}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setRecipientMode('community')}
                    className={`flex items-center justify-between rounded-md border px-3 py-2 text-left text-xs font-medium transition-colors ${
                      recipientMode === 'community'
                        ? 'border-amber-500 bg-amber-500/15 text-foreground'
                        : 'border-border bg-background text-muted-foreground hover:bg-muted/40'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Mail className="h-3.5 w-3.5 text-amber-500" />
                      Community Only
                    </span>
                    <span className="text-[11px] tabular-nums">{uniqueCommunityMembers.length}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setRecipientMode('selected')}
                    className={`flex items-center justify-between rounded-md border px-3 py-2 text-left text-xs font-medium transition-colors ${
                      recipientMode === 'selected'
                        ? 'border-amber-500 bg-amber-500/15 text-foreground'
                        : 'border-border bg-background text-muted-foreground hover:bg-muted/40'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <UserCheck className="h-3.5 w-3.5 text-amber-500" />
                      Selected Users
                    </span>
                    <span className="text-[11px] tabular-nums">{selectedEmails.length}</span>
                  </button>
                </div>

                {recipientMode === 'selected' && (
                  <div className="pt-2 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative flex-1 min-w-[200px]">
                        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                        <Input
                          value={recipientSearch}
                          onChange={(e) => setRecipientSearch(e.target.value)}
                          placeholder="Search users by name or email..."
                          className="h-8 pl-8 text-xs"
                        />
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 text-xs"
                        onClick={() =>
                          setSelectedEmails(filteredSelectableRecipients.map((r) => r.email))
                        }
                      >
                        Select All ({filteredSelectableRecipients.length})
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-8 text-xs"
                        onClick={() => setSelectedEmails([])}
                      >
                        Clear
                      </Button>
                    </div>

                    <div className="max-h-48 overflow-y-auto divide-y rounded-md border bg-background">
                      {filteredSelectableRecipients.length === 0 ? (
                        <p className="p-3 text-xs text-muted-foreground">No matching users found.</p>
                      ) : (
                        filteredSelectableRecipients.map((r) => {
                          const checked = selectedEmails.includes(r.email);
                          return (
                            <label
                              key={r.email}
                              className="flex items-center justify-between gap-2 px-3 py-2 text-xs cursor-pointer hover:bg-muted/40"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <Checkbox
                                  checked={checked}
                                  onCheckedChange={() => toggleSelectEmail(r.email)}
                                />
                                <div className="min-w-0">
                                  <p className="font-medium truncate">{r.name}</p>
                                  <p className="text-[11px] text-muted-foreground truncate">
                                    {r.email}
                                  </p>
                                </div>
                              </div>
                              <span className="text-[11px] text-muted-foreground shrink-0">
                                {r.source}
                              </span>
                            </label>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1.5">
                  <Label htmlFor="notif-category" className="text-xs">
                    Email Badge Label
                  </Label>
                  <Select value={categoryLabel} onValueChange={setCategoryLabel}>
                    <SelectTrigger id="notif-category">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="App Update">App Update</SelectItem>
                      <SelectItem value="New Listing">New Listing</SelectItem>
                      <SelectItem value="Subscription Reminder">Subscription Reminder</SelectItem>
                      <SelectItem value="Special Offer">Special Offer</SelectItem>
                      <SelectItem value="Community Announcement">Community Announcement</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="notif-subject" className="text-xs">
                    Email Subject / Title
                  </Label>
                  <Input
                    id="notif-subject"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="e.g. Stay Nest Kolkata v3.0 is Live!"
                    maxLength={160}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="notif-btn-text" className="text-xs">
                    Email Button Text
                  </Label>
                  <Input
                    id="notif-btn-text"
                    value={actionLabel}
                    onChange={(e) => setActionLabel(e.target.value)}
                    placeholder="Open Stay Nest Kolkata"
                    maxLength={80}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="notif-url" className="text-xs">
                    Button Link Path
                  </Label>
                  <Input
                    id="notif-url"
                    value={actionUrl}
                    onChange={(e) => setActionUrl(e.target.value)}
                    placeholder="/ or /pricing"
                    maxLength={300}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="notif-message" className="text-xs">
                  Notification Message
                </Label>
                <Textarea
                  id="notif-message"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Write the message that will be sent inside the 24K Gold Stay Nest Kolkata email card..."
                  rows={4}
                  maxLength={3500}
                  required
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-500/30 bg-amber-500/5 px-3.5 py-2.5">
                <span className="text-xs text-muted-foreground">Live 24K Gold Email Button Preview:</span>
                <span className="inline-block rounded-lg border border-amber-300 bg-gradient-to-br from-[#a37200] via-[#fff0a8] to-[#8c5e00] px-4 py-2 text-xs font-bold text-amber-950 shadow-sm">
                  {actionLabel.trim() || 'Open Stay Nest Kolkata'}
                </span>
              </div>

              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  {recipientMode !== 'selected' ? (
                    <label className="flex items-center gap-2 text-xs cursor-pointer">
                      <Checkbox
                        checked={alsoPostInApp}
                        onCheckedChange={(v) => setAlsoPostInApp(Boolean(v))}
                      />
                      <span>Also push live in-app notification</span>
                    </label>
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      Sending private email only to {selectedEmails.length} selected user(s)
                    </span>
                  )}
                </div>

                <Button type="submit" disabled={sending} className="sm:w-auto">
                  {sending ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="mr-2 h-4 w-4" />
                  )}
                  Send to{' '}
                  {recipientMode === 'selected'
                    ? `${selectedEmails.length} Selected`
                    : recipientMode === 'community'
                    ? `Community (${broadcastRecipients.length})`
                    : `Everyone (${broadcastRecipients.length})`}
                </Button>
              </div>
            </form>

            {/* Subscriber Directory */}
            <div className="space-y-2.5">
              <h3 className="font-headline text-sm font-semibold">
                Recent Community Subscribers ({uniqueCommunityMembers.length})
              </h3>
              {uniqueCommunityMembers.length === 0 ? (
                <div className="rounded-lg border border-dashed p-5 text-center text-xs text-muted-foreground">
                  No community members yet. Visitors can join using the &ldquo;Join Our Community&rdquo; form in the footer.
                </div>
              ) : (
                <div className="divide-y rounded-lg border bg-background/80 max-h-56 overflow-y-auto">
                  {uniqueCommunityMembers.map((member) => {
                    const joinedDate = toDateSafe(member.createdAt);
                    return (
                      <div
                        key={member.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-foreground truncate">{member.name}</p>
                          <p className="text-muted-foreground truncate">
                            {member.email}
                            {member.phoneNumber ? ` · ${member.phoneNumber}` : ''}
                            {joinedDate
                              ? ` · Joined ${formatDistanceToNow(joinedDate, { addSuffix: true })}`
                              : ''}
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-muted-foreground hover:text-destructive shrink-0"
                          onClick={() => handleRemoveMember(member)}
                          title="Remove subscriber"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}

        {/* ================= TAB 2: REAL-TIME SMS NOTIFICATIONS ================= */}
        {activeTab === 'sms' && (
          <div className="space-y-5">
            <div
              className={`flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-lg border p-3.5 text-xs ${
                smsConfigured
                  ? 'border-emerald-500/35 bg-emerald-500/10'
                  : 'border-amber-500/35 bg-amber-500/10'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <Smartphone
                  className={`h-4 w-4 shrink-0 mt-0.5 ${
                    smsConfigured ? 'text-emerald-500' : 'text-amber-500'
                  }`}
                />
                <div>
                  <p className="font-semibold text-foreground">
                    {smsConfigured
                      ? `Live SMS Gateway Connected: ${smsProviderLabel}`
                      : 'SMS Gateway Ready — Add Provider Key in Settings → Secrets'}
                  </p>
                  <p className="text-muted-foreground mt-0.5">
                    {smsConfigured
                      ? 'Real-time SMS messages and signup mobile OTPs dispatch instantly with zero re-login.'
                      : 'Set FAST2SMS_API_KEY (recommended for India +91 numbers) or TWILIO_ACCOUNT_SID + TWILIO_AUTH_TOKEN + TWILIO_FROM_NUMBER in Settings → Secrets to enable live mobile SMS delivery.'}
                  </p>
                </div>
              </div>
              <span className="font-mono text-xs tabular-nums shrink-0 text-foreground">
                {allSmsRecipients.length} verified number(s)
              </span>
            </div>

            <form
              onSubmit={handleRequestSmsConfirm}
              className="space-y-4 rounded-lg border bg-background/70 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-headline text-base font-semibold">
                  Send Real-Time Mobile SMS Notification
                </h3>
                <span className="text-xs text-muted-foreground tabular-nums">
                  SMS Targets: <strong className="text-foreground">{smsBroadcastTargets.length}</strong>
                </span>
              </div>

              <div className="space-y-2.5 rounded-lg border bg-muted/20 p-3.5">
                <Label className="text-xs font-semibold text-muted-foreground">Send SMS To</Label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <button
                    type="button"
                    onClick={() => setSmsMode('everyone')}
                    className={`flex items-center justify-between rounded-md border px-3 py-2 text-left text-xs font-medium transition-colors ${
                      smsMode === 'everyone'
                        ? 'border-emerald-500 bg-emerald-500/15 text-foreground'
                        : 'border-border bg-background text-muted-foreground hover:bg-muted/40'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Users className="h-3.5 w-3.5 text-emerald-500" />
                      All Mobile Users
                    </span>
                    <span className="text-[11px] tabular-nums">{allSmsRecipients.length}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSmsMode('selected')}
                    className={`flex items-center justify-between rounded-md border px-3 py-2 text-left text-xs font-medium transition-colors ${
                      smsMode === 'selected'
                        ? 'border-emerald-500 bg-emerald-500/15 text-foreground'
                        : 'border-border bg-background text-muted-foreground hover:bg-muted/40'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <UserCheck className="h-3.5 w-3.5 text-emerald-500" />
                      Selected Numbers
                    </span>
                    <span className="text-[11px] tabular-nums">{smsSelectedPhones.length}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSmsMode('direct')}
                    className={`flex items-center justify-between rounded-md border px-3 py-2 text-left text-xs font-medium transition-colors ${
                      smsMode === 'direct'
                        ? 'border-emerald-500 bg-emerald-500/15 text-foreground'
                        : 'border-border bg-background text-muted-foreground hover:bg-muted/40'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Smartphone className="h-3.5 w-3.5 text-emerald-500" />
                      Direct Number
                    </span>
                    <span className="text-[11px]">1-to-1</span>
                  </button>
                </div>

                {smsMode === 'direct' && (
                  <div className="pt-2 space-y-1.5">
                    <Label htmlFor="direct-sms-number" className="text-xs">
                      Enter Real 10-Digit Mobile Number (or +91...)
                    </Label>
                    <Input
                      id="direct-sms-number"
                      type="tel"
                      value={directPhoneInput}
                      onChange={(e) => setDirectPhoneInput(e.target.value)}
                      placeholder="e.g. 9830123456 or +919830123456"
                      maxLength={16}
                    />
                  </div>
                )}

                {smsMode === 'selected' && (
                  <div className="pt-2 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative flex-1 min-w-[200px]">
                        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                        <Input
                          value={smsSearch}
                          onChange={(e) => setSmsSearch(e.target.value)}
                          placeholder="Search by name or mobile number..."
                          className="h-8 pl-8 text-xs"
                        />
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 text-xs"
                        onClick={() =>
                          setSmsSelectedPhones(filteredSmsRecipients.map((r) => r.phone))
                        }
                      >
                        Select All ({filteredSmsRecipients.length})
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-8 text-xs"
                        onClick={() => setSmsSelectedPhones([])}
                      >
                        Clear
                      </Button>
                    </div>

                    <div className="max-h-48 overflow-y-auto divide-y rounded-md border bg-background">
                      {filteredSmsRecipients.length === 0 ? (
                        <p className="p-3 text-xs text-muted-foreground">
                          No users with valid mobile numbers found yet.
                        </p>
                      ) : (
                        filteredSmsRecipients.map((r) => {
                          const checked = smsSelectedPhones.includes(r.phone);
                          return (
                            <label
                              key={r.phone}
                              className="flex items-center justify-between gap-2 px-3 py-2 text-xs cursor-pointer hover:bg-muted/40"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <Checkbox
                                  checked={checked}
                                  onCheckedChange={() => toggleSelectSmsPhone(r.phone)}
                                />
                                <div className="min-w-0">
                                  <p className="font-medium truncate">{r.name}</p>
                                  <p className="text-[11px] font-mono text-muted-foreground truncate">
                                    {r.displayPhone}
                                    {r.email ? ` · ${r.email}` : ''}
                                  </p>
                                </div>
                              </div>
                              <span className="text-[11px] text-muted-foreground shrink-0">
                                {r.source}
                              </span>
                            </label>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="sms-body" className="text-xs">
                    SMS Message (Use <code className="text-[11px]">{'{name}'}</code> to personalize)
                  </Label>
                  <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
                    {smsCharCount}/480 chars · {smsSegments} segment(s)
                  </span>
                </div>
                <Textarea
                  id="sms-body"
                  value={smsMessage}
                  onChange={(e) => setSmsMessage(e.target.value)}
                  placeholder="Hi {name}, new verified rooms & PGs in Kolkata are live on Stay Nest Kolkata! Open the app now to book."
                  rows={3}
                  maxLength={480}
                  required
                />
              </div>

              {smsMessage.trim() && (
                <div className="rounded-lg border bg-muted/30 p-3">
                  <p className="text-[11px] text-muted-foreground mb-1 flex items-center gap-1.5">
                    <MessageSquare className="h-3 w-3" />
                    Live SMS Preview
                  </p>
                  <p className="text-xs text-foreground whitespace-pre-wrap">
                    {smsMessage.replace(/\{name\}/gi, 'Avir')}
                  </p>
                </div>
              )}

              <div className="flex justify-end">
                <Button type="submit" disabled={sending}>
                  {sending ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="mr-2 h-4 w-4" />
                  )}
                  Send Real-Time SMS ({smsBroadcastTargets.length})
                </Button>
              </div>
            </form>

            {smsLogs.length > 0 && (
              <div className="space-y-2">
                <h3 className="font-headline text-sm font-semibold">Recent SMS Delivery History</h3>
                <div className="divide-y rounded-lg border bg-background/80 max-h-48 overflow-y-auto">
                  {smsLogs.map((log) => {
                    const dt = toDateSafe(log.createdAt);
                    return (
                      <div key={log.id} className="px-3.5 py-2.5 text-xs flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-medium truncate">{log.message}</p>
                          <p className="text-muted-foreground">
                            Delivered {log.delivered}/{log.recipientCount} via {log.provider}
                            {dt ? ` · ${formatDistanceToNow(dt, { addSuffix: true })}` : ''}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================= TAB 3: DAILY 2X AUTOMATED ENGAGEMENT EMAILS ================= */}
        {activeTab === 'daily' && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-lg border bg-background/80 p-3.5 flex items-center justify-between">
                <div>
                  <p className="text-xs text-muted-foreground">Morning Auto-Email</p>
                  <p className="font-headline text-lg font-bold tabular-nums">
                    {formatHourIst(dailyDigest.morningHourIst)}
                  </p>
                  <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                    {dailyDigest.morningSentToday ? 'Delivered today' : 'Scheduled automatically'}
                  </p>
                </div>
                <Sun className="h-5 w-5 text-amber-500" />
              </div>

              <div className="rounded-lg border bg-background/80 p-3.5 flex items-center justify-between">
                <div>
                  <p className="text-xs text-muted-foreground">Evening Auto-Email</p>
                  <p className="font-headline text-lg font-bold tabular-nums">
                    {formatHourIst(dailyDigest.eveningHourIst)}
                  </p>
                  <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                    {dailyDigest.eveningSentToday ? 'Delivered today' : 'Scheduled automatically'}
                  </p>
                </div>
                <Moon className="h-5 w-5 text-amber-500" />
              </div>

              <div className="rounded-lg border bg-background/80 p-3.5 flex items-center justify-between">
                <div>
                  <p className="text-xs text-muted-foreground">Daily Emails Sent</p>
                  <p className="font-headline text-2xl font-bold tabular-nums">
                    {dailyDigest.totalDailyEmailsSent || 0}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {allSelectableRecipients.length} user(s) enrolled · {dailyDigest.currentIstTime || 'IST'}
                  </p>
                </div>
                <Zap className="h-5 w-5 text-emerald-500" />
              </div>
            </div>

            <div className="rounded-lg border bg-background/70 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b">
                <div>
                  <h3 className="font-headline text-base font-semibold">
                    2× Daily Automated Engagement Reminders
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Automatically emails every registered &amp; community user twice a day (Morning &amp; Evening IST) with rotating 24K Gold Stay Nest Kolkata highlights so users remember and return to the app. Runs 24/7 on the server with zero developer login required.
                  </p>
                </div>
                <div className="flex items-center gap-2.5">
                  <Switch
                    id="daily-digest-toggle"
                    checked={dailyDigest.enabled}
                    onCheckedChange={(checked) =>
                      setDailyDigest((prev) => ({ ...prev, enabled: checked }))
                    }
                  />
                  <Label htmlFor="daily-digest-toggle" className="text-xs font-medium cursor-pointer">
                    {dailyDigest.enabled ? 'Enabled (2× Daily)' : 'Paused'}
                  </Label>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">Morning Send Time (IST)</Label>
                  <Select
                    value={String(dailyDigest.morningHourIst)}
                    onValueChange={(v) =>
                      setDailyDigest((prev) => ({ ...prev, morningHourIst: Number(v) }))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {[7, 8, 9, 10, 11, 12].map((h) => (
                        <SelectItem key={h} value={String(h)}>
                          {formatHourIst(h)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">Evening Send Time (IST)</Label>
                  <Select
                    value={String(dailyDigest.eveningHourIst)}
                    onValueChange={(v) =>
                      setDailyDigest((prev) => ({ ...prev, eveningHourIst: Number(v) }))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {[16, 17, 18, 19, 20, 21].map((h) => (
                        <SelectItem key={h} value={String(h)}>
                          {formatHourIst(h)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="daily-btn-text" className="text-xs">
                    Gold Email Button Text
                  </Label>
                  <Input
                    id="daily-btn-text"
                    value={dailyDigest.actionLabel || ''}
                    onChange={(e) =>
                      setDailyDigest((prev) => ({ ...prev, actionLabel: e.target.value }))
                    }
                    placeholder="Open Stay Nest Kolkata"
                    maxLength={80}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-2 rounded-md border p-3">
                  <p className="text-xs font-semibold flex items-center gap-1.5">
                    <Sun className="h-3.5 w-3.5 text-amber-500" />
                    Morning Custom Override (Optional)
                  </p>
                  <Input
                    value={dailyDigest.customMorningSubject || ''}
                    onChange={(e) =>
                      setDailyDigest((prev) => ({
                        ...prev,
                        customMorningSubject: e.target.value,
                      }))
                    }
                    placeholder="Leave blank for automatic 7-day rotating morning subject"
                    maxLength={160}
                  />
                  <Textarea
                    value={dailyDigest.customMorningMessage || ''}
                    onChange={(e) =>
                      setDailyDigest((prev) => ({
                        ...prev,
                        customMorningMessage: e.target.value,
                      }))
                    }
                    placeholder="Leave blank for automatic rotating morning app reminder..."
                    rows={2}
                    maxLength={1500}
                  />
                </div>

                <div className="space-y-2 rounded-md border p-3">
                  <p className="text-xs font-semibold flex items-center gap-1.5">
                    <Moon className="h-3.5 w-3.5 text-amber-500" />
                    Evening Custom Override (Optional)
                  </p>
                  <Input
                    value={dailyDigest.customEveningSubject || ''}
                    onChange={(e) =>
                      setDailyDigest((prev) => ({
                        ...prev,
                        customEveningSubject: e.target.value,
                      }))
                    }
                    placeholder="Leave blank for automatic 7-day rotating evening subject"
                    maxLength={160}
                  />
                  <Textarea
                    value={dailyDigest.customEveningMessage || ''}
                    onChange={(e) =>
                      setDailyDigest((prev) => ({
                        ...prev,
                        customEveningMessage: e.target.value,
                      }))
                    }
                    placeholder="Leave blank for automatic rotating evening app reminder..."
                    rows={2}
                    maxLength={1500}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={sending || !smtpConfigured || allSelectableRecipients.length === 0}
                    onClick={() =>
                      setConfirmAction({
                        kind: 'daily_digest_now',
                        slot: 'morning',
                        recipientCount: allSelectableRecipients.length,
                      })
                    }
                  >
                    <Sun className="mr-1.5 h-3.5 w-3.5 text-amber-500" />
                    Send Morning Digest Now
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={sending || !smtpConfigured || allSelectableRecipients.length === 0}
                    onClick={() =>
                      setConfirmAction({
                        kind: 'daily_digest_now',
                        slot: 'evening',
                        recipientCount: allSelectableRecipients.length,
                      })
                    }
                  >
                    <Moon className="mr-1.5 h-3.5 w-3.5 text-amber-500" />
                    Send Evening Digest Now
                  </Button>
                </div>

                <Button
                  type="button"
                  onClick={handleSaveDailyDigestConfig}
                  disabled={savingDailyConfig}
                >
                  {savingDailyConfig ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="mr-2 h-4 w-4" />
                  )}
                  Save 2× Daily Schedule
                </Button>
              </div>
            </div>
          </div>
        )}
      </CardContent>

      {/* Mandatory Confirmation Dialog */}
      <Dialog open={Boolean(confirmAction)} onOpenChange={(open) => !open && setConfirmAction(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="font-headline">Confirm Real-Time Delivery</DialogTitle>
            <DialogDescription>
              {confirmAction?.kind === 'broadcast' && (
                <>
                  Send the 24K Gold email <strong>&ldquo;{confirmAction.subject}&rdquo;</strong>{' '}
                  (button: <strong>&ldquo;{confirmAction.buttonText}&rdquo;</strong>) to{' '}
                  <strong>{confirmAction.recipientCount}</strong> recipient(s)?
                  {confirmAction.sampleEmails.length > 0 && (
                    <span className="block mt-2 text-xs">
                      Recipients: {confirmAction.sampleEmails.join(', ')}
                      {confirmAction.recipientCount > confirmAction.sampleEmails.length
                        ? ` and ${confirmAction.recipientCount - confirmAction.sampleEmails.length} more`
                        : ''}
                    </span>
                  )}
                </>
              )}
              {confirmAction?.kind === 'sms_broadcast' && (
                <>
                  Send this real-time mobile SMS to{' '}
                  <strong>{confirmAction.recipientCount}</strong> phone number(s)?
                  <span className="block mt-2 rounded border bg-muted/40 p-2 text-xs text-foreground">
                    {confirmAction.messagePreview}
                  </span>
                  {confirmAction.samplePhones.length > 0 && (
                    <span className="block mt-1.5 text-xs font-mono">
                      Numbers: {confirmAction.samplePhones.join(', ')}
                      {confirmAction.recipientCount > confirmAction.samplePhones.length
                        ? ` +${confirmAction.recipientCount - confirmAction.samplePhones.length} more`
                        : ''}
                    </span>
                  )}
                </>
              )}
              {confirmAction?.kind === 'daily_digest_now' && (
                <>
                  Immediately send today&apos;s{' '}
                  <strong>{confirmAction.slot === 'morning' ? 'Morning' : 'Evening'}</strong> 24K
                  Gold Stay Nest Kolkata engagement email to{' '}
                  <strong>{confirmAction.recipientCount}</strong> subscriber(s)?
                </>
              )}
              {confirmAction?.kind === 'dispatch_queue' && (
                <>
                  Send <strong>{confirmAction.queueCount}</strong> pending queued alert(s) to your{' '}
                  <strong>{confirmAction.communityCount}</strong> community subscriber(s)?
                </>
              )}
              {confirmAction?.kind === 'subscription_scan' && (
                <>
                  Send real-time expiry/renewal alerts to{' '}
                  <strong>{confirmAction.targets.length}</strong> user(s) (
                  {confirmAction.expiringCount} expiring soon, {confirmAction.expiredCount} expired)?
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={() => setConfirmAction(null)}>
              Cancel
            </Button>
            <Button type="button" onClick={handleConfirmExecute} disabled={sending}>
              {sending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Confirm &amp; Send Now
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
