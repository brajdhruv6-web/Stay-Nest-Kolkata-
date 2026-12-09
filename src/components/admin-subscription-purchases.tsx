'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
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
  writeBatch,
} from 'firebase/firestore';
import { addDays, addHours, format } from 'date-fns';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  Eye,
  ImagePlus,
  KeyRound,
  Loader2,
  Mail,
  QrCode,
  Save,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  Upload,
  Zap,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth, useFirestore } from '@/firebase';
import { useUser } from '@/firebase/auth/use-user';
import { useToast } from '@/hooks/use-toast';
import { sendRealEmailNotifications } from '@/lib/email-notifications';
import {
  connectGmailWithPermission,
  getGmailAccessToken,
  getGmailSession,
  subscribeGmailSession,
} from '@/lib/gmail-auth';
import {
  compressImageToDataUrl,
  generateSubscriptionKeyCode,
  getPlanBySlugOrName,
} from '@/lib/subscription-plans';
import type {
  PaymentScannerConfig,
  SubscriptionPurchaseRequest,
  UserProfile,
} from '@/lib/types';
import { cn } from '@/lib/utils';

type FilterTab = 'pending' | 'fulfilled' | 'all';

export function AdminSubscriptionPurchases() {
  const { user } = useUser();
  const firestore = useFirestore();
  const auth = useAuth();
  const { toast } = useToast();
  const qrFileInputRef = useRef<HTMLInputElement | null>(null);

  // Payment QR Scanner form state
  const [scannerImageDataUrl, setScannerImageDataUrl] = useState<string>('');
  const [upiId, setUpiId] = useState<string>('');
  const [merchantName, setMerchantName] = useState<string>('Stay Nest Kolkata');
  const [instructions, setInstructions] = useState<string>(
    'Scan and pay the exact plan amount, then upload your payment receipt screenshot.'
  );
  const [isLoadingScanner, setIsLoadingScanner] = useState<boolean>(true);
  const [isCompressingQr, setIsCompressingQr] = useState<boolean>(false);
  const [isSavingScanner, setIsSavingScanner] = useState<boolean>(false);

  // Incoming payment requests queue
  const [requests, setRequests] = useState<SubscriptionPurchaseRequest[]>([]);
  const [isLoadingRequests, setIsLoadingRequests] = useState<boolean>(true);
  const [filterTab, setFilterTab] = useState<FilterTab>('pending');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Receipt full-screen viewer modal
  const [viewingReceipt, setViewingReceipt] = useState<SubscriptionPurchaseRequest | null>(null);

  // Per-request action busy tracker
  const [busyAction, setBusyAction] = useState<{
    id: string;
    type: 'account' | 'email' | 'direct';
  } | null>(null);

  // Email confirmation modal (mandatory user confirmation before sending via Gmail Workspace)
  const [emailConfirmRequest, setEmailConfirmRequest] =
    useState<SubscriptionPurchaseRequest | null>(null);
  const [isConnectingGmail, setIsConnectingGmail] = useState<boolean>(false);
  const [gmailConnectedEmail, setGmailConnectedEmail] = useState<string | null>(null);
  const [smtpVerified, setSmtpVerified] = useState<boolean>(false);
  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);

  // Load & subscribe to current Gmail session & SMTP health
  useEffect(() => {
    const syncGmail = () => {
      const session = getGmailSession();
      if (getGmailAccessToken()) {
        setGmailConnectedEmail(session.email || 'Connected Gmail');
      } else {
        setGmailConnectedEmail(null);
      }
    };
    syncGmail();
    const unsubGmail = subscribeGmailSession(syncGmail);

    fetch('/api/notifications/send-email', { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => {
        setSmtpVerified(Boolean(data?.smtpVerified));
      })
      .catch(() => {
        // ignore network hiccup
      });

    return () => {
      unsubGmail();
    };
  }, []);

  // Live listen to Payment Scanner Config
  useEffect(() => {
    if (!firestore) return;
    setIsLoadingScanner(true);
    const unsub = onSnapshot(
      doc(firestore, 'app_settings', 'payment_config'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as Partial<PaymentScannerConfig>;
          setScannerImageDataUrl(data.scannerImageDataUrl || '');
          setUpiId(data.upiId || '');
          setMerchantName(data.merchantName || 'Stay Nest Kolkata');
          setInstructions(
            data.instructions ||
              'Scan and pay the exact plan amount, then upload your payment receipt screenshot.'
          );
        }
        setIsLoadingScanner(false);
      },
      (err) => {
        console.error('Failed to load payment scanner config:', err);
        setIsLoadingScanner(false);
      }
    );
    return () => unsub();
  }, [firestore]);

  // Live listen to Subscription Purchase Requests (bounded to 50 most recent)
  useEffect(() => {
    if (!firestore || user?.profile?.role !== 'developer') return;
    setIsLoadingRequests(true);
    const q = query(
      collection(firestore, 'subscription_purchase_requests'),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items: SubscriptionPurchaseRequest[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<SubscriptionPurchaseRequest, 'id'>),
        }));
        setRequests(items);
        setIsLoadingRequests(false);
      },
      (err) => {
        console.error('Failed to load subscription purchase requests:', err);
        setIsLoadingRequests(false);
      }
    );
    return () => unsub();
  }, [firestore, user?.profile?.role]);

  const stats = useMemo(() => {
    let pendingCount = 0;
    let fulfilledCount = 0;
    let verifiedRevenueInr = 0;
    for (const r of requests) {
      if (r.status === 'fulfilled') {
        fulfilledCount += 1;
        verifiedRevenueInr += Number(r.amountInr || 0);
      } else {
        pendingCount += 1;
      }
    }
    return { pendingCount, fulfilledCount, verifiedRevenueInr };
  }, [requests]);

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return requests.filter((req) => {
      if (filterTab === 'pending' && req.status !== 'pending') return false;
      if (filterTab === 'fulfilled' && req.status !== 'fulfilled') return false;
      if (!q) return true;
      return (
        req.userName.toLowerCase().includes(q) ||
        req.userEmail.toLowerCase().includes(q) ||
        req.planName.toLowerCase().includes(q) ||
        (req.transactionNote || '').toLowerCase().includes(q) ||
        (req.generatedKey || '').toLowerCase().includes(q)
      );
    });
  }, [requests, filterTab, searchQuery]);

  const handleQrFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsCompressingQr(true);
    try {
      const dataUrl = await compressImageToDataUrl(file, {
        maxDimension: 900,
        maxDataUrlChars: 320_000,
      });
      setScannerImageDataUrl(dataUrl);
      toast({
        title: 'QR Scanner Image Ready',
        description: 'Click "Save Payment Scanner" to publish it live to the Purchase page.',
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Invalid Scanner Image',
        description: err?.message || 'Could not process the selected QR code image.',
      });
    } finally {
      setIsCompressingQr(false);
      if (qrFileInputRef.current) qrFileInputRef.current.value = '';
    }
  };

  const handleSavePaymentScanner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firestore) return;

    setIsSavingScanner(true);
    try {
      await setDoc(
        doc(firestore, 'app_settings', 'payment_config'),
        {
          scannerImageDataUrl: scannerImageDataUrl || '',
          upiId: upiId.trim().slice(0, 100),
          merchantName: merchantName.trim().slice(0, 80),
          instructions: instructions.trim().slice(0, 300),
          updatedAt: serverTimestamp(),
          updatedBy: user?.profile?.email || user?.email || 'developer',
        },
        { merge: true }
      );
      toast({
        title: 'Payment Scanner Saved!',
        description: scannerImageDataUrl
          ? 'Your UPI QR scanner image is now live on the user Purchase page.'
          : 'Scanner settings saved (no QR image currently set).',
      });
    } catch (err: any) {
      console.error('Failed to save payment scanner:', err);
      toast({
        variant: 'destructive',
        title: 'Save Failed',
        description: err?.message || 'Could not save payment scanner settings.',
      });
    } finally {
      setIsSavingScanner(false);
    }
  };

  const handleCopyKey = async (key: string, id: string) => {
    try {
      await navigator.clipboard.writeText(key);
      setCopiedKeyId(id);
      toast({ title: 'Key copied', description: key });
      window.setTimeout(() => setCopiedKeyId(null), 1800);
    } catch {
      toast({ variant: 'destructive', title: 'Could not copy key' });
    }
  };

  /**
   * Ensures a single valid active key exists for a purchase request (reusing an active key
   * already generated for the same request so Account + Email deliveries never conflict).
   */
  const ensureActiveKeyForRequest = async (
    req: SubscriptionPurchaseRequest
  ): Promise<string> => {
    if (!firestore) throw new Error('Firestore not initialized.');

    if (req.generatedKey) {
      const existingKeySnap = await getDoc(doc(firestore, 'subscription_keys', req.generatedKey));
      if (existingKeySnap.exists() && existingKeySnap.data()?.status === 'active') {
        return req.generatedKey;
      }
    }

    const newKey = generateSubscriptionKeyCode(req.planName);
    const now = new Date();
    const expiresAt = addHours(now, 24); // Paid keys stay valid for 24 hours

    await setDoc(doc(firestore, 'subscription_keys', newKey), {
      key: newKey,
      planName: req.planName,
      createdAt: serverTimestamp(),
      expiresAt: FirebaseTimestamp.fromDate(expiresAt),
      status: 'active',
    });

    return newKey;
  };

  // Action Button 1: Send Key to User Account (in-app notifications + live purchase tracker)
  const handleSendKeyToAccount = async (req: SubscriptionPurchaseRequest) => {
    if (!firestore || !user) return;
    setBusyAction({ id: req.id, type: 'account' });

    try {
      const keyCode = await ensureActiveKeyForRequest(req);
      const planMeta = getPlanBySlugOrName(req.planName);
      const batch = writeBatch(firestore);

      const notifRef = doc(collection(firestore, 'users', req.userId, 'notifications'));
      batch.set(notifRef, {
        title: `Your ${req.planName} Key Is Ready!`,
        message: `Payment of ₹${req.amountInr} verified! Your subscription key is ${keyCode} (valid 24 hours). Tap to redeem now.`,
        type: 'subscription_key',
        actionUrl: `/pricing?plan=${planMeta.slug}&key=${encodeURIComponent(keyCode)}`,
        read: false,
        createdAt: serverTimestamp(),
      });

      batch.update(doc(firestore, 'subscription_purchase_requests', req.id), {
        generatedKey: keyCode,
        keySentToAccount: true,
        status: 'fulfilled',
        processedBy: user.profile?.email || user.email || 'developer',
        processedAt: serverTimestamp(),
      });

      await batch.commit();

      toast({
        title: 'Key Sent to User Account!',
        description: `Generated key ${keyCode} and delivered it to ${req.userName}'s account inbox.`,
      });
    } catch (err: any) {
      console.error('Send Key to Account failed:', err);
      toast({
        variant: 'destructive',
        title: 'Failed to Send Key to Account',
        description: err?.message || 'Could not deliver key to user account.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  // Connect Gmail OAuth inline inside email confirmation dialog
  const handleConnectGmail = async () => {
    if (!auth) return;
    setIsConnectingGmail(true);
    try {
      const session = await connectGmailWithPermission(auth, firestore);
      setGmailConnectedEmail(session.email || 'Connected Gmail');
      toast({
        title: 'Gmail Connected!',
        description: `Ready to email subscription keys directly via ${session.email || 'Gmail'}.`,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Gmail Connection Cancelled',
        description: err?.message || 'Could not authorize Gmail sending.',
      });
    } finally {
      setIsConnectingGmail(false);
    }
  };

  // Action Button 2: Send Key to User Email (executed after explicit confirmation modal)
  const handleConfirmSendKeyToEmail = async () => {
    if (!firestore || !user || !emailConfirmRequest) return;
    const req = emailConfirmRequest;
    setBusyAction({ id: req.id, type: 'email' });

    try {
      const keyCode = await ensureActiveKeyForRequest(req);
      const planMeta = getPlanBySlugOrName(req.planName);
      const redeemPath = `/pricing?plan=${planMeta.slug}&key=${encodeURIComponent(keyCode)}`;

      const emailResult = await sendRealEmailNotifications(
        {
          type: 'broadcast',
          recipients: [{ email: req.userEmail, name: req.userName }],
          subject: `Your Stay Nest Kolkata ${req.planName} Key: ${keyCode}`,
          categoryLabel: 'Subscription Key Delivery',
          message:
            `Hi ${req.userName},\n\n` +
            `Thank you for your ₹${req.amountInr} payment for ${req.planName} (${planMeta.period}).\n\n` +
            `Your Subscription Key: ${keyCode}\n` +
            `Key Validity: 24 hours from delivery\n\n` +
            `Click the button below or visit Pricing -> Redeem Key to activate your plan immediately.`,
          actionUrl: redeemPath,
          actionLabel: 'Redeem Subscription Key',
        },
        user
      );

      if (!emailResult.ok || emailResult.delivered <= 0) {
        toast({
          variant: 'destructive',
          title: emailResult.needsGmailConnection
            ? 'Connect Gmail to Send Email'
            : 'Email Delivery Failed',
          description:
            emailResult.error ||
            'Please click "Sign in with Google" in the confirmation box to send via Gmail.',
        });
        // Still save the generated key on the request so it isn't orphaned
        await updateDoc(doc(firestore, 'subscription_purchase_requests', req.id), {
          generatedKey: keyCode,
        });
        setBusyAction(null);
        return;
      }

      await updateDoc(doc(firestore, 'subscription_purchase_requests', req.id), {
        generatedKey: keyCode,
        keySentToEmail: true,
        status: 'fulfilled',
        processedBy: user.profile?.email || user.email || 'developer',
        processedAt: serverTimestamp(),
      });

      toast({
        title: 'Key Sent to User Email!',
        description: `Key ${keyCode} was emailed to ${req.userEmail} via ${
          emailResult.mode === 'gmail_api' ? 'Gmail API' : 'Server SMTP'
        }.`,
      });
      setEmailConfirmRequest(null);
    } catch (err: any) {
      console.error('Send Key to Email failed:', err);
      toast({
        variant: 'destructive',
        title: 'Email Send Error',
        description: err?.message || 'Could not send subscription key email.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  // Action Button 3: Directly Activate Premium on User Account
  const handleActivateDirectly = async (req: SubscriptionPurchaseRequest) => {
    if (!firestore || !user) return;
    setBusyAction({ id: req.id, type: 'direct' });

    try {
      const planMeta = getPlanBySlugOrName(req.planName);
      const targetUserRef = doc(firestore, 'users', req.userId);
      const targetUserSnap = await getDoc(targetUserRef);

      if (!targetUserSnap.exists()) {
        toast({
          variant: 'destructive',
          title: 'User Account Not Found',
          description: `Could not locate profile document for ${req.userEmail}.`,
        });
        setBusyAction(null);
        return;
      }

      const targetProfile = targetUserSnap.data() as UserProfile;
      const now = new Date();
      let userUpdateData: Record<string, any> = {};
      let expiryDate: Date;

      if (planMeta.name === 'Book Now Pass') {
        const currentBookNowExpiry = targetProfile.bookNowExpires?.toDate();
        const bookNowStart =
          currentBookNowExpiry &&
          currentBookNowExpiry > now &&
          targetProfile.status !== 'frozen'
            ? currentBookNowExpiry
            : now;
        expiryDate = addDays(bookNowStart, planMeta.durationDays);

        const hasActiveFullPlan =
          targetProfile.subscriptionPlan &&
          ['Daily Pass', '3 Days', '1 Week Plan'].includes(targetProfile.subscriptionPlan) &&
          targetProfile.subscriptionExpires &&
          targetProfile.subscriptionExpires.toDate() > now;

        if (hasActiveFullPlan) {
          userUpdateData = {
            bookNowExpires: FirebaseTimestamp.fromDate(expiryDate),
          };
        } else {
          userUpdateData = {
            subscriptionPlan: 'Book Now Pass',
            subscriptionExpires: FirebaseTimestamp.fromDate(expiryDate),
            bookNowExpires: FirebaseTimestamp.fromDate(expiryDate),
          };
        }
      } else {
        const currentExpiry = targetProfile.subscriptionExpires?.toDate();
        const isCurrentFull =
          targetProfile.subscriptionPlan &&
          ['Daily Pass', '3 Days', '1 Week Plan'].includes(targetProfile.subscriptionPlan);
        const startDate =
          isCurrentFull &&
          currentExpiry &&
          currentExpiry > now &&
          targetProfile.status !== 'frozen'
            ? currentExpiry
            : now;
        expiryDate = addDays(startDate, planMeta.durationDays);

        userUpdateData = {
          subscriptionPlan: planMeta.name,
          subscriptionExpires: FirebaseTimestamp.fromDate(expiryDate),
        };
      }

      const batch = writeBatch(firestore);
      batch.update(targetUserRef, userUpdateData);

      const notifRef = doc(collection(firestore, 'users', req.userId, 'notifications'));
      batch.set(notifRef, {
        title: `${planMeta.name} Activated!`,
        message: `Your ₹${req.amountInr} payment was verified and ${planMeta.name} (${planMeta.period}) has been activated directly on your account until ${format(
          expiryDate,
          'dd MMM yyyy, h:mm a'
        )}.`,
        type: 'subscription_activated',
        actionUrl: '/listings',
        read: false,
        createdAt: serverTimestamp(),
      });

      batch.update(doc(firestore, 'subscription_purchase_requests', req.id), {
        activatedDirectly: true,
        status: 'fulfilled',
        processedBy: user.profile?.email || user.email || 'developer',
        processedAt: serverTimestamp(),
      });

      await batch.commit();

      toast({
        title: 'Premium Activated Directly!',
        description: `${req.userName}'s account now has ${planMeta.name} active until ${format(
          expiryDate,
          'dd MMM yyyy'
        )}.`,
      });
    } catch (err: any) {
      console.error('Direct activation failed:', err);
      toast({
        variant: 'destructive',
        title: 'Direct Activation Failed',
        description: err?.message || 'Could not activate subscription directly on account.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const hasWorkingEmailTransport = Boolean(gmailConnectedEmail || smtpVerified);

  return (
    <section id="subscription-purchases" className="mt-8 space-y-6">
      <Card className="border-border shadow-sm">
        <CardHeader className="border-b border-border/70 pb-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                <QrCode className="h-5 w-5" />
              </div>
              <div>
                <CardTitle className="font-headline text-xl">
                  Subscription Purchases &amp; UPI QR Scanner
                </CardTitle>
                <CardDescription>
                  Upload your payment QR scanner, inspect user payment receipts, and send keys to
                  their account/email or activate premium directly.
                </CardDescription>
              </div>
            </div>

            {/* Clean unboxed tabular stats */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground tabular-nums">
              <span>
                Pending:{' '}
                <strong className="font-mono text-amber-600 dark:text-amber-400">
                  {stats.pendingCount}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Fulfilled:{' '}
                <strong className="font-mono text-emerald-600 dark:text-emerald-400">
                  {stats.fulfilledCount}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Verified Total:{' '}
                <strong className="font-mono text-foreground">₹{stats.verifiedRevenueInr}</strong>
              </span>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-8 pt-6">
          {/* Part 1: UPI QR Scanner Configuration */}
          <form
            onSubmit={handleSavePaymentScanner}
            className="grid grid-cols-1 gap-6 border-b border-border pb-8 lg:grid-cols-12"
          >
            <div className="lg:col-span-4 space-y-3">
              <div>
                <h3 className="font-headline text-sm font-semibold text-foreground">
                  UPI Payment Scanner Image
                </h3>
                <p className="text-xs text-muted-foreground">
                  Displayed on the Purchase page for all 4 INR plans (₹19 / ₹39 / ₹49).
                </p>
              </div>

              <input
                ref={qrFileInputRef}
                type="file"
                accept="image/*"
                onChange={handleQrFileChange}
                className="hidden"
              />

              {isLoadingScanner ? (
                <div className="flex h-48 items-center justify-center rounded-lg border border-dashed border-border bg-muted/30">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              ) : scannerImageDataUrl ? (
                <div className="space-y-2.5">
                  <div className="overflow-hidden rounded-lg border border-border bg-white p-3">
                    <img
                      src={scannerImageDataUrl}
                      alt="Configured UPI QR Scanner"
                      referrerPolicy="no-referrer"
                      className="mx-auto max-h-48 w-full object-contain"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => qrFileInputRef.current?.click()}
                      disabled={isCompressingQr}
                      className="flex-1"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>Replace QR</span>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="text-destructive hover:text-destructive"
                      onClick={() => setScannerImageDataUrl('')}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Remove</span>
                    </Button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => qrFileInputRef.current?.click()}
                  disabled={isCompressingQr}
                  className="flex h-48 w-full flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-border bg-muted/20 px-4 text-center transition hover:border-primary/60 hover:bg-muted/40"
                >
                  {isCompressingQr ? (
                    <>
                      <Loader2 className="h-6 w-6 animate-spin text-primary" />
                      <span className="text-xs font-medium">Processing QR image...</span>
                    </>
                  ) : (
                    <>
                      <ImagePlus className="h-7 w-7 text-muted-foreground" />
                      <span className="text-xs font-semibold text-foreground">
                        Upload UPI QR Scanner Image
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        PhonePe, GPay, Paytm, or BHIM QR screenshot
                      </span>
                    </>
                  )}
                </button>
              )}
            </div>

            <div className="lg:col-span-8 flex flex-col justify-between gap-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="payment-merchant-name">Merchant / Account Name</Label>
                  <Input
                    id="payment-merchant-name"
                    value={merchantName}
                    onChange={(e) => setMerchantName(e.target.value)}
                    placeholder="e.g. Stay Nest Kolkata"
                    maxLength={80}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="payment-upi-id">UPI ID (Optional, copyable by users)</Label>
                  <Input
                    id="payment-upi-id"
                    value={upiId}
                    onChange={(e) => setUpiId(e.target.value)}
                    placeholder="e.g. staynestkolkata@okaxis"
                    maxLength={100}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="payment-instructions">Payment Note shown on Purchase Page</Label>
                <Input
                  id="payment-instructions"
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  placeholder="Scan and pay the exact amount, then upload your payment screenshot."
                  maxLength={300}
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
                <Button type="submit" disabled={isSavingScanner || isCompressingQr}>
                  {isSavingScanner ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="mr-2 h-4 w-4" />
                  )}
                  <span>Save Payment Scanner</span>
                </Button>
              </div>
            </div>
          </form>

          {/* Part 2: Incoming Payment Requests Queue */}
          <div className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              {/* Segmented Filter Control */}
              <div className="inline-flex items-center gap-1 rounded-lg bg-muted p-1 w-fit">
                {(
                  [
                    { key: 'pending', label: `Pending (${stats.pendingCount})` },
                    { key: 'fulfilled', label: `Fulfilled (${stats.fulfilledCount})` },
                    { key: 'all', label: `All (${requests.length})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setFilterTab(tab.key)}
                    className={cn(
                      'rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap',
                      filterTab === tab.key
                        ? 'bg-background text-foreground shadow-sm'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Client-side search */}
              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search buyer, email, plan, or UTR..."
                  className="pl-9 h-9 text-sm"
                />
              </div>
            </div>

            {isLoadingRequests ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
              </div>
            ) : filteredRequests.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border bg-muted/20 p-10 text-center">
                <p className="text-sm font-medium text-foreground">
                  {filterTab === 'pending'
                    ? 'No pending payment receipts right now'
                    : 'No matching subscription purchase requests'}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  When users pay via your QR scanner and upload a payment screenshot on the Purchase
                  page, their receipt will appear here immediately.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-border rounded-lg border border-border">
                {filteredRequests.map((req) => {
                  const isRowBusy = busyAction?.id === req.id;
                  const createdLabel = req.createdAt?.toDate
                    ? format(req.createdAt.toDate(), 'dd MMM yyyy, h:mm a')
                    : 'Just now';

                  return (
                    <div
                      key={req.id}
                      className="flex flex-col gap-4 p-4 transition-colors hover:bg-muted/25 xl:flex-row xl:items-center xl:justify-between"
                    >
                      {/* Receipt Thumbnail + Buyer Metadata */}
                      <div className="flex items-start gap-4 min-w-0">
                        <button
                          type="button"
                          onClick={() => setViewingReceipt(req)}
                          className="group relative h-20 w-20 shrink-0 overflow-hidden rounded-md border border-border bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          title="Click to inspect full payment receipt screenshot"
                        >
                          <img
                            src={req.receiptImageDataUrl}
                            alt={`Payment receipt from ${req.userName}`}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                          />
                          <span className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
                            <Eye className="h-5 w-5 text-white" />
                          </span>
                        </button>

                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                            <span className="font-semibold text-foreground">{req.userName}</span>
                            <span aria-hidden="true" className="text-muted-foreground">
                              ·
                            </span>
                            <span className="truncate text-muted-foreground">{req.userEmail}</span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                            <span className="font-semibold text-foreground">{req.planName}</span>
                            <span aria-hidden="true" className="text-muted-foreground">
                              ·
                            </span>
                            <span className="font-mono font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                              ₹{req.amountInr}
                            </span>
                            <span aria-hidden="true" className="text-muted-foreground">
                              ·
                            </span>
                            <span className="text-muted-foreground tabular-nums">
                              {createdLabel}
                            </span>
                            {req.transactionNote && (
                              <>
                                <span aria-hidden="true" className="text-muted-foreground">
                                  ·
                                </span>
                                <span className="font-mono text-muted-foreground">
                                  Ref: {req.transactionNote}
                                </span>
                              </>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-xs">
                            {req.status === 'pending' ? (
                              <span className="inline-flex items-center gap-1 font-medium text-amber-600 dark:text-amber-400">
                                <Clock className="h-3.5 w-3.5" />
                                Pending Verification
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Fulfilled
                              </span>
                            )}

                            <button
                              type="button"
                              onClick={() => setViewingReceipt(req)}
                              className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              <span>View Receipt Screenshot</span>
                            </button>

                            {req.generatedKey && (
                              <button
                                type="button"
                                onClick={() => handleCopyKey(req.generatedKey!, req.id)}
                                className="inline-flex items-center gap-1 font-mono text-foreground hover:text-primary"
                                title="Copy generated key"
                              >
                                <span>Key: {req.generatedKey}</span>
                                {copiedKeyId === req.id ? (
                                  <Check className="h-3 w-3 text-emerald-500" />
                                ) : (
                                  <Copy className="h-3 w-3 text-muted-foreground" />
                                )}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Exact 3 Confirmed Developer Fulfillment Buttons */}
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {/* Button 1: Send Key to Account */}
                        <Button
                          type="button"
                          size="sm"
                          variant={req.keySentToAccount ? 'secondary' : 'outline'}
                          disabled={isRowBusy}
                          onClick={() => handleSendKeyToAccount(req)}
                          className="h-9 whitespace-nowrap"
                        >
                          {isRowBusy && busyAction?.type === 'account' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : req.keySentToAccount ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <KeyRound className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {req.keySentToAccount ? 'Key Sent to Account' : 'Send Key to Account'}
                          </span>
                        </Button>

                        {/* Button 2: Send Key to Email */}
                        <Button
                          type="button"
                          size="sm"
                          variant={req.keySentToEmail ? 'secondary' : 'outline'}
                          disabled={isRowBusy}
                          onClick={() => setEmailConfirmRequest(req)}
                          className="h-9 whitespace-nowrap border-sky-500/40 hover:bg-sky-500/10"
                        >
                          {isRowBusy && busyAction?.type === 'email' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : req.keySentToEmail ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <Mail className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                          )}
                          <span>
                            {req.keySentToEmail ? 'Key Sent to Email' : 'Send Key to Email'}
                          </span>
                        </Button>

                        {/* Button 3: Activate Directly */}
                        <Button
                          type="button"
                          size="sm"
                          disabled={isRowBusy || Boolean(req.activatedDirectly)}
                          onClick={() => handleActivateDirectly(req)}
                          className={cn(
                            'h-9 whitespace-nowrap',
                            req.activatedDirectly
                              ? 'bg-emerald-600 text-white hover:bg-emerald-600'
                              : 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white hover:brightness-110'
                          )}
                        >
                          {isRowBusy && busyAction?.type === 'direct' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : req.activatedDirectly ? (
                            <ShieldCheck className="h-3.5 w-3.5" />
                          ) : (
                            <Zap className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {req.activatedDirectly ? 'Activated Directly' : 'Activate Directly'}
                          </span>
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Full-Resolution Receipt Screenshot Viewer Modal */}
      <Dialog
        open={Boolean(viewingReceipt)}
        onOpenChange={(open) => {
          if (!open) setViewingReceipt(null);
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="font-headline text-xl">
              Payment Receipt — {viewingReceipt?.userName}
            </DialogTitle>
            <DialogDescription>
              {viewingReceipt?.planName} · ₹{viewingReceipt?.amountInr} ·{' '}
              {viewingReceipt?.userEmail}
              {viewingReceipt?.transactionNote ? ` · Ref: ${viewingReceipt.transactionNote}` : ''}
            </DialogDescription>
          </DialogHeader>

          {viewingReceipt && (
            <div className="space-y-4">
              <div className="max-h-[65vh] overflow-auto rounded-lg border border-border bg-neutral-950 p-2">
                <img
                  src={viewingReceipt.receiptImageDataUrl}
                  alt={`Full payment receipt from ${viewingReceipt.userName}`}
                  referrerPolicy="no-referrer"
                  className="mx-auto max-h-[60vh] w-auto object-contain rounded"
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busyAction?.id === viewingReceipt.id}
                  onClick={() => handleSendKeyToAccount(viewingReceipt)}
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>Send Key to Account</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busyAction?.id === viewingReceipt.id}
                  onClick={() => {
                    const target = viewingReceipt;
                    setViewingReceipt(null);
                    setEmailConfirmRequest(target);
                  }}
                >
                  <Mail className="h-3.5 w-3.5" />
                  <span>Send Key to Email</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={
                    busyAction?.id === viewingReceipt.id ||
                    Boolean(viewingReceipt.activatedDirectly)
                  }
                  onClick={() => handleActivateDirectly(viewingReceipt)}
                  className="bg-emerald-600 text-white hover:bg-emerald-700"
                >
                  <Crown className="h-3.5 w-3.5" />
                  <span>
                    {viewingReceipt.activatedDirectly
                      ? 'Already Activated'
                      : 'Activate Directly'}
                  </span>
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Explicit Confirmation Dialog before sending key email (Workspace Gmail safety) */}
      <Dialog
        open={Boolean(emailConfirmRequest)}
        onOpenChange={(open) => {
          if (!open) setEmailConfirmRequest(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-headline text-xl">
              Confirm Sending Subscription Key Email
            </DialogTitle>
            <DialogDescription>
              Review the recipient and plan details before dispatching this email.
            </DialogDescription>
          </DialogHeader>

          {emailConfirmRequest && (
            <div className="space-y-4 py-2 text-sm">
              <div className="space-y-1.5 rounded-lg border border-border bg-muted/40 p-3.5">
                <p>
                  <span className="text-muted-foreground">Recipient:</span>{' '}
                  <strong className="text-foreground">{emailConfirmRequest.userName}</strong> (
                  {emailConfirmRequest.userEmail})
                </p>
                <p>
                  <span className="text-muted-foreground">Plan:</span>{' '}
                  <strong className="text-foreground">
                    {emailConfirmRequest.planName} · ₹{emailConfirmRequest.amountInr}
                  </strong>
                </p>
                <p>
                  <span className="text-muted-foreground">Key:</span>{' '}
                  <strong className="font-mono text-foreground">
                    {emailConfirmRequest.generatedKey || 'New 24-hour key will be generated'}
                  </strong>
                </p>
              </div>

              {!hasWorkingEmailTransport && (
                <div className="space-y-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs">
                  <p className="font-medium text-amber-800 dark:text-amber-200">
                    Connect your Gmail account to send this key email right now:
                  </p>
                  <button
                    type="button"
                    onClick={handleConnectGmail}
                    disabled={isConnectingGmail}
                    className="inline-flex h-10 w-full items-center justify-center gap-2.5 rounded-md border border-neutral-300 bg-white px-4 text-sm font-medium text-neutral-800 shadow-sm transition hover:bg-neutral-50 disabled:opacity-60"
                  >
                    {isConnectingGmail ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <svg viewBox="0 0 48 48" className="h-4 w-4 shrink-0" aria-hidden="true">
                        <path
                          fill="#EA4335"
                          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                        />
                        <path
                          fill="#4285F4"
                          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                        />
                        <path
                          fill="#34A853"
                          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                        />
                      </svg>
                    )}
                    <span>Sign in with Google</span>
                  </button>
                </div>
              )}

              {gmailConnectedEmail && (
                <p className="text-xs text-emerald-600 dark:text-emerald-400">
                  Sending via connected Gmail: {gmailConnectedEmail}
                </p>
              )}
            </div>
          )}

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setEmailConfirmRequest(null)}
              disabled={busyAction?.type === 'email'}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleConfirmSendKeyToEmail}
              disabled={busyAction?.type === 'email'}
            >
              {busyAction?.type === 'email' ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Send className="mr-2 h-4 w-4" />
              )}
              <span>Confirm &amp; Send Email</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
