'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  addDoc,
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  Timestamp as FirebaseTimestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  CalendarCheck2,
  CheckCircle2,
  Clock,
  Coins,
  Crown,
  Flame,
  Gift,
  History,
  Loader2,
  Lock,
  Play,
  ShieldCheck,
  Tv,
  Zap,
} from 'lucide-react';
import { useFirestore, useUser } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { PremiumPlanBadge } from '@/components/premium-badge';
import { RewardVideoPlayer } from '@/components/reward-video-player';
import { RewardVideoThumbnail } from '@/components/reward-video-thumbnail';
import { primeBrowserAudioPlayback } from '@/lib/ad-media';
import { triggerSubscriptionActivationCeremony } from '@/lib/premium-themes';
import {
  computeAdjustedCoinBalance,
  DEFAULT_WATCH_EARN_CONFIG,
  evaluateCoinPlanRedemption,
  evaluateWatchEligibility,
  getTodayDateKey,
  normalizeWatchEarnConfig,
  REDEEMABLE_PLAN_ORDER,
  type CoinPlanConfig,
  type RewardVideoItem,
  type WatchEarnConfig,
} from '@/lib/watch-earn';
import { cn } from '@/lib/utils';

interface CoinTransactionRow {
  id: string;
  type: 'watch' | 'checkin' | 'redeem' | 'admin_credit' | 'admin_deduct';
  amount: number;
  title: string;
  createdAt?: FirebaseTimestamp | null;
}

