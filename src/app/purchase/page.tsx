'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  addDoc,
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ImagePlus,
  KeyRound,
  Loader2,
  Mail,
  QrCode,
  Send,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PremiumPlanBadge } from '@/components/premium-badge';
import { useFirestore } from '@/firebase';
import { useUser } from '@/firebase/auth/use-user';
import { useToast } from '@/hooks/use-toast';
import {
  compressImageToDataUrl,
  getPlanBySlugOrName,
  SUBSCRIPTION_PLANS,
  type SubscriptionPlanDefinition,
} from '@/lib/subscription-plans';
import type { PaymentScannerConfig, SubscriptionPurchaseRequest } from '@/lib/types';
import { cn } from '@/lib/utils';

function PurchasePageContent() {
  const { user, loading: userLoading } = useUser();
  const firestore = useFirestore();
  const { toast } = useToast();
  const router = useRouter();
  const searchParams = useSearchParams();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const initialPlan = getPlanBySlugOrName(searchParams.get('plan'));
  const [selectedPlan, setSelectedPlan] = useState<SubscriptionPlanDefinition>(initialPlan);

  // Payment QR scanner config from Developer Dashboard
  const [scannerConfig, setScannerConfig] = useState<PaymentScannerConfig | null>(null);
  const [scannerLoading, setScannerLoading] = useState<boolean>(true);
  const [copiedUpi, setCopiedUpi] = useState<boolean>(false);

  // Buyer form state
  const [buyerName, setBuyerName] = useState<string>('');
  const [buyerEmail, setBuyerEmail] = useState<string>('');
  const [transactionNote, setTransactionNote] = useState<string>('');
  const [receiptDataUrl, setReceiptDataUrl] = useState<string>('');
  const [receiptFileName, setReceiptFileName] = useState<string>('');
  const [isCompressingReceipt, setIsCompressingReceipt] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Live user payment submissions
  const [myRequests, setMyRequests] = useState<SubscriptionPurchaseRequest[]>([]);
  const [requestsLoading, setRequestsLoading] = useState<boolean>(true);
  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);

  // Keep selected plan synced if URL query changes
  useEffect(() => {
    const planParam = searchParams.get('plan');
    if (planParam) {
      setSelectedPlan(getPlanBySlugOrName(planParam));
    }
  }, [searchParams]);

  // Pre-fill Name and Email from logged-in account
  useEffect(() => {
    if (!user) return;
    setBuyerName((prev) => prev || user.profile?.name || user.displayName || '');
    setBuyerEmail((prev) => prev || user.profile?.email || user.email || '');
  }, [user]);

  // Subscribe live to Developer's UPI QR Scanner configuration
  useEffect(() => {
    if (!firestore) return;
    setScannerLoading(true);
    const unsub = onSnapshot(
      doc(firestore, 'app_settings', 'payment_config'),
      (snap) => {
        if (snap.exists()) {
          setScannerConfig(snap.data() as PaymentScannerConfig);
        } else {
          setScannerConfig(null);
        }
        setScannerLoading(false);
      },
      (err) => {
        console.error('Could not load UPI payment scanner:', err);
        setScannerLoading(false);
      }
    );
    return () => unsub();
  }, [firestore]);

  // Subscribe live to the signed-in user's own purchase requests (sorted client-side to avoid composite index dependency)
  useEffect(() => {
    if (!firestore || !user?.uid) {
      setMyRequests([]);
      setRequestsLoading(false);
      return;
    }

    setRequestsLoading(true);
    const q = query(
      collection(firestore, 'subscription_purchase_requests'),
      where('userId', '==', user.uid),
      limit(20)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows: SubscriptionPurchaseRequest[] = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<SubscriptionPurchaseRequest, 'id'>),
          }))
          .sort((a, b) => {
            const aMs = a.createdAt?.toMillis ? a.createdAt.toMillis() : Date.now();
            const bMs = b.createdAt?.toMillis ? b.createdAt.toMillis() : Date.now();
            return bMs - aMs;
          })
          .slice(0, 10);
        setMyRequests(rows);
        setRequestsLoading(false);
      },
      (err) => {
        console.error('Failed to load your subscription purchase requests:', err);
        setRequestsLoading(false);
      }
    );

    return () => unsub();
  }, [firestore, user?.uid]);

  const handleSelectPlan = (plan: SubscriptionPlanDefinition) => {
    setSelectedPlan(plan);
    router.replace(`/purchase?plan=${plan.slug}`, { scroll: false });
  };

  const handleCopyUpi = async () => {
    if (!scannerConfig?.upiId) return;
    try {
      await navigator.clipboard.writeText(scannerConfig.upiId);
      setCopiedUpi(true);
      toast({ title: 'UPI ID copied', description: scannerConfig.upiId });
      window.setTimeout(() => setCopiedUpi(false), 2000);
    } catch {
      toast({ variant: 'destructive', title: 'Could not copy UPI ID' });
    }
  };

  const handleCopyKey = async (key: string, requestId: string) => {
    try {
      await navigator.clipboard.writeText(key);
      setCopiedKeyId(requestId);
      toast({ title: 'Subscription key copied!', description: key });
      window.setTimeout(() => setCopiedKeyId(null), 2000);
    } catch {
      toast({ variant: 'destructive', title: 'Could not copy key' });
    }
  };

  const handleReceiptSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsCompressingReceipt(true);
    try {
      const compressed = await compressImageToDataUrl(file, {
        maxDimension: 960,
        maxDataUrlChars: 340_000,
      });
      setReceiptDataUrl(compressed);
      setReceiptFileName(file.name);
      toast({
        title: 'Receipt ready',
        description: 'Screenshot attached and optimized for developer verification.',
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Upload Error',
        description: err?.message || 'Could not process the selected screenshot.',
      });
    } finally {
      setIsCompressingReceipt(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleSubmitPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !firestore) {
      toast({
        variant: 'destructive',
        title: 'Sign in required',
        description: 'Please log in before submitting your payment receipt.',
      });
      return;
    }

    const trimmedName = buyerName.trim();
    const trimmedEmail = buyerEmail.trim().toLowerCase();
    const emailRegex = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

    if (trimmedName.length < 2) {
      toast({
        variant: 'destructive',
        title: 'Name required',
        description: 'Please enter your full name.',
      });
      return;
    }

    if (!emailRegex.test(trimmedEmail)) {
      toast({
        variant: 'destructive',
        title: 'Valid email required',
        description: 'Please enter a valid email address so we can deliver your key.',
      });
      return;
    }

    if (!receiptDataUrl) {
      toast({
        variant: 'destructive',
        title: 'Payment screenshot required',
        description: 'Please upload the screenshot of your UPI payment receipt from your gallery.',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        userId: user.uid,
        userName: trimmedName.slice(0, 100),
        userEmail: trimmedEmail.slice(0, 160),
        planName: selectedPlan.name,
        amountInr: selectedPlan.amountInr,
        durationDays: selectedPlan.durationDays,
        receiptImageDataUrl: receiptDataUrl,
        status: 'pending',
        generatedKey: null,
        keySentToAccount: false,
        keySentToEmail: false,
        activatedDirectly: false,
        processedBy: null,
        processedAt: null,
        createdAt: serverTimestamp(),
      };

      const cleanedNote = transactionNote.trim().slice(0, 120);
      if (cleanedNote) {
        payload.transactionNote = cleanedNote;
      }

      await addDoc(collection(firestore, 'subscription_purchase_requests'), payload);

      toast({
        title: 'Payment Receipt Submitted!',
        description: `Your ${selectedPlan.name} (${selectedPlan.priceDisplay}) proof was sent to the developer for verification.`,
      });

      setReceiptDataUrl('');
      setReceiptFileName('');
      setTransactionNote('');
    } catch (err: any) {
      console.error('Failed to submit subscription purchase request:', err);
      toast({
        variant: 'destructive',
        title: 'Submission Failed',
        description:
          err?.message || 'Could not submit your payment proof. Please try again.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-6xl overflow-x-hidden px-3.5 py-6 sm:px-6 sm:py-10 animate-in fade-in-0 duration-500">
      {/* Top breadcrumb & return link — stacks cleanly on mobile */}
      <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-end sm:justify-between sm:pb-5">
        <div className="min-w-0">
          <Link
            href="/pricing"
            className="inline-flex min-h-[36px] items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" />
            <span>Back to Pricing Plans</span>
          </Link>
          <h1 className="mt-1 font-headline text-2xl font-bold tracking-tight text-balance sm:text-3xl">
            Purchase Subscription via UPI
          </h1>
          <p className="mt-1 text-sm text-muted-foreground leading-relaxed">
            Scan the official Stay Nest Kolkata QR code, upload your payment receipt screenshot, and
            receive your key or direct activation.
          </p>
        </div>

        <Button
          asChild
          variant="outline"
          className="h-11 w-full sm:h-10 sm:w-auto sm:shrink-0"
        >
          <Link href="/pricing">
            <KeyRound className="h-4 w-4 shrink-0" />
            <span>Already Have a Key? Redeem</span>
          </Link>
        </Button>
      </div>

      {/* 4-Plan Interactive Segmented Selector — thumb-friendly 2x2 on mobile, 4-col on desktop */}
      <div className="mt-5 sm:mt-6">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Select Subscription Tier
        </p>
        <div className="grid grid-cols-2 gap-2 sm:gap-2.5 lg:grid-cols-4">
          {SUBSCRIPTION_PLANS.map((plan) => {
            const isSelected = plan.slug === selectedPlan.slug;
            return (
              <button
                key={plan.slug}
                type="button"
                onClick={() => handleSelectPlan(plan)}
                className={cn(
                  'flex min-h-[66px] min-w-0 flex-col justify-center rounded-lg border px-3 py-2.5 text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-4 sm:py-3',
                  isSelected
                    ? 'border-primary bg-primary/5 ring-1 ring-primary/40'
                    : 'border-border bg-card hover:bg-muted/50'
                )}
              >
                <div className="flex w-full items-center justify-between gap-1.5">
                  <span className="truncate font-headline text-xs font-semibold text-foreground sm:text-sm">
                    {plan.name}
                  </span>
                  <span
                    className={cn(
                      'shrink-0 font-mono text-sm font-bold tabular-nums sm:text-base',
                      plan.priceTextClass
                    )}
                  >
                    {plan.priceDisplay}
                  </span>
                </div>
                <span className="mt-0.5 truncate text-[11px] text-muted-foreground sm:text-xs">
                  {plan.period}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main 2-Column Checkout Grid — single column on mobile, balanced 12-col split on desktop */}
      <div className="mt-6 grid grid-cols-1 gap-5 sm:mt-8 sm:gap-6 lg:grid-cols-12 items-stretch">
        {/* Left Column: UPI QR Scanner & Plan Summary */}
        <Card className="lg:col-span-5 flex flex-col border-border overflow-hidden">
          <CardHeader className="border-b border-border/70 p-4 sm:p-6 sm:pb-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <PremiumPlanBadge planName={selectedPlan.name} size="md" />
              <span
                className={cn(
                  'font-headline text-2xl font-bold tabular-nums sm:text-3xl',
                  selectedPlan.priceTextClass
                )}
              >
                {selectedPlan.priceDisplay}
              </span>
            </div>
            <CardTitle className="pt-2 font-headline text-lg sm:text-xl">
              Step 1: Scan &amp; Pay {selectedPlan.priceDisplay}
            </CardTitle>
            <CardDescription className="text-xs sm:text-sm">
              Pay exactly <strong className="text-foreground">{selectedPlan.priceDisplay}</strong>{' '}
              ({selectedPlan.period}) using PhonePe, Google Pay, Paytm, or any UPI app.
            </CardDescription>
          </CardHeader>

          <CardContent className="flex flex-1 flex-col items-center justify-center gap-4 p-4 pt-5 sm:p-6">
            {scannerLoading ? (
              <div className="flex h-56 w-56 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-muted/40 sm:h-64 sm:w-64">
                <Loader2 className="h-7 w-7 animate-spin text-muted-foreground" />
                <span className="text-xs text-muted-foreground">Loading UPI Scanner...</span>
              </div>
            ) : scannerConfig?.scannerImageDataUrl ? (
              <div className="w-full max-w-[240px] space-y-3 text-center sm:max-w-[280px]">
                <div className="overflow-hidden rounded-xl border border-border bg-white p-2.5 shadow-sm sm:p-3">
                  <img
                    src={scannerConfig.scannerImageDataUrl}
                    alt="Official Stay Nest Kolkata UPI Payment QR Scanner"
                    referrerPolicy="no-referrer"
                    className="mx-auto max-h-60 w-full object-contain sm:max-h-72"
                  />
                </div>

                {scannerConfig.merchantName && (
                  <p className="text-sm font-semibold text-foreground break-words">
                    {scannerConfig.merchantName}
                  </p>
                )}

                {scannerConfig.upiId && (
                  <div className="flex min-w-0 items-center justify-between gap-2 rounded-md border border-border bg-muted/50 px-3 py-2 text-xs">
                    <span className="truncate font-mono text-foreground">
                      {scannerConfig.upiId}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyUpi}
                      className="inline-flex min-h-[32px] shrink-0 items-center gap-1 font-medium text-primary hover:underline"
                    >
                      {copiedUpi ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                )}

                {scannerConfig.instructions && (
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {scannerConfig.instructions}
                  </p>
                )}
              </div>
            ) : (
              <div className="flex w-full flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border bg-muted/30 px-4 py-8 text-center sm:px-6 sm:py-10">
                <QrCode className="h-10 w-10 text-muted-foreground" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-foreground">
                    Payment Scanner Not Uploaded Yet
                  </p>
                  <p className="text-xs text-muted-foreground">
                    The developer has not uploaded a UPI QR scanner image yet. Please check back
                    shortly or redeem a key on the Pricing page.
                  </p>
                </div>
              </div>
            )}

            <div className="mt-auto w-full border-t border-border/70 pt-3.5 text-xs text-muted-foreground space-y-1">
              <p className="font-medium text-foreground">Included in {selectedPlan.name}:</p>
              <p className="leading-relaxed">{selectedPlan.features.join(' · ')}</p>
            </div>
          </CardContent>
        </Card>

        {/* Right Column: Upload Screenshot + Name + Email Form */}
        <Card className="lg:col-span-7 flex flex-col border-border overflow-hidden">
          <CardHeader className="border-b border-border/70 p-4 sm:p-6 sm:pb-4">
            <CardTitle className="font-headline text-lg sm:text-xl">
              Step 2: Upload Payment Receipt &amp; Details
            </CardTitle>
            <CardDescription className="text-xs sm:text-sm">
              After completing your {selectedPlan.priceDisplay} payment, upload the receipt
              screenshot from your device gallery and send it to the developer.
            </CardDescription>
          </CardHeader>

          <CardContent className="flex-1 p-4 pt-5 sm:p-6">
            {userLoading ? (
              <div className="flex min-h-[220px] items-center justify-center">
                <Loader2 className="h-6 w-6 animate-spin text-primary" />
              </div>
            ) : !user ? (
              <div className="flex min-h-[240px] flex-col items-center justify-center gap-4 rounded-lg border border-dashed border-border bg-muted/30 p-6 text-center sm:p-8">
                <ShieldCheck className="h-10 w-10 text-primary" />
                <div className="max-w-md space-y-1.5">
                  <h2 className="font-headline text-lg font-semibold">Sign in to Submit Receipt</h2>
                  <p className="text-sm text-muted-foreground">
                    Log in to your Stay Nest Kolkata account so the developer can deliver your
                    subscription key or activate your {selectedPlan.name} directly on your profile.
                  </p>
                </div>
                <Button asChild className={cn('h-11 w-full sm:w-auto px-6', selectedPlan.purchaseButtonClass)}>
                  <Link href="/login">Sign in to Continue</Link>
                </Button>
              </div>
            ) : (
              <form onSubmit={handleSubmitPurchase} className="space-y-4 sm:space-y-5">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="buyer-name">Your Full Name</Label>
                    <Input
                      id="buyer-name"
                      value={buyerName}
                      onChange={(e) => setBuyerName(e.target.value)}
                      placeholder="Enter your name"
                      maxLength={100}
                      className="h-11 text-base sm:text-sm"
                      required
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="buyer-email">Email Address</Label>
                    <Input
                      id="buyer-email"
                      type="email"
                      value={buyerEmail}
                      onChange={(e) => setBuyerEmail(e.target.value)}
                      placeholder="you@example.com"
                      maxLength={160}
                      className="h-11 text-base sm:text-sm"
                      required
                    />
                  </div>
                </div>

                {/* Device Gallery Screenshot Uploader */}
                <div className="space-y-2">
                  <Label htmlFor="receipt-upload">Payment Receipt Screenshot (from Gallery)</Label>
                  <input
                    ref={fileInputRef}
                    id="receipt-upload"
                    type="file"
                    accept="image/*"
                    onChange={handleReceiptSelect}
                    className="hidden"
                  />

                  {receiptDataUrl ? (
                    <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/30 p-3 sm:flex-row sm:items-center">
                      <img
                        src={receiptDataUrl}
                        alt="Uploaded payment receipt preview"
                        referrerPolicy="no-referrer"
                        className="h-36 w-full shrink-0 rounded-md border border-border bg-white object-contain sm:h-28 sm:w-28 sm:object-cover"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="truncate text-sm font-semibold text-foreground">
                          {receiptFileName || 'Payment screenshot attached'}
                        </p>
                        <p className="text-xs text-emerald-600 dark:text-emerald-400">
                          Ready for developer verification
                        </p>
                        <div className="flex flex-wrap items-center gap-2 pt-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-10 flex-1 sm:h-9 sm:flex-none"
                            onClick={() => fileInputRef.current?.click()}
                          >
                            <Upload className="h-3.5 w-3.5" />
                            <span>Change Image</span>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-10 text-destructive hover:text-destructive sm:h-9"
                            onClick={() => {
                              setReceiptDataUrl('');
                              setReceiptFileName('');
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Remove</span>
                          </Button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isCompressingReceipt}
                      className="flex w-full flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-border bg-muted/20 px-4 py-7 text-center transition-colors hover:border-primary/60 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-6 sm:py-8"
                    >
                      {isCompressingReceipt ? (
                        <>
                          <Loader2 className="h-7 w-7 animate-spin text-primary" />
                          <span className="text-sm font-medium text-foreground">
                            Optimizing receipt image...
                          </span>
                        </>
                      ) : (
                        <>
                          <ImagePlus className="h-7 w-7 text-muted-foreground" />
                          <span className="text-sm font-semibold text-foreground">
                            Tap to Upload Payment Screenshot
                          </span>
                          <span className="text-xs text-muted-foreground">
                            Select PNG, JPG, or WebP from gallery showing your{' '}
                            {selectedPlan.priceDisplay} payment
                          </span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="utr-note">UPI Reference / UTR Number (Optional)</Label>
                  <Input
                    id="utr-note"
                    value={transactionNote}
                    onChange={(e) => setTransactionNote(e.target.value)}
                    placeholder="e.g. UTR 412345678901 or Google Pay note"
                    maxLength={120}
                    className="h-11 text-base sm:text-sm"
                  />
                </div>

                <Button
                  type="submit"
                  disabled={isSubmitting || isCompressingReceipt || !receiptDataUrl}
                  className={cn(
                    'min-h-[48px] h-auto w-full px-4 py-3 text-sm whitespace-normal text-center leading-snug',
                    selectedPlan.purchaseButtonClass
                  )}
                >
                  {isSubmitting ? (
                    <Loader2 className="mr-1.5 h-4 w-4 shrink-0 animate-spin" />
                  ) : (
                    <Send className="mr-1.5 h-4 w-4 shrink-0" />
                  )}
                  <span className="sm:hidden">
                    Send Payment Proof · {selectedPlan.priceDisplay}
                  </span>
                  <span className="hidden sm:inline">
                    Send Payment Proof to Developer ({selectedPlan.name} ·{' '}
                    {selectedPlan.priceDisplay})
                  </span>
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Buyer's Real-Time Payment Verification & Delivered Key History */}
      {user && (
        <section className="mt-8 sm:mt-10">
          <div className="border-b border-border pb-3">
            <h2 className="font-headline text-lg font-bold sm:text-xl">
              Your Payment Status &amp; Keys
            </h2>
            <p className="text-xs text-muted-foreground">
              Updates live as soon as the developer verifies your receipt and sends a key or
              activates your plan.
            </p>
          </div>

          {requestsLoading ? (
            <div className="flex items-center justify-center py-10">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : myRequests.length === 0 ? (
            <div className="mt-4 rounded-lg border border-border bg-card p-5 text-center text-sm text-muted-foreground sm:p-6">
              You have not submitted any payment screenshots yet. Once submitted above, your live
              verification status and delivered subscription keys will appear here.
            </div>
          ) : (
            <div className="mt-4 divide-y divide-border rounded-lg border border-border bg-card">
              {myRequests.map((req) => {
                const planMeta = getPlanBySlugOrName(req.planName);
                const submittedAgo = req.createdAt?.toDate
                  ? formatDistanceToNow(req.createdAt.toDate(), { addSuffix: true })
                  : 'Just now';

                return (
                  <div
                    key={req.id}
                    className="flex flex-col gap-3.5 p-3.5 sm:flex-row sm:items-center sm:justify-between sm:p-4"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <img
                        src={req.receiptImageDataUrl}
                        alt={`Receipt for ${req.planName}`}
                        referrerPolicy="no-referrer"
                        className="h-14 w-14 shrink-0 rounded-md border border-border bg-white object-cover"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                          <span className="font-semibold text-foreground">{req.planName}</span>
                          <span aria-hidden="true" className="text-muted-foreground">
                            ·
                          </span>
                          <span className="font-mono font-bold tabular-nums text-foreground">
                            ₹{req.amountInr}
                          </span>
                          <span aria-hidden="true" className="text-muted-foreground">
                            ·
                          </span>
                          <span className="text-xs text-muted-foreground">{submittedAgo}</span>
                        </div>

                        <div className="flex flex-col gap-1 text-xs sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3">
                          {req.status === 'pending' ? (
                            <span className="inline-flex items-center gap-1 font-medium text-amber-600 dark:text-amber-400">
                              <Clock className="h-3.5 w-3.5 shrink-0" />
                              Pending Developer Verification
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                              Verified &amp; Fulfilled
                            </span>
                          )}

                          {req.activatedDirectly && (
                            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                              Activated directly on your account
                            </span>
                          )}

                          {req.keySentToEmail && (
                            <span className="inline-flex items-center gap-1 break-all text-sky-600 dark:text-sky-400">
                              <Mail className="h-3.5 w-3.5 shrink-0" />
                              Key emailed to {req.userEmail}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* If developer sent a key to account, show clean mobile-friendly key block */}
                    {req.keySentToAccount && req.generatedKey && (
                      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:shrink-0">
                        <code className="w-full rounded-md border border-border bg-muted px-3 py-2 text-center font-mono text-xs font-bold tracking-wider text-foreground sm:w-auto sm:py-1.5">
                          {req.generatedKey}
                        </code>
                        <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-10 sm:h-9"
                            onClick={() => handleCopyKey(req.generatedKey!, req.id)}
                          >
                            {copiedKeyId === req.id ? (
                              <Check className="h-3.5 w-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                            <span>{copiedKeyId === req.id ? 'Copied' : 'Copy'}</span>
                          </Button>
                          <Button
                            asChild
                            size="sm"
                            className={cn(planMeta.purchaseButtonClass, 'h-10 sm:h-9')}
                          >
                            <Link
                              href={`/pricing?plan=${planMeta.slug}&key=${encodeURIComponent(
                                req.generatedKey
                              )}`}
                            >
                              <KeyRound className="h-3.5 w-3.5" />
                              <span>Redeem</span>
                            </Link>
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

export default function PurchasePage() {
  return (
    <Suspense
      fallback={
        <div className="container mx-auto flex min-h-[70vh] items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      }
    >
      <PurchasePageContent />
    </Suspense>
  );
}
