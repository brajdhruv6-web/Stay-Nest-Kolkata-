'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Mail,
  CheckCircle,
  Bell,
  Home,
  AlertTriangle,
  BellRing,
  KeyRound,
  LogIn,
  ShieldCheck,
  Crown,
  ArrowUpCircle,
  MapPin,
  Loader2,
  ArrowRight,
  Megaphone,
} from 'lucide-react';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp as FirebaseTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { addDays, formatDistanceToNow } from 'date-fns';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
  DropdownMenuLabel,
} from '@/components/ui/dropdown-menu';
import { useFirestore, useUser } from '@/firebase';
import { useUserLocation } from '@/components/user-location-provider';
import { useAppRelease } from '@/hooks/use-app-release';
import { compareVersions, detectClientAppVersion } from '@/lib/app-version';
import { formatDistanceLabel } from '@/lib/geo';
import {
  computeRollingNotificationTransition,
  evaluateNearbyListingNotification,
  MAX_VISIBLE_NOTIFICATION_SLOTS,
  type UnifiedNotificationItem,
} from '@/lib/notification-queue';
import {
  resolveActivePremiumTheme,
  triggerSubscriptionActivationCeremony,
} from '@/lib/premium-themes';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

function extractMillis(ts: any): number {
  if (!ts) return 0;
  if (typeof ts?.toMillis === 'function') return ts.toMillis();
  if (typeof ts?.seconds === 'number') return ts.seconds * 1000;
  if (ts instanceof Date) return ts.getTime();
  return 0;
}