export default function WatchEarnPage() {
  const firestore = useFirestore();
  const { user, loading: userLoading } = useUser();
  const { toast } = useToast();

  const [config, setConfig] = useState<WatchEarnConfig>(DEFAULT_WATCH_EARN_CONFIG);
  const [configLoading, setConfigLoading] = useState(true);
  const [activeVideo, setActiveVideo] = useState<RewardVideoItem | null>(null);
  const [checkingIn, setCheckingIn] = useState(false);
  const [redeemingPlan, setRedeemingPlan] = useState<string | null>(null);
  const [transactions, setTransactions] = useState<CoinTransactionRow[]>([]);

  // Live listener for developer-editable Watch & Earn config
  useEffect(() => {
    if (!firestore) return;
    const ref = doc(firestore, 'app_settings', 'watch_earn_config');
    const unsub = onSnapshot(
      ref,
      (snap) => {
        if (snap.exists()) {
          setConfig(normalizeWatchEarnConfig(snap.data() as Partial<WatchEarnConfig>));
        } else {
          setConfig(normalizeWatchEarnConfig(null));
        }
        setConfigLoading(false);
      },
      () => {
        setConfig(normalizeWatchEarnConfig(null));
        setConfigLoading(false);
      }
    );
    return () => unsub();
  }, [firestore]);

  // Live listener for recent user coin activity
  useEffect(() => {
    if (!firestore || !user?.uid) {
      setTransactions([]);
      return;
    }
    const txQuery = query(
      collection(firestore, 'users', user.uid, 'coin_transactions'),
      orderBy('createdAt', 'desc'),
      limit(8)
    );
    const unsub = onSnapshot(
      txQuery,
      (snap) => {
        setTransactions(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<CoinTransactionRow, 'id'>),
          }))
        );
      },
      () => setTransactions([])
    );
    return () => unsub();
  }, [firestore, user?.uid]);

  const todayKey = useMemo(() => getTodayDateKey(), []);
  const userCoins = Math.max(0, Math.floor(Number(user?.profile?.coins || 0)));
  const totalEarned = Math.max(0, Math.floor(Number(user?.profile?.totalCoinsEarned || 0)));
  const checkedInToday = Boolean(user?.profile?.lastDailyCheckIn === todayKey);
  const checkInStreak = Math.max(0, Math.floor(Number(user?.profile?.checkInStreak || 0)));

  const watchEligibility = useMemo(
    () =>
      evaluateWatchEligibility({
        todayKey,
        lastWatchDate: user?.profile?.lastWatchEarnDate,
        watchCountToday: user?.profile?.watchEarnCountToday,
        dailyLimit: config.dailyWatchLimit,
      }),
    [todayKey, user?.profile?.lastWatchEarnDate, user?.profile?.watchEarnCountToday, config.dailyWatchLimit]
  );

  const enabledVideos = useMemo(
    () =>
      config.videos.filter(
        (v) =>
          v.enabled &&
          ((v.sourceType === 'url' && Boolean(v.videoUrl)) ||
            (v.sourceType === 'upload' && Boolean(v.videoAttachment?.videoId)))
      ),
    [config.videos]
  );

  const handleDailyCheckIn = async () => {
    if (!user || !firestore) {
      toast({
        variant: 'destructive',
        title: 'Sign in required',
        description: 'Please sign in to claim your daily check-in coins.',
      });
      return;
    }
    if (checkedInToday || checkingIn) return;

    setCheckingIn(true);
    try {
      const bonus = config.dailyCheckInCoins;
      const { nextCoins } = computeAdjustedCoinBalance(userCoins, bonus);
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      const yesterdayKey = getTodayDateKey(yesterday);
      const nextStreak =
        user.profile?.lastDailyCheckIn === yesterdayKey ? checkInStreak + 1 : 1;

      await updateDoc(doc(firestore, 'users', user.uid), {
        coins: nextCoins,
        totalCoinsEarned: totalEarned + bonus,
        lastDailyCheckIn: todayKey,
        checkInStreak: nextStreak,
      });

      await addDoc(collection(firestore, 'users', user.uid, 'coin_transactions'), {
        type: 'checkin',
        amount: bonus,
        title: `Daily Check-In Bonus (Day ${nextStreak})`,
        createdAt: serverTimestamp(),
      });

      toast({
        title: `+${bonus} Coins Claimed`,
        description: `Day ${nextStreak} check-in streak active.`,
      });
    } catch (err) {
      console.error('Daily check-in error:', err);
      toast({
        variant: 'destructive',
        title: 'Check-In Failed',
        description: 'Could not claim your daily check-in right now.',
      });
    } finally {
      setCheckingIn(false);
    }
  };

  const handleRewardEarned = useCallback(
    async (video: RewardVideoItem) => {
      if (!user || !firestore) return;

      const freshKey = getTodayDateKey();
      const eligibility = evaluateWatchEligibility({
        todayKey: freshKey,
        lastWatchDate: user.profile?.lastWatchEarnDate,
        watchCountToday: user.profile?.watchEarnCountToday,
        dailyLimit: config.dailyWatchLimit,
      });

      if (!eligibility.canWatch) {
        throw new Error('Daily watch reward limit reached.');
      }

      const reward = Math.max(1, Math.min(1000, Math.round(video.rewardCoins)));
      const { nextCoins } = computeAdjustedCoinBalance(userCoins, reward);

      await updateDoc(doc(firestore, 'users', user.uid), {
        coins: nextCoins,
        totalCoinsEarned: totalEarned + reward,
        lastWatchEarnDate: freshKey,
        watchEarnCountToday: eligibility.usedToday + 1,
      });

      await addDoc(collection(firestore, 'users', user.uid, 'coin_transactions'), {
        type: 'watch',
        amount: reward,
        title: `Watched: ${video.title}`,
        createdAt: serverTimestamp(),
      });
    },
    [user, firestore, config.dailyWatchLimit, userCoins, totalEarned]
  );

  const handleRedeemPlanWithCoins = async (plan: CoinPlanConfig) => {
    if (!user || !firestore) {
      toast({
        variant: 'destructive',
        title: 'Sign in required',
        description: 'Sign in to redeem subscription cards with coins.',
      });
      return;
    }

    const now = new Date();
    const isBookNow = plan.planName === 'Book Now Pass';
    const currentExpiry = isBookNow
      ? user.profile?.bookNowExpires?.toDate() ?? null
      : user.profile?.subscriptionPlan &&
        ['Daily Pass', '3 Days', '1 Week Plan'].includes(user.profile.subscriptionPlan)
      ? user.profile.subscriptionExpires?.toDate() ?? null
      : null;

    const evaluation = evaluateCoinPlanRedemption({
      userCoins,
      plan,
      currentExpiry,
      now,
    });

    if (!evaluation.canRedeem) {
      toast({
        variant: 'destructive',
        title: 'Not Enough Coins',
        description: evaluation.reason,
      });
      return;
    }

    setRedeemingPlan(plan.planName);
    try {
      const nextExpiryTimestamp = FirebaseTimestamp.fromDate(evaluation.newExpiryDate);
      const userUpdate: Record<string, any> = {
        coins: evaluation.remainingCoins,
      };

      if (isBookNow) {
        const hasActiveFullPlan =
          user.profile?.subscriptionPlan &&
          ['Daily Pass', '3 Days', '1 Week Plan'].includes(user.profile.subscriptionPlan) &&
          user.profile.subscriptionExpires &&
          user.profile.subscriptionExpires.toDate() > now;

        userUpdate.bookNowExpires = nextExpiryTimestamp;
        if (!hasActiveFullPlan) {
          userUpdate.subscriptionPlan = 'Book Now Pass';
          userUpdate.subscriptionExpires = nextExpiryTimestamp;
        }
      } else {
        userUpdate.subscriptionPlan = plan.planName;
        userUpdate.subscriptionExpires = nextExpiryTimestamp;
      }

      await updateDoc(doc(firestore, 'users', user.uid), userUpdate);

      await addDoc(collection(firestore, 'users', user.uid, 'coin_transactions'), {
        type: 'redeem',
        amount: -evaluation.cost,
        title: `Redeemed ${plan.planName} (${plan.durationDays}d)`,
        createdAt: serverTimestamp(),
      });

      // Trigger pure visual theme-changing animation with NO popup box/message
      if (plan.tier) {
        triggerSubscriptionActivationCeremony(plan.tier);
      }
    } catch (err) {
      console.error('Failed to redeem subscription with coins:', err);
      toast({
        variant: 'destructive',
        title: 'Redemption Failed',
        description: 'Could not activate this subscription card. Please try again.',
      });
    } finally {
      setRedeemingPlan(null);
    }
  };

  return (
    <div className="min-h-[85vh] bg-background">
      {/* Top Editorial Wallet & Daily Check-In Section */}
      <section className="border-b bg-gradient-to-b from-amber-500/[0.06] via-background to-background">
        <div className="container mx-auto max-w-7xl px-4 py-10 sm:py-12">
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-7 space-y-4">
              <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-amber-600 dark:text-amber-400">
                <Coins className="h-4 w-4" />
                <span>Stay Nest Coin Rewards</span>
              </div>
              <h1 className="font-headline text-3xl font-bold tracking-tight text-foreground sm:text-4xl lg:text-[2.65rem] lg:leading-[1.12]">
                Watch Videos. Earn Coins. Unlock Premium Stays Free.
              </h1>
              <p className="max-w-2xl text-base text-muted-foreground leading-relaxed">
                Watch short featured partner ads to earn coins, build your daily check-in streak,
                and redeem coins directly for Book Now Pass, Daily Pass, 3 Days, or 1 Week Plan
                subscriptions.
              </p>

              {/* Wallet Metrics Bar */}
              <div className="grid grid-cols-2 gap-3 pt-2 sm:grid-cols-3">
                <div className="rounded-xl border border-amber-500/30 bg-card p-4 shadow-sm">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Your Coin Balance
                  </p>
                  <div className="mt-1.5 flex items-baseline gap-2">
                    <Coins className="h-5 w-5 text-amber-500 self-center" />
                    <span
                      data-testid="user-coin-balance"
                      className="font-headline text-3xl font-bold tabular-nums text-foreground"
                    >
                      {user ? userCoins.toLocaleString('en-IN') : '0'}
                    </span>
                  </div>
                </div>

                <div className="rounded-xl border bg-card p-4 shadow-sm">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Today&apos;s Watches
                  </p>
                  <div className="mt-1.5 flex items-baseline gap-1.5">
                    <span className="font-headline text-3xl font-bold tabular-nums text-foreground">
                      {user ? watchEligibility.usedToday : 0}
                    </span>
                    <span className="text-sm font-medium text-muted-foreground tabular-nums">
                      / {config.dailyWatchLimit}
                    </span>
                  </div>
                </div>

                <div className="col-span-2 rounded-xl border bg-card p-4 shadow-sm sm:col-span-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Lifetime Earned
                  </p>
                  <div className="mt-1.5 flex items-baseline gap-1.5">
                    <span className="font-headline text-3xl font-bold tabular-nums text-foreground">
                      {user ? totalEarned.toLocaleString('en-IN') : '0'}
                    </span>
                    <span className="text-xs font-medium text-muted-foreground">Coins</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Daily Check-In Bonus Card */}
            <div className="lg:col-span-5">
              <Card className="border-amber-500/35 bg-card shadow-md">
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                      <Flame className="h-4 w-4" />
                      Daily Streak Bonus
                    </span>
                    <span className="rounded-md bg-amber-500/15 px-2.5 py-1 text-xs font-bold tabular-nums text-amber-700 dark:text-amber-300">
                      +{config.dailyCheckInCoins} Coins / Day
                    </span>
                  </div>
                  <CardTitle className="font-headline text-xl pt-1">
                    {checkedInToday
                      ? `Day ${Math.max(1, checkInStreak)} Check-In Complete`
                      : 'Claim Your Daily Check-In Bonus'}
                  </CardTitle>
                  <CardDescription>
                    Visit Stay Nest Kolkata every day to stack free bonus coins toward your next
                    subscription pass.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex items-center justify-between rounded-lg border bg-muted/40 px-3.5 py-2.5 text-sm">
                    <span className="text-muted-foreground">Current Streak</span>
                    <span className="font-bold tabular-nums text-foreground">
                      {checkInStreak} {checkInStreak === 1 ? 'Day' : 'Days'}
                    </span>
                  </div>
                  {userLoading ? (
                    <Button disabled className="w-full h-11">
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Loading wallet...
                    </Button>
                  ) : !user ? (
                    <Button asChild className="w-full h-11 bg-amber-500 text-neutral-950 font-bold hover:bg-amber-400">
                      <Link href="/login">Sign In to Collect Coins</Link>
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      onClick={handleDailyCheckIn}
                      disabled={checkedInToday || checkingIn}
                      className={cn(
                        'w-full h-11 font-bold',
                        checkedInToday
                          ? 'bg-emerald-600 text-white hover:bg-emerald-600'
                          : 'bg-amber-500 text-neutral-950 hover:bg-amber-400'
                      )}
                    >
                      {checkingIn ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      ) : checkedInToday ? (
                        <CheckCircle2 className="mr-2 h-4 w-4" />
                      ) : (
                        <CalendarCheck2 className="mr-2 h-4 w-4" />
                      )}
                      {checkedInToday
                        ? 'Checked In Today · Come Back Tomorrow'
                        : `Claim +${config.dailyCheckInCoins} Daily Coins`}
                    </Button>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      </section>

      <div className="container mx-auto max-w-7xl px-4 py-10 space-y-14">
        {/* Section 1: Watch Reward Videos */}
        <section aria-labelledby="watch-videos-heading" className="space-y-6">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
                Step 1 · Earn Coins
              </p>
              <h2
                id="watch-videos-heading"
                className="font-headline text-2xl font-bold tracking-tight sm:text-3xl"
              >
                Watch Featured Ad Videos
              </h2>
            </div>
            <p className="text-sm text-muted-foreground">
              {user
                ? `${watchEligibility.remainingToday} rewarded watches left today`
                : 'Sign in to earn coins from every completed video'}
            </p>
          </div>

          {configLoading ? (
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-64 animate-pulse rounded-xl border bg-muted/40" />
              ))}
            </div>
          ) : !config.enabled || enabledVideos.length === 0 ? (
            <Card className="border-dashed">
              <CardContent className="flex flex-col items-center justify-center gap-3 py-12 text-center">
                <Tv className="h-10 w-10 text-muted-foreground" />
                <p className="font-headline text-lg font-semibold">
                  No Reward Videos Available Right Now
                </p>
                <p className="max-w-md text-sm text-muted-foreground">
                  New sponsored reward videos are added regularly. Check back soon or claim your
                  daily check-in coins above.
                </p>
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
              {enabledVideos.map((video) => {
                const limitReached = Boolean(user && !watchEligibility.canWatch);
                return (
                  <Card
                    key={video.id}
                    className="group flex flex-col overflow-hidden border-border/85 transition-all hover:border-amber-500/50 hover:shadow-lg"
                  >
                    {/* Video Thumbnail Preview */}
                    <div
                      data-testid="reward-video-thumbnail-box"
                      className="relative flex aspect-video items-center justify-center overflow-hidden bg-neutral-950 text-white"
                    >
                      <div className="absolute inset-0">
                        <RewardVideoThumbnail video={video} />
                      </div>
                      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-black/40" />

                      <div className="absolute left-3 top-3 z-10 flex items-center gap-1.5 rounded bg-amber-400 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-neutral-950 shadow">
                        <Tv className="h-3 w-3" />
                        <span>Reward Ad</span>
                      </div>
                      <div className="absolute right-3 top-3 z-10 flex items-center gap-1 rounded bg-black/75 px-2 py-1 text-xs font-bold tabular-nums text-amber-300 backdrop-blur-sm">
                        <Coins className="h-3.5 w-3.5 text-amber-400" />
                        <span>+{video.rewardCoins}</span>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          primeBrowserAudioPlayback();
                          if (!user) {
                            toast({
                              title: 'Sign in to earn coins',
                              description: 'Previewing video — sign in to save earned coins to your wallet.',
                            });
                          }
                          setActiveVideo(video);
                        }}
                        disabled={limitReached}
                        aria-label={`Play ${video.title}`}
                        className="relative z-10 flex h-14 w-14 items-center justify-center rounded-full bg-amber-400/95 text-neutral-950 shadow-2xl ring-4 ring-black/35 transition-transform duration-200 group-hover:scale-110 disabled:opacity-50"
                      >
                        <Play className="ml-0.5 h-6 w-6 fill-current" />
                      </button>

                      <div className="absolute bottom-3 left-3 right-3 z-10 flex items-center justify-between gap-2 text-[11px] text-white/95">
                        <span className="truncate font-semibold drop-shadow">{video.sponsorName}</span>
                        <span className="inline-flex shrink-0 items-center gap-1 rounded bg-black/75 px-2 py-0.5 tabular-nums backdrop-blur-sm">
                          <Clock className="h-3 w-3 text-amber-400" />
                          {video.minWatchSeconds}s
                        </span>
                      </div>
                    </div>

                    <CardHeader className="pb-3">
                      <CardTitle className="line-clamp-2 font-headline text-lg leading-snug">
                        {video.title}
                      </CardTitle>
                      <CardDescription className="text-xs">
                        Watch the full video completely to earn +{video.rewardCoins} coins
                      </CardDescription>
                    </CardHeader>

                    <CardFooter className="mt-auto pt-0">
                      <Button
                        type="button"
                        onClick={() => {
                          primeBrowserAudioPlayback();
                          setActiveVideo(video);
                        }}
                        disabled={limitReached}
                        className="w-full h-10 bg-neutral-900 text-white hover:bg-neutral-800 dark:bg-amber-500 dark:text-neutral-950 dark:hover:bg-amber-400 font-semibold"
                      >
                        {limitReached ? (
                          <>
                            <Lock className="mr-2 h-4 w-4" />
                            Daily Watch Limit Reached
                          </>
                        ) : (
                          <>
                            <Play className="mr-2 h-4 w-4 fill-current" />
                            {user
                              ? `Watch Ad · Earn +${video.rewardCoins} Coins`
                              : 'Preview Video'}
                          </>
                        )}
                      </Button>
                    </CardFooter>
                  </Card>
                );
              })}
            </div>
          )}
        </section>

        {/* Section 2: Redeem Subscription Cards with Coins */}
        <section aria-labelledby="redeem-cards-heading" className="space-y-6">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
                Step 2 · Instant Activation
              </p>
              <h2
                id="redeem-cards-heading"
                className="font-headline text-2xl font-bold tracking-tight sm:text-3xl"
              >
                Redeem Subscription Cards with Coins
              </h2>
            </div>
            <Link
              href="/pricing"
              className="text-sm font-semibold text-primary underline-offset-4 hover:underline"
            >
              Or purchase via UPI on Pricing &rarr;
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-4">
            {REDEEMABLE_PLAN_ORDER.map((planName) => {
              const plan = config.plans[planName];
              if (!plan) return null;
              const progress = Math.min(100, Math.round((userCoins / Math.max(1, plan.coins)) * 100));
              const canAfford = Boolean(user && plan.enabled && userCoins >= plan.coins);
              const isRedeemingThis = redeemingPlan === plan.planName;

              return (
                <Card
                  key={plan.planName}
                  className={cn(
                    'flex flex-col transition-all duration-200 hover:-translate-y-0.5',
                    plan.planName === '1 Week Plan' &&
                      'border-amber-500/50 bg-gradient-to-b from-amber-500/[0.06] to-card',
                    plan.planName === '3 Days' &&
                      'border-violet-500/40 bg-gradient-to-b from-violet-500/[0.05] to-card',
                    !plan.enabled && 'opacity-65'
                  )}
                >
                  <CardHeader className="space-y-3 pb-4">
                    <div className="flex items-center justify-between gap-2">
                      <PremiumPlanBadge planName={plan.planName} size="md" />
                      <span className="text-xs font-medium text-muted-foreground tabular-nums">
                        {plan.durationDays} {plan.durationDays === 1 ? 'Day' : 'Days'}
                      </span>
                    </div>

                    <CardTitle className="font-headline text-xl">{plan.planName}</CardTitle>
                    <CardDescription className="min-h-[40px] text-xs leading-relaxed">
                      {plan.tagline}
                    </CardDescription>

                    <div className="flex items-baseline gap-1.5 pt-1">
                      <Coins className="h-5 w-5 text-amber-500 self-center" />
                      <span className="font-headline text-3xl font-bold tabular-nums text-foreground">
                        {plan.coins.toLocaleString('en-IN')}
                      </span>
                      <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        Coins
                      </span>
                    </div>
                  </CardHeader>

                  <CardContent className="flex-1 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">Progress</span>
                      <span className="font-semibold tabular-nums">
                        {user
                          ? `${Math.min(userCoins, plan.coins)} / ${plan.coins}`
                          : `0 / ${plan.coins}`}
                      </span>
                    </div>
                    <Progress value={user ? progress : 0} className="h-2" />
                    {user && !canAfford && plan.enabled && (
                      <p className="text-[11px] text-muted-foreground tabular-nums">
                        Need {(plan.coins - userCoins).toLocaleString('en-IN')} more coins
                      </p>
                    )}
                    {canAfford && (
                      <p className="flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Ready to redeem &amp; activate immediately
                      </p>
                    )}
                  </CardContent>

                  <CardFooter className="pt-2">
                    {!user ? (
                      <Button asChild variant="outline" className="w-full h-10">
                        <Link href="/login">Sign In to Redeem</Link>
                      </Button>
                    ) : !plan.enabled ? (
                      <Button disabled variant="secondary" className="w-full h-10">
                        Currently Paused
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        onClick={() => handleRedeemPlanWithCoins(plan)}
                        disabled={!canAfford || Boolean(redeemingPlan)}
                        className={cn(
                          'w-full h-10 font-bold',
                          canAfford
                            ? 'bg-amber-500 text-neutral-950 hover:bg-amber-400'
                            : ''
                        )}
                        variant={canAfford ? 'default' : 'secondary'}
                      >
                        {isRedeemingThis ? (
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        ) : plan.planName === '1 Week Plan' ? (
                          <Crown className="mr-2 h-4 w-4" />
                        ) : plan.planName === 'Book Now Pass' ? (
                          <Zap className="mr-2 h-4 w-4" />
                        ) : (
                          <Gift className="mr-2 h-4 w-4" />
                        )}
                        {canAfford
                          ? `Redeem for ${plan.coins} Coins`
                          : `Earn ${plan.coins - userCoins} More Coins`}
                      </Button>
                    )}
                  </CardFooter>
                </Card>
              );
            })}
          </div>
        </section>

        {/* Section 3: Recent Coin Activity */}
        {user && (
          <section aria-labelledby="coin-activity-heading" className="space-y-4">
            <div className="flex items-center gap-2">
              <History className="h-5 w-5 text-muted-foreground" />
              <h2 id="coin-activity-heading" className="font-headline text-xl font-bold">
                Recent Coin Activity
              </h2>
            </div>
            {transactions.length === 0 ? (
              <Card>
                <CardContent className="py-8 text-center text-sm text-muted-foreground">
                  No coin transactions yet. Watch a featured video or claim your daily check-in to
                  start earning!
                </CardContent>
              </Card>
            ) : (
              <Card>
                <CardContent className="divide-y p-0">
                  {transactions.map((tx) => {
                    const isPositive = tx.amount >= 0;
                    return (
                      <div
                        key={tx.id}
                        className="flex items-center justify-between gap-4 px-5 py-3.5 text-sm"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium text-foreground">{tx.title}</p>
                          <p className="text-xs text-muted-foreground">
                            {tx.createdAt?.toDate
                              ? tx.createdAt.toDate().toLocaleString('en-IN', {
                                  dateStyle: 'medium',
                                  timeStyle: 'short',
                                })
                              : 'Just now'}
                          </p>
                        </div>
                        <span
                          className={cn(
                            'shrink-0 font-mono text-sm font-bold tabular-nums',
                            isPositive
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          )}
                        >
                          {isPositive ? `+${tx.amount}` : tx.amount} Coins
                        </span>
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            )}
          </section>
        )}
      </div>

      {/* Full-Screen Reward Video Ad Player */}
      <RewardVideoPlayer
        video={activeVideo}
        previewOnly={!user}
        onClose={() => setActiveVideo(null)}
        onRewardEarned={user ? handleRewardEarned : undefined}
      />
    </div>
  );
}
