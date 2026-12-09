'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  Check,
  Coins,
  Crown,
  Eye,
  KeyRound,
  Loader2,
  ShieldCheck,
  ShoppingBag,
  Star,
  Zap,
} from 'lucide-react';
import {
  doc,
  enableNetwork,
  getDoc,
  Timestamp as FirebaseTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { addDays } from 'date-fns';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { BrandPremiumTag, PremiumPlanBadge } from '@/components/premium-badge';
import { useFirestore } from '@/firebase';
import { useUser } from '@/firebase/auth/use-user';
import { errorEmitter } from '@/firebase/error-emitter';
import { FirestorePermissionError } from '@/firebase/errors';
import { useToast } from '@/hooks/use-toast';
import {
  getPlanBySlugOrName,
  SUBSCRIPTION_PLANS,
  type SubscriptionPlanDefinition,
} from '@/lib/subscription-plans';
import {
  triggerPremiumThemePreview,
  triggerSubscriptionActivationCeremony,
  type PremiumThemeTier,
} from '@/lib/premium-themes';
import { cn } from '@/lib/utils';

function PricingContent() {
  const { user, loading: userLoading } = useUser();
  const firestore = useFirestore();
  const { toast } = useToast();
  const searchParams = useSearchParams();

  const [selectedPlan, setSelectedPlan] = useState<SubscriptionPlanDefinition | null>(null);
  const [isRedeemSubKeyDialogOpen, setIsRedeemSubKeyDialogOpen] = useState(false);
  const [subscriptionKey, setSubscriptionKey] = useState('');
  const [isRedeeming, setIsRedeeming] = useState(false);

  // Support direct deep-links from Purchase Status tracker (?plan=3-days&key=SNK-XXXX-XXXX)
  useEffect(() => {
    const keyParam = searchParams.get('key');
    const planParam = searchParams.get('plan');
    if (keyParam && planParam) {
      const matched = getPlanBySlugOrName(planParam);
      setSelectedPlan(matched);
      setSubscriptionKey(keyParam.trim().toUpperCase());
      setIsRedeemSubKeyDialogOpen(true);
    }
  }, [searchParams]);

  const handleOpenRedeemDialog = (plan: SubscriptionPlanDefinition) => {
    setSelectedPlan(plan);
    setIsRedeemSubKeyDialogOpen(true);
  };

  useEffect(() => {
    if (!isRedeemSubKeyDialogOpen) {
      const timer = setTimeout(() => {
        setSelectedPlan(null);
        setSubscriptionKey('');
        setIsRedeeming(false);
      }, 250);
      return () => clearTimeout(timer);
    }
  }, [isRedeemSubKeyDialogOpen]);

  const handleRedeemSubscriptionKey = async () => {
    if (!user || !firestore || !selectedPlan || !subscriptionKey.trim()) {
      toast({ variant: 'destructive', title: 'Please enter a valid subscription key.' });
      return;
    }

    setIsRedeeming(true);
    const key = subscriptionKey.trim().toUpperCase();

    try {
      await enableNetwork(firestore);
      const keyDocRef = doc(firestore, 'subscription_keys', key);
      const keyDocSnap = await getDoc(keyDocRef);

      if (!keyDocSnap.exists()) {
        toast({
          variant: 'destructive',
          title: 'Invalid Key',
          description: 'This subscription key does not exist.',
        });
        setIsRedeeming(false);
        return;
      }

      const keyData = keyDocSnap.data();

      if (keyData.planName !== selectedPlan.name) {
        toast({
          variant: 'destructive',
          title: 'Plan Mismatch',
          description: `This key is for "${keyData.planName}", not "${selectedPlan.name}".`,
        });
        setIsRedeeming(false);
        return;
      }
      if (keyData.status !== 'active') {
        toast({
          variant: 'destructive',
          title: 'Key Not Active',
          description: `This key has already been ${keyData.status}.`,
        });
        setIsRedeeming(false);
        return;
      }

      const userDocRef = doc(firestore, 'users', user.uid);
      const now = new Date();
      const batch = writeBatch(firestore);
      let userUpdateData: Record<string, any> = {};

      if (selectedPlan.name === 'Book Now Pass') {
        const currentBookNowExpiry = user.profile?.bookNowExpires?.toDate();
        const bookNowStart =
          currentBookNowExpiry &&
          currentBookNowExpiry > now &&
          user.profile?.status !== 'frozen'
            ? currentBookNowExpiry
            : now;
        const bookNowExpiryDate = addDays(bookNowStart, selectedPlan.durationDays);

        const hasActiveFullPlan =
          user.profile?.subscriptionPlan &&
          ['Daily Pass', '3 Days', '1 Week Plan'].includes(user.profile.subscriptionPlan) &&
          user.profile.subscriptionExpires &&
          user.profile.subscriptionExpires.toDate() > now;

        if (hasActiveFullPlan) {
          userUpdateData = {
            bookNowExpires: FirebaseTimestamp.fromDate(bookNowExpiryDate),
          };
        } else {
          userUpdateData = {
            subscriptionPlan: 'Book Now Pass',
            subscriptionExpires: FirebaseTimestamp.fromDate(bookNowExpiryDate),
            bookNowExpires: FirebaseTimestamp.fromDate(bookNowExpiryDate),
          };
        }
      } else {
        const currentExpiry = user.profile?.subscriptionExpires?.toDate();
        const isCurrentFull =
          user.profile?.subscriptionPlan &&
          ['Daily Pass', '3 Days', '1 Week Plan'].includes(user.profile.subscriptionPlan);
        const startDate =
          isCurrentFull &&
          currentExpiry &&
          currentExpiry > now &&
          user.profile?.status !== 'frozen'
            ? currentExpiry
            : now;
        const expirationDate = addDays(startDate, selectedPlan.durationDays);

        userUpdateData = {
          subscriptionPlan: selectedPlan.name,
          subscriptionExpires: FirebaseTimestamp.fromDate(expirationDate),
        };
      }

      batch.update(userDocRef, userUpdateData);

      const keyUpdateData = {
        status: 'used',
        usedByUid: user.uid,
        usedByName: user.profile?.name || user.email || 'Student',
      };
      batch.update(keyDocSnap.ref, keyUpdateData);

      await batch.commit().catch((serverError) => {
        const permissionError = new FirestorePermissionError({
          path: `batch write (user: ${userDocRef.path}, key: ${keyDocSnap.ref.path})`,
          operation: 'update',
          requestResourceData: { user: userUpdateData, key: keyUpdateData },
        });
        errorEmitter.emit('permission-error', permissionError);
        throw serverError;
      });

      setIsRedeemSubKeyDialogOpen(false);

      // Launch the tier-specific cinematic activation & full-app theme conversion ceremony
      const activatedTier: PremiumThemeTier | null =
        selectedPlan.name === 'Daily Pass'
          ? 'daily'
          : selectedPlan.name === '3 Days'
          ? 'three-days'
          : selectedPlan.name === '1 Week Plan'
          ? 'one-week'
          : null;
      if (activatedTier) {
        triggerSubscriptionActivationCeremony(activatedTier);
      }
    } catch (error) {
      console.error('Failed to redeem key:', error);
      toast({
        variant: 'destructive',
        title: 'Activation Failed',
        description:
          'The key may be invalid, expired, or already used. Please double-check the key and try again.',
      });
    } finally {
      setIsRedeeming(false);
    }
  };

  const now = new Date();

  return (
    <div className="relative isolate overflow-hidden">
      <div
        className="pointer-events-none absolute inset-x-0 -top-36 -z-10 flex justify-center overflow-hidden blur-3xl"
        aria-hidden="true"
      >
        <div className="h-72 w-[48rem] rounded-full bg-gradient-to-tr from-primary/20 via-fuchsia-500/15 to-amber-400/20" />
      </div>

      <div className="container mx-auto min-h-[80vh] max-w-7xl px-4 py-12 animate-in fade-in-0 duration-500">
        <header className="mx-auto max-w-3xl text-center">
          <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            Transparent INR Pricing · Instant UPI Purchase or Key Redemption
          </p>
          <h1 className="mt-2 font-headline text-3xl font-bold tracking-tight text-balance sm:text-4xl">
            Premium Plans &amp; Book Now Pass
          </h1>
          <p className="mt-3 text-base text-muted-foreground leading-relaxed">
            Purchase any plan in Indian Rupees via our UPI QR scanner, redeem a subscription key,
            or watch reward videos to earn coins and activate plans for free.
          </p>
          <div className="mt-5 flex justify-center">
            <Button asChild variant="outline" className="gap-2 border-amber-500/40 bg-amber-500/5 hover:bg-amber-500/10">
              <Link href="/watch-earn">
                <Coins className="h-4 w-4 text-amber-500" />
                <span>Watch Videos &amp; Redeem Subscription Cards with Coins</span>
              </Link>
            </Button>
          </div>
        </header>

        <main className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-4 items-stretch">
          {SUBSCRIPTION_PLANS.map((plan) => {
            const hasSubscription =
              user?.profile?.subscriptionPlan &&
              user?.profile?.subscriptionExpires &&
              user.profile.subscriptionExpires.toDate() > now &&
              user.profile.status !== 'frozen';
            const hasBookNowPass =
              user?.profile?.bookNowExpires &&
              user.profile.bookNowExpires.toDate() > now &&
              user.profile.status !== 'frozen';
            const isSubscribedToThisPlan =
              plan.name === 'Book Now Pass'
                ? Boolean(
                    hasBookNowPass ||
                      (hasSubscription && user?.profile?.subscriptionPlan === 'Book Now Pass')
                  )
                : Boolean(hasSubscription && user?.profile?.subscriptionPlan === plan.name);

            return (
              <Card
                key={plan.name}
                className={cn(
                  'relative flex flex-col transition-transform duration-200 hover:-translate-y-1',
                  plan.cardSurfaceClass,
                  isSubscribedToThisPlan && !plan.isGolden ? 'ring-2 ring-primary/40' : ''
                )}
              >
                <CardHeader className="space-y-3 pb-4">
                  <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    <PremiumPlanBadge planName={plan.name} size="md" />
                    <span className="font-medium whitespace-nowrap">
                      {plan.isGolden
                        ? 'Golden VIP'
                        : plan.isPopular
                        ? 'Most Popular'
                        : plan.isBookNowOnly
                        ? 'Book Now Only'
                        : '24h Full Access'}
                    </span>
                  </div>

                  <CardTitle
                    className={cn(
                      'font-headline text-2xl',
                      plan.isGolden && 'text-amber-600 dark:text-amber-300'
                    )}
                  >
                    {plan.name}
                  </CardTitle>

                  <CardDescription className="min-h-[42px] text-sm leading-relaxed">
                    {plan.description}
                  </CardDescription>

                  <div className="flex items-baseline gap-2 pt-2">
                    <span
                      className={cn(
                        'font-headline text-4xl font-bold tracking-tight tabular-nums',
                        plan.priceTextClass
                      )}
                    >
                      {plan.priceDisplay}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      INR · {plan.period}
                    </span>
                  </div>

                  {!plan.isBookNowOnly && (
                    <div className="space-y-2 border-t border-border/70 pt-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs text-muted-foreground">Header Lockup</span>
                        <div className="flex items-center gap-1.5">
                          <span className="font-logo text-xs font-bold text-foreground">
                            Stay Nest
                          </span>
                          <BrandPremiumTag planName={plan.name} />
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const previewTier: PremiumThemeTier =
                            plan.slug === 'daily-pass'
                              ? 'daily'
                              : plan.slug === '3-days'
                              ? 'three-days'
                              : 'one-week';
                          triggerPremiumThemePreview(previewTier);
                        }}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-border/80 bg-muted/40 px-2.5 py-1.5 text-[11px] font-semibold text-foreground transition hover:border-primary/50 hover:bg-accent"
                      >
                        <Eye className="h-3.5 w-3.5 text-primary" />
                        <span>
                          Preview{' '}
                          {plan.slug === 'daily-pass'
                            ? 'Platinum Sapphire'
                            : plan.slug === '3-days'
                            ? 'Royal Amethyst'
                            : '24K Gold'}{' '}
                          App Theme
                        </span>
                      </button>
                    </div>
                  )}
                </CardHeader>

                <CardContent className="flex-1 space-y-4">
                  <ul className="space-y-2.5 text-sm">
                    {plan.features.map((feature) => (
                      <li key={feature} className="flex items-start gap-2.5">
                        <Check
                          className={cn(
                            'mt-0.5 h-4 w-4 flex-shrink-0',
                            plan.isGolden
                              ? 'text-amber-500'
                              : plan.isBookNowOnly
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : plan.isPopular
                              ? 'text-violet-600 dark:text-fuchsia-400'
                              : 'text-blue-600 dark:text-sky-400'
                          )}
                        />
                        <span className="text-muted-foreground">{feature}</span>
                      </li>
                    ))}
                  </ul>
                </CardContent>

                <CardFooter className="flex flex-col gap-2.5 pt-2">
                  {userLoading ? (
                    <Button className="w-full" disabled variant="secondary">
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Loading...
                    </Button>
                  ) : (
                    <>
                      {isSubscribedToThisPlan && (
                        <div className="flex w-full items-center justify-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          <span>Currently Active on Your Account</span>
                        </div>
                      )}

                      {/* Option 1: Distinct Colored Premium Purchase Button (4 unique colors across all 4 plans) */}
                      <Button
                        asChild
                        className={cn(
                          'w-full h-11 text-sm whitespace-nowrap transition-all duration-200',
                          plan.purchaseButtonClass
                        )}
                      >
                        <Link href={`/purchase?plan=${plan.slug}`}>
                          {plan.isGolden ? (
                            <Crown className="h-4 w-4" />
                          ) : plan.isBookNowOnly ? (
                            <Zap className="h-4 w-4" />
                          ) : plan.isPopular ? (
                            <Star className="h-4 w-4" />
                          ) : (
                            <ShoppingBag className="h-4 w-4" />
                          )}
                          <span>
                            {isSubscribedToThisPlan
                              ? `Extend Plan · ${plan.priceDisplay}`
                              : `Purchase Premium · ${plan.priceDisplay}`}
                          </span>
                        </Link>
                      </Button>

                      {/* Option 2: Redeem Subscription Key Button */}
                      {!user ? (
                        <Button
                          asChild
                          variant="outline"
                          className="w-full h-10 text-sm whitespace-nowrap"
                        >
                          <Link href="/login">
                            <KeyRound className="h-4 w-4" />
                            <span>Login to Redeem Key</span>
                          </Link>
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="outline"
                          className="w-full h-10 text-sm whitespace-nowrap"
                          onClick={() => handleOpenRedeemDialog(plan)}
                        >
                          <KeyRound className="h-4 w-4" />
                          <span>Redeem Key</span>
                        </Button>
                      )}
                    </>
                  )}
                </CardFooter>
              </Card>
            );
          })}
        </main>
      </div>

      {/* Redeem Key Modal */}
      <Dialog open={isRedeemSubKeyDialogOpen} onOpenChange={setIsRedeemSubKeyDialogOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 font-headline text-2xl">
              <KeyRound className="h-6 w-6 text-primary" />
              Redeem: {selectedPlan?.name}
            </DialogTitle>
            <DialogDescription>
              {selectedPlan
                ? `Enter the ${selectedPlan.priceDisplay} (${selectedPlan.period}) subscription key sent to your account or email.`
                : 'Enter the key you received to activate your plan.'}
            </DialogDescription>
          </DialogHeader>
          <div className="py-4 space-y-5">
            <div className="flex items-center justify-center gap-3">
              {selectedPlan && <PremiumPlanBadge planName={selectedPlan.name} size="md" />}
              {selectedPlan && (
                <span className="font-mono text-lg font-bold tabular-nums text-foreground">
                  {selectedPlan.priceDisplay}
                </span>
              )}
            </div>
            <div className="relative">
              <KeyRound className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
              <Input
                id="subscription-key"
                placeholder="e.g. VIP-AB12-CD34"
                value={subscriptionKey}
                onChange={(e) => setSubscriptionKey(e.target.value)}
                className="uppercase font-mono tracking-widest pl-10 text-center text-lg h-12"
              />
            </div>
            <Button
              onClick={handleRedeemSubscriptionKey}
              className={cn(
                'w-full text-base h-11',
                selectedPlan?.purchaseButtonClass || ''
              )}
              disabled={isRedeeming || !subscriptionKey.trim()}
            >
              {isRedeeming ? (
                <Loader2 className="mr-2 h-5 w-5 animate-spin" />
              ) : (
                <Crown className="mr-2 h-5 w-5" />
              )}
              Redeem &amp; Activate Plan
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function PricingPage() {
  return (
    <Suspense
      fallback={
        <div className="container mx-auto flex min-h-[70vh] items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      }
    >
      <PricingContent />
    </Suspense>
  );
}