export function Notifications() {
  const { user, loading } = useUser();
  const firestore = useFirestore();
  const router = useRouter();
  const { coords: userCoords, locationName } = useUserLocation();
  const { release } = useAppRelease();
  const { toast } = useToast();

  const [isClient, setIsClient] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [lastSeenAt, setLastSeenAt] = useState<number>(0);
  const [accountNotifs, setAccountNotifs] = useState<UnifiedNotificationItem[]>([]);
  const [announcementNotifs, setAnnouncementNotifs] = useState<any[]>([]);
  const [savedSlotIds, setSavedSlotIds] = useState<string[]>([]);
  const [isClaimingFreeWeek, setIsClaimingFreeWeek] = useState(false);
  const [freeWeekSentinelClaimed, setFreeWeekSentinelClaimed] = useState<boolean>(false);

  // Rolling 3-slot animated replacement state
  const [animPhase, setAnimPhase] = useState<'idle' | 'swapping' | 'entering'>('idle');
  const [outgoingSlots, setOutgoingSlots] = useState<UnifiedNotificationItem[]>([]);
  const [enteringIds, setEnteringIds] = useState<Set<string>>(new Set());
  const [replacingCount, setReplacingCount] = useState<number>(0);
  const swapTimerRef = useRef<number | null>(null);
  const settleTimerRef = useRef<number | null>(null);

  const activeUid = user?.uid ?? null;
  const storageScope = activeUid || 'guest';
  const lastSeenKey = `notif_last_seen_${storageScope}`;
  const slotsStorageKey = `staynest_notif_slots_${storageScope}`;

  useEffect(() => {
    setIsClient(true);
    return () => {
      if (swapTimerRef.current) window.clearTimeout(swapTimerRef.current);
      if (settleTimerRef.current) window.clearTimeout(settleTimerRef.current);
    };
  }, []);

  // Load read-timestamp and last visible 3-slot IDs strictly scoped to the signed-in account
  useEffect(() => {
    try {
      const savedTs = Number(localStorage.getItem(lastSeenKey) || '0');
      setLastSeenAt(Number.isFinite(savedTs) ? savedTs : 0);

      const rawSlots = localStorage.getItem(slotsStorageKey);
      if (rawSlots) {
        const parsed = JSON.parse(rawSlots);
        if (Array.isArray(parsed)) {
          setSavedSlotIds(parsed.filter((id): id is string => typeof id === 'string').slice(0, 3));
        } else {
          setSavedSlotIds([]);
        }
      } else {
        setSavedSlotIds([]);
      }
    } catch {
      setLastSeenAt(0);
      setSavedSlotIds([]);
    }
  }, [lastSeenKey, slotsStorageKey]);

  // 1. Listen STRICTLY to the signed-in user's private notifications subcollection
  useEffect(() => {
    setAccountNotifs([]);
    if (!firestore || !activeUid) return;

    const q = query(
      collection(firestore, 'users', activeUid, 'notifications'),
      orderBy('createdAt', 'desc'),
      limit(15)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const items: UnifiedNotificationItem[] = snap.docs
          .map((d) => {
            const data = d.data() as any;
            if (
              d.id === 'account_security_question' ||
              d.id === 'welcome_free_week_claimed' ||
              data?.type === 'security_question_config' ||
              data?.type === 'welcome_free_week_claimed'
            ) {
              return null;
            }
            if (data?.userId && data.userId !== activeUid) return null;
            if (data?.recipientUid && data.recipientUid !== activeUid) return null;

            const title = String(data?.title || 'Account Notification');
            const message = String(data?.message || data?.body || '');
            if (!message) return null;

            return {
              id: `acct_${d.id}`,
              title,
              message,
              type: String(data?.type || 'account'),
              source: 'account' as const,
              actionUrl: typeof data?.actionUrl === 'string' ? data.actionUrl : undefined,
              read: data?.read === true,
              createdAtMs: extractMillis(data?.createdAt || data?.timestamp),
            };
          })
          .filter(Boolean) as UnifiedNotificationItem[];

        setAccountNotifs(items);
      },
      (err) => {
        console.error('Failed to listen to account notifications:', err);
      }
    );

    // Check persistent one-time free-week claim sentinel doc under the user's private notifications
    let cancelledSentinel = false;
    getDoc(doc(firestore, 'users', activeUid, 'notifications', 'welcome_free_week_claimed'))
      .then((snap) => {
        if (!cancelledSentinel) {
          setFreeWeekSentinelClaimed(snap.exists());
        }
      })
      .catch(() => {
        if (!cancelledSentinel) setFreeWeekSentinelClaimed(false);
      });

    return () => {
      cancelledSentinel = true;
      unsub();
    };
  }, [firestore, activeUid]);

  // 2. Listen to public announcements & compulsory new nearby property listings
  useEffect(() => {
    if (!firestore) return;

    const q = query(
      collection(firestore, 'announcements'),
      orderBy('createdAt', 'desc'),
      limit(15)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const raw = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
        setAnnouncementNotifs(raw);
      },
      (err) => {
        console.error('Failed to listen to announcements:', err);
      }
    );

    return () => unsub();
  }, [firestore]);

  // 3. Build compulsory nearby listings + app update notifications + private account alerts
  const mergedNotifications = useMemo<UnifiedNotificationItem[]>(() => {
    const items: UnifiedNotificationItem[] = [...accountNotifs];

    // Compulsory App Update alert whenever a newer app version is published
    if (isClient && release?.latestVersion) {
      const detected = detectClientAppVersion({
        isAuthenticated: Boolean(user),
        profileLastVersion: user?.profile?.lastAppVersion ?? null,
      });
      const hasNewUpdate = compareVersions(detected.version, release.latestVersion) < 0;
      const updateTimestamp = extractMillis(release.updatedAt) || Date.now() - 1000;

      if (hasNewUpdate) {
        items.push({
          id: `app_update_v${release.latestVersion}`,
          title: `App Update v${release.latestVersion} Ready`,
          message:
            release.releaseNotes ||
            `Stay Nest Kolkata v${release.latestVersion} is live with new improvements. Tap to update now.`,
          type: 'app_update',
          source: 'app_update',
          read: false,
          createdAtMs: updateTimestamp,
          isAppUpdateTrigger: true,
        });
      }
    }

    // Compulsory Nearby Property Additions & Developer Broadcast Updates
    for (const ann of announcementNotifs) {
      const title = String(ann?.title || '').trim();
      const message = String(ann?.message || '').trim();
      if (!title || !message) continue;

      const createdAtMs = extractMillis(ann?.createdAt);
      const isNewListing = ann?.type === 'new_listing' || Boolean(ann?.propertyId);

      if (isNewListing) {
        const nearbyEval = evaluateNearbyListingNotification({
          propertyLocation: ann?.propertyLocation,
          propertyLat: typeof ann?.propertyLat === 'number' ? ann.propertyLat : null,
          propertyLng: typeof ann?.propertyLng === 'number' ? ann.propertyLng : null,
          message,
          userCoords,
        });
        if (!nearbyEval.shouldShow) continue;

        items.push({
          id: `listing_${ann.id}`,
          title,
          message,
          type: 'new_listing',
          source: 'nearby_listing',
          actionUrl:
            typeof ann?.actionUrl === 'string'
              ? ann.actionUrl
              : ann?.propertyId
              ? `/listings/${ann.propertyId}`
              : '/',
          read: createdAtMs > 0 ? createdAtMs <= lastSeenAt : true,
          createdAtMs,
          distanceKm: nearbyEval.distanceKm,
          propertyLocation: ann?.propertyLocation,
        });
      } else {
        items.push({
          id: `ann_${ann.id}`,
          title,
          message,
          type: String(ann?.type || 'announcement'),
          source: 'announcement',
          actionUrl: typeof ann?.actionUrl === 'string' ? ann.actionUrl : undefined,
          read: createdAtMs > 0 ? createdAtMs <= lastSeenAt : true,
          createdAtMs,
        });
      }
    }

    // Deduplicate and sort newest-first (app update & newest items always rise to the top 3)
    const dedup = new Map<string, UnifiedNotificationItem>();
    for (const item of items) {
      if (!dedup.has(item.id)) dedup.set(item.id, item);
    }

    return Array.from(dedup.values()).sort((a, b) => {
      if (a.source === 'app_update' && b.source !== 'app_update') return -1;
      if (b.source === 'app_update' && a.source !== 'app_update') return 1;
      return b.createdAtMs - a.createdAtMs;
    });
  }, [accountNotifs, announcementNotifs, isClient, release, user, userCoords, lastSeenAt]);

  // Eligibility for the Complimentary 1-Week Free Golden Premium Welcome Gift
  const activePremiumTheme = useMemo(
    () => resolveActivePremiumTheme(user?.profile),
    [user?.profile]
  );

  const canClaimFreeWeekOffer = useMemo(() => {
    if (!user || !user.profile) return false;
    if (user.profile.role === 'developer') return false;
    if (user.profile.freeWeekClaimedAt || freeWeekSentinelClaimed) return false;
    if (accountNotifs.some((n) => n.id === 'acct_welcome_free_week_claimed')) return false;
    if (activePremiumTheme) return false;
    return true;
  }, [user, activePremiumTheme, freeWeekSentinelClaimed, accountNotifs]);

  // Top 3 visible slots in the rolling inbox
  const topThreeSlots = useMemo(
    () => mergedNotifications.slice(0, MAX_VISIBLE_NOTIFICATION_SLOTS),
    [mergedNotifications]
  );

  const unreadCount = useMemo(() => {
    const unreadNotifs = mergedNotifications.filter((item) => {
      if (item.source === 'app_update') return true;
      if (item.source === 'account' && item.read === false) return true;
      return item.createdAtMs > 0 && item.createdAtMs > lastSeenAt;
    }).length;
    return unreadNotifs + (canClaimFreeWeekOffer ? 1 : 0);
  }, [mergedNotifications, lastSeenAt, canClaimFreeWeekOffer]);

  const handleOpenChange = (open: boolean) => {
    setMenuOpen(open);
    if (!open) {
      setAnimPhase('idle');
      setOutgoingSlots([]);
      setEnteringIds(new Set());
      setReplacingCount(0);
      return;
    }

    // Compute 3-slot rolling replacement transition when the user opens the notification box!
    const transition = computeRollingNotificationTransition(
      savedSlotIds,
      mergedNotifications,
      MAX_VISIBLE_NOTIFICATION_SLOTS
    );

    if (swapTimerRef.current) window.clearTimeout(swapTimerRef.current);
    if (settleTimerRef.current) window.clearTimeout(settleTimerRef.current);

    if (transition.hasReplacement) {
      setReplacingCount(transition.incomingCount);
      setOutgoingSlots(transition.outgoingItems);
      setEnteringIds(new Set(transition.incomingItems.map((i) => i.id)));
      setAnimPhase('swapping');

      swapTimerRef.current = window.setTimeout(() => {
        setAnimPhase('entering');
      }, 280);

      settleTimerRef.current = window.setTimeout(() => {
        setAnimPhase('idle');
        setOutgoingSlots([]);
        setEnteringIds(new Set());
        setReplacingCount(0);
        const committedIds = transition.nextSlots.map((i) => i.id);
        setSavedSlotIds(committedIds);
        try {
          localStorage.setItem(slotsStorageKey, JSON.stringify(committedIds));
        } catch {
          // ignore
        }
      }, 950);
    } else if (transition.nextSlots.length > 0 && savedSlotIds.length === 0) {
      const committedIds = transition.nextSlots.map((i) => i.id);
      setSavedSlotIds(committedIds);
      try {
        localStorage.setItem(slotsStorageKey, JSON.stringify(committedIds));
      } catch {
        // ignore
      }
    }

    const nowMs = Date.now();
    setLastSeenAt(nowMs);
    try {
      localStorage.setItem(lastSeenKey, String(nowMs));
    } catch {
      // ignore
    }

    if (firestore && activeUid) {
      const unreadAcctDocs = accountNotifs.filter((item) => item.read === false);
      for (const item of unreadAcctDocs) {
        const rawDocId = item.id.replace(/^acct_/, '');
        updateDoc(doc(firestore, 'users', activeUid, 'notifications', rawDocId), {
          read: true,
        }).catch(() => undefined);
      }
    }
  };

  const handleClaimFreeWeek = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!user || !firestore || isClaimingFreeWeek || !canClaimFreeWeekOffer) return;

    setIsClaimingFreeWeek(true);
    try {
      const expiryDate = addDays(new Date(), 7);
      // Update only already-allowlisted owner fields so this always succeeds under live Firestore rules
      await updateDoc(doc(firestore, 'users', user.uid), {
        subscriptionPlan: '1 Week Plan',
        subscriptionExpires: FirebaseTimestamp.fromDate(expiryDate),
      });

      // Persist one-time claim record in the owner's private notifications subcollection
      await setDoc(
        doc(firestore, 'users', user.uid, 'notifications', 'welcome_free_week_claimed'),
        {
          userId: user.uid,
          type: 'subscription_activated',
          title: '1-Week Golden Premium Activated',
          message:
            'Your complimentary 7-day 24K Imperial Gold membership is now active! Enjoy full access and the signature Gold theme.',
          createdAt: serverTimestamp(),
          read: true,
          actionUrl: '/pricing',
        }
      );
      setFreeWeekSentinelClaimed(true);

      // Mark any welcome_free_week notifications read
      const welcomeDocs = accountNotifs.filter((n) => n.type === 'welcome_free_week');
      for (const n of welcomeDocs) {
        const rawDocId = n.id.replace(/^acct_/, '');
        updateDoc(doc(firestore, 'users', user.uid, 'notifications', rawDocId), {
          read: true,
        }).catch(() => undefined);
      }

      setMenuOpen(false);
      // Launch the 24K Imperial Gold cinematic activation & app theme conversion ceremony!
      triggerSubscriptionActivationCeremony('one-week', { isFreeWelcomeGift: true });
    } catch (err) {
      console.error('Failed to claim complimentary 1-week subscription:', err);
      toast({
        variant: 'destructive',
        title: 'Could Not Claim Welcome Gift',
        description: 'Please check your connection and try again in a moment.',
      });
    } finally {
      setIsClaimingFreeWeek(false);
    }
  };

  const renderNotifIcon = (item: UnifiedNotificationItem) => {
    if (item.source === 'app_update') {
      return <ArrowUpCircle className="h-4 w-4 text-primary shrink-0 mt-0.5" />;
    }
    if (item.source === 'nearby_listing' || item.type === 'new_listing') {
      return <Home className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />;
    }
    if (item.type === 'welcome_free_week') {
      return <Crown className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />;
    }
    if (item.type === 'subscription_key' || item.type === 'subscription_activated') {
      return <KeyRound className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />;
    }
    if (item.type === 'subscription_expired' || item.type === 'subscription_expiring') {
      return <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />;
    }
    if (item.source === 'announcement') {
      return <Megaphone className="h-4 w-4 text-primary shrink-0 mt-0.5" />;
    }
    return <BellRing className="h-4 w-4 text-primary shrink-0 mt-0.5" />;
  };

  if (!isClient) {
    return (
      <Button variant="ghost" size="icon" disabled>
        <Mail className="h-5 w-5" />
        <span className="sr-only">Notifications</span>
      </Button>
    );
  }

  const accountLabel = user?.profile?.name || user?.email || 'Your Account';

  return (
    <DropdownMenu open={menuOpen} onOpenChange={handleOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Account notifications"
          className="relative group/mail"
        >
          <Mail className="h-6 w-6 transition-transform duration-300 group-hover/mail:animate-icon-shake" />
          {unreadCount > 0 && (
            <div className="absolute top-1 right-1 flex h-3.5 w-3.5 items-center justify-center">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75" />
              <span className="relative inline-flex h-3 w-3 rounded-full bg-primary ring-2 ring-background" />
            </div>
          )}
          <span className="sr-only">Account Notifications</span>
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="end"
        className="w-[21rem] sm:w-[25rem] max-h-[84vh] overflow-y-auto origin-top-right animate-scale-in-top-right p-0 rounded-xl border-border/80 shadow-2xl"
      >
        <DropdownMenuLabel className="flex items-center justify-between gap-2 px-4 py-3 border-b bg-muted/30">
          <span className="font-headline font-semibold text-sm tracking-tight flex items-center gap-2 text-foreground">
            <Bell className="h-4 w-4 text-primary" />
            <span>Notifications</span>
            {replacingCount > 0 && (
              <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold text-primary animate-in fade-in-0 duration-200">
                +{replacingCount} new
              </span>
            )}
          </span>
          {activeUid ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary max-w-[145px] truncate">
              <ShieldCheck className="h-3 w-3 shrink-0" />
              <span className="truncate">{accountLabel}</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-muted-foreground">
              <MapPin className="h-3 w-3 text-primary" />
              <span className="truncate max-w-[120px]">{locationName}</span>
            </span>
          )}
        </DropdownMenuLabel>

        {/* Complimentary 1-Week Free Golden Premium Welcome Privilege for All New Users */}
        {canClaimFreeWeekOffer && (
          <div className="p-3 border-b border-amber-400/30 bg-gradient-to-br from-amber-500/[0.12] via-background to-yellow-500/[0.08]">
            <div className="rounded-lg border border-amber-400/50 bg-card/90 p-3 shadow-sm space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-amber-400 to-yellow-600 text-amber-950 shadow-sm">
                    <Crown className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                      New Member Privilege · Free
                    </p>
                    <p className="font-headline text-xs font-bold text-foreground truncate">
                      1-Week Golden Premium (7 Days)
                    </p>
                  </div>
                </div>
                <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                  ₹0
                </span>
              </div>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                Activate your complimentary 7-day 24K Gold membership to unlock instant booking, direct landlord contacts, and the signature Gold app theme.
              </p>
              <Button
                type="button"
                size="sm"
                onClick={handleClaimFreeWeek}
                disabled={isClaimingFreeWeek}
                className="premium-gold-btn h-8 w-full rounded-md text-xs font-bold tracking-tight"
              >
                {isClaimingFreeWeek ? (
                  <>
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    Activating 1-Week Gold...
                  </>
                ) : (
                  <>
                    <Crown className="mr-1.5 h-3.5 w-3.5" />
                    <span>Claim 1-Week Free Premium</span>
                    <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                  </>
                )}
              </Button>
            </div>
          </div>
        )}

        {/* Rolling 3-Slot Live Notification Stack (Updates, Nearby Properties & Account Alerts) */}
        <div className="p-3 space-y-2 bg-background overflow-hidden">
          {animPhase === 'swapping' && outgoingSlots.length > 0 ? (
            <div className="space-y-2">
              {outgoingSlots.map((oldItem, idx) => (
                <div
                  key={`out_${oldItem.id}`}
                  style={{ animationDelay: `${idx * 75}ms` }}
                  className="animate-notif-replace-out flex items-start gap-2.5 rounded-lg border border-border/60 bg-muted/30 px-3 py-2.5"
                >
                  {renderNotifIcon(oldItem)}
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="font-headline text-xs font-semibold text-foreground leading-tight truncate">
                      {oldItem.title}
                    </p>
                    <p className="font-body text-[11px] text-muted-foreground leading-snug line-clamp-2">
                      {oldItem.message}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          ) : topThreeSlots.length > 0 ? (
            topThreeSlots.map((item, idx) => {
              const isIncomingAnimated =
                animPhase === 'entering' && enteringIds.has(item.id);
              return (
                <DropdownMenuItem
                  key={item.id}
                  style={
                    isIncomingAnimated
                      ? { animationDelay: `${idx * 105}ms` }
                      : undefined
                  }
                  onSelect={() => {
                    if (item.isAppUpdateTrigger) {
                      window.dispatchEvent(new CustomEvent('staynest:open-update-modal'));
                      return;
                    }
                    if (item.actionUrl && item.actionUrl.startsWith('/')) {
                      router.push(item.actionUrl);
                    }
                  }}
                  className={cn(
                    'flex items-start gap-2.5 rounded-lg border px-3 py-2.5 cursor-pointer transition-all duration-200',
                    item.source === 'app_update'
                      ? 'border-primary/45 bg-primary/[0.08] hover:bg-primary/[0.14]'
                      : item.source === 'nearby_listing'
                      ? 'border-emerald-500/35 bg-emerald-500/[0.06] hover:bg-emerald-500/[0.12]'
                      : 'border-border/60 bg-muted/20 hover:bg-accent/60',
                    isIncomingAnimated && 'animate-notif-replace-in'
                  )}
                >
                  {renderNotifIcon(item)}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-headline text-xs font-semibold text-foreground leading-tight truncate">
                        {item.title}
                      </p>
                      {item.createdAtMs > 0 && (
                        <span className="text-[10px] text-muted-foreground shrink-0">
                          {formatDistanceToNow(new Date(item.createdAtMs), { addSuffix: true })}
                        </span>
                      )}
                    </div>
                    <p className="font-body text-[11px] text-muted-foreground leading-snug line-clamp-2">
                      {item.message}
                    </p>
                    {(item.source === 'nearby_listing' || item.source === 'app_update') && (
                      <div className="flex items-center gap-2 pt-0.5 text-[10px] font-semibold">
                        {item.source === 'app_update' ? (
                          <span className="text-primary">Tap to install latest update</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                            <MapPin className="h-3 w-3" />
                            {typeof item.distanceKm === 'number'
                              ? `Nearby · ${formatDistanceLabel(item.distanceKm)}`
                              : item.propertyLocation
                              ? `New in ${item.propertyLocation}`
                              : 'New property near you'}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </DropdownMenuItem>
              );
            })
          ) : (
            <div className="py-5 px-3 text-center space-y-2">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
                <CheckCircle className="h-5 w-5 text-primary" />
              </div>
              <p className="font-headline text-sm font-semibold text-foreground">
                You&apos;re All Caught Up
              </p>
              <p className="font-body text-xs text-muted-foreground leading-relaxed">
                New nearby properties, app updates, and private account alerts will slide in here automatically.
              </p>
            </div>
          )}

          {!activeUid && !loading && (
            <div className="pt-1 border-t border-border/60">
              <div className="rounded-lg bg-muted/40 p-2.5 flex items-center justify-between gap-2">
                <p className="text-[11px] text-muted-foreground leading-snug">
                  Sign in to claim your <strong className="text-foreground">1-Week Free Premium</strong> &amp; private alerts.
                </p>
                <Link href="/login" onClick={() => setMenuOpen(false)}>
                  <Button size="sm" className="h-7 px-2.5 text-[11px] font-semibold shrink-0">
                    <LogIn className="mr-1 h-3 w-3" />
                    Sign In
                  </Button>
                </Link>
              </div>
            </div>
          )}
        </div>

        <DropdownMenuSeparator className="m-0" />
        <div className="flex items-center justify-between px-3.5 py-2 text-[10px] text-muted-foreground bg-muted/20">
          <span className="inline-flex items-center gap-1">
            <CheckCircle className="h-3 w-3 text-primary" />
            <span>Showing latest 3 live slots</span>
          </span>
          {mergedNotifications.length > MAX_VISIBLE_NOTIFICATION_SLOTS && (
            <span>{mergedNotifications.length} total</span>
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
