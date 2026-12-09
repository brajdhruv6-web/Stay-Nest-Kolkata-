'use client';

import { useEffect, useState } from 'react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { BellRing, CheckCircle2, Loader2, Mail, Smartphone, User } from 'lucide-react';
import { useFirestore, useUser } from '@/firebase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import {
  queueEmailNotification,
  sendRealEmailNotifications,
} from '@/lib/email-notifications';
import { validateStrictEmail, validateStrictPhone } from '@/lib/strict-validation';

const JOINED_STORAGE_KEY = 'staynest_community_joined_email';

export function JoinCommunityCard() {
  const firestore = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [joinedEmail, setJoinedEmail] = useState<string | null>(null);
  const [welcomeDelivered, setWelcomeDelivered] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(JOINED_STORAGE_KEY);
      if (saved) setJoinedEmail(saved);
    } catch (err) {
      console.error('Failed to read community subscription state:', err);
    }
  }, []);

  useEffect(() => {
    if (user) {
      if (!name && user.profile?.name) setName(user.profile.name);
      if (!email && user.email) setEmail(user.email);
      if (!phoneNumber && user.profile?.phoneNumber) setPhoneNumber(user.profile.phoneNumber);
    }
  }, [user, name, email, phoneNumber]);

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();

    if (cleanName.length < 2) {
      toast({
        variant: 'destructive',
        title: 'Enter Your Name',
        description: 'Please enter your real name so we can personalize your notifications.',
      });
      return;
    }

    const emailCheck = validateStrictEmail(email);
    if (!emailCheck.valid) {
      toast({
        variant: 'destructive',
        title: 'Real Email Required',
        description: emailCheck.error || 'Please enter a valid real Gmail or email address.',
      });
      return;
    }

    let normalizedPhone: string | undefined;
    if (phoneNumber.trim().length > 0) {
      const phoneCheck = validateStrictPhone(phoneNumber);
      if (!phoneCheck.valid) {
        toast({
          variant: 'destructive',
          title: 'Real Mobile Number Required',
          description: phoneCheck.error || 'Enter a valid 10-digit mobile number for SMS alerts.',
        });
        return;
      }
      normalizedPhone = phoneCheck.e164;
    }

    if (!firestore) {
      toast({
        variant: 'destructive',
        title: 'Connection Initializing',
        description: 'Please wait a moment and try joining again.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const memberData: Record<string, unknown> = {
        name: cleanName.slice(0, 100),
        email: emailCheck.normalized.slice(0, 160),
        subscribed: true,
        createdAt: serverTimestamp(),
      };
      if (normalizedPhone) {
        memberData.phoneNumber = normalizedPhone;
      }
      if (user?.uid) {
        memberData.userId = user.uid;
      }

      await addDoc(collection(firestore, 'community_members'), memberData);

      if (user?.uid) {
        try {
          await addDoc(collection(firestore, 'users', user.uid, 'notifications'), {
            title: `Welcome to Stay Nest Community, ${cleanName}!`,
            message:
              'You are subscribed for real-time 24K Gold Gmail & SMS alerts on new Kolkata listings, daily highlights, and subscription reminders.',
            type: 'community_welcome',
            actionUrl: '/',
            read: false,
            createdAt: serverTimestamp(),
          });
        } catch (notifErr) {
          console.error('Non-fatal in-app community welcome notification error:', notifErr);
        }
      }

      const emailResult = await sendRealEmailNotifications(
        {
          type: 'community_welcome',
          recipients: [{ email: emailCheck.normalized, name: cleanName }],
        },
        user
      );

      if (emailResult.ok && emailResult.delivered > 0) {
        setWelcomeDelivered(true);
      } else {
        await queueEmailNotification(firestore, {
          type: 'community_welcome',
          subject: `Welcome to Stay Nest Kolkata, ${cleanName}!`,
          message: `Welcome aboard, ${cleanName}! You have joined the Stay Nest Kolkata community and will receive real-time alerts for new listings, subscription reminders, and daily highlights.`,
          targetEmail: emailCheck.normalized,
          targetName: cleanName,
          actionUrl: '/',
        });
      }

      setJoinedEmail(emailCheck.normalized);
      try {
        localStorage.setItem(JOINED_STORAGE_KEY, emailCheck.normalized);
      } catch (storageErr) {
        console.error('Failed to persist community joined email:', storageErr);
      }

      toast({
        title: `Welcome, ${cleanName}!`,
        description:
          emailResult.ok && emailResult.delivered > 0
            ? `A real-time 24K Gold welcome email has been sent to ${emailCheck.normalized}${normalizedPhone ? ' & SMS alerts enabled!' : '.'}`
            : `You're subscribed with ${emailCheck.normalized}! Your welcome email is queued for delivery.`,
      });
    } catch (err: any) {
      console.error('Failed to join Stay Nest community:', err);
      toast({
        variant: 'destructive',
        title: 'Could Not Join Community',
        description: err?.message || 'Please check your connection and try again.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      id="join-community"
      className="mb-8 rounded-xl border border-amber-500/25 bg-gradient-to-br from-amber-500/5 via-background to-primary/5 p-5 sm:p-6"
    >
      <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1.5 max-w-xl">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-amber-600 dark:text-amber-400">
            <BellRing className="h-3.5 w-3.5" />
            <span>Real-Time Email &amp; SMS Alerts</span>
          </div>
          <h2 className="font-headline text-xl font-bold tracking-tight text-foreground sm:text-2xl">
            Join Our Community
          </h2>
          <p className="font-body text-sm text-muted-foreground leading-relaxed">
            Receive instant alerts for new verified Kolkata rooms &amp; PGs, daily highlights, and subscription reminders via Gmail and optional mobile SMS.
          </p>
        </div>

        {joinedEmail ? (
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-lg border border-amber-500/30 bg-background/90 px-4 py-3.5">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="h-5 w-5 text-emerald-500 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-headline text-sm font-semibold text-foreground">
                  Subscribed for Real-Time Alerts
                </p>
                <p className="font-body text-xs text-muted-foreground">
                  Notifications go to <span className="font-medium text-foreground">{joinedEmail}</span>
                  {welcomeDelivered ? ' — welcome email sent!' : '.'}
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-xs shrink-0"
              onClick={() => {
                setJoinedEmail(null);
                setWelcomeDelivered(false);
              }}
            >
              Add Another
            </Button>
          </div>
        ) : (
          <form
            onSubmit={handleJoin}
            className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:flex lg:items-center w-full lg:w-auto lg:min-w-[600px]"
          >
            <div className="relative flex-1">
              <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your full name"
                aria-label="Full Name"
                maxLength={100}
                required
                className="pl-9 bg-background"
              />
            </div>
            <div className="relative flex-1">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="real@gmail.com"
                aria-label="Real Email Address"
                maxLength={160}
                required
                className="pl-9 bg-background"
              />
            </div>
            <div className="relative flex-1">
              <Smartphone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="tel"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="Mobile (optional)"
                aria-label="10-Digit Mobile Number for SMS"
                maxLength={16}
                className="pl-9 bg-background"
              />
            </div>
            <Button
              type="submit"
              disabled={submitting}
              variant="gradient"
              className="shrink-0 font-headline font-semibold sm:col-span-2 lg:col-span-1"
            >
              {submitting ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Mail className="mr-2 h-4 w-4" />
              )}
              Join Community
            </Button>
          </form>
        )}
      </div>
    </section>
  );
}
