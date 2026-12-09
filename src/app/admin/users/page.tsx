'use client';

import { useUser, type UserProfile } from '@/firebase/auth/use-user';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { useFirestore, useCollection, useMemoFirebase } from '@/firebase';
import {
  collection,
  query,
  doc,
  updateDoc,
  addDoc,
  serverTimestamp,
  Timestamp as FirebaseTimestamp,
  deleteField,
  writeBatch,
  getDocs,
  where,
} from 'firebase/firestore';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Users,
  Loader2,
  XCircle,
  MoreVertical,
  Trash2,
  Snowflake,
  CalendarPlus,
  CalendarMinus,
  Coins,
  Plus,
  Minus,
  RotateCcw,
  ShieldCheck,
  Search,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { useToast } from '@/hooks/use-toast';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { errorEmitter } from '@/firebase/error-emitter';
import { FirestorePermissionError } from '@/firebase/errors';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { PremiumPlanBadge } from '@/components/premium-badge';
import { computeAdjustedCoinBalance } from '@/lib/watch-earn';
import {
  computeModerationPlan,
  computeSubscriptionAdjustment,
  evaluateAccountAccess,
  toSafeDate,
  type ModerationActionMode,
} from '@/lib/account-status';
import type { SubscriptionPlanName } from '@/lib/types';
import { cn } from '@/lib/utils';

type UserWithId = UserProfile & { id: string };

const PLAN_OPTIONS: Array<{ value: SubscriptionPlanName; label: string; hint: string }> = [
  { value: 'Book Now Pass', label: 'Book Now Pass', hint: '₹19 · 3d' },
  { value: 'Daily Pass', label: 'Daily Pass', hint: '₹19 · 1d' },
  { value: '3 Days', label: '3 Days', hint: '₹39 · 3d' },
  { value: '1 Week Plan', label: '1 Week Plan', hint: '₹49 · 7d' },
];

const QUICK_DAYS = [1, 3, 7, 14, 30] as const;

export default function ManageUsersPage() {
  const { user, loading: userLoading } = useUser();
  const router = useRouter();
  const firestore = useFirestore();
  const { toast } = useToast();

  const [updatingUserId, setUpdatingUserId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'frozen' | 'deleted'>('all');

  // Account Moderation Modal (Keep Active / Freeze for N days / Delete for N days / Permanent)
  const [userToModerate, setUserToModerate] = useState<UserWithId | null>(null);
  const [moderationMode, setModerationMode] = useState<ModerationActionMode>('active');
  const [moderationPermanent, setModerationPermanent] = useState<boolean>(false);
  const [moderationDaysInput, setModerationDaysInput] = useState<string>('7');
  const [clearSubOnDelete, setClearSubOnDelete] = useState<boolean>(false);

  // Subscription Extension / Deduction Modal (Crash-safe, no nested Radix Select portal)
  const [userToAdjustSub, setUserToAdjustSub] = useState<UserWithId | null>(null);
  const [adjustmentDaysInput, setAdjustmentDaysInput] = useState<string>('7');
  const [adjustmentPlan, setAdjustmentPlan] = useState<SubscriptionPlanName>('1 Week Plan');

  const [coinInputs, setCoinInputs] = useState<Record<string, string>>({});

  const usersQuery = useMemoFirebase(() => {
    if (!firestore) return null;
    return query(collection(firestore, 'users'), where('role', 'in', ['student', 'landlord']));
  }, [firestore]);

  const { data: users, isLoading: usersLoading } = useCollection<UserWithId>(usersQuery);

  useEffect(() => {
    if (!userLoading && (!user || user.profile?.role !== 'developer')) {
      router.push('/login');
    }
  }, [user, userLoading, router]);

  // Safety guard: guarantee document.body pointer-events never stays locked after any modal closes
  useEffect(() => {
    if (!userToModerate && !userToAdjustSub) {
      const id = window.requestAnimationFrame(() => {
        if (document.body.style.pointerEvents === 'none') {
          document.body.style.pointerEvents = '';
        }
      });
      return () => window.cancelAnimationFrame(id);
    }
  }, [userToModerate, userToAdjustSub]);

  const openModerationDialog = (target: UserWithId, initialMode: ModerationActionMode) => {
    window.requestAnimationFrame(() => {
      setUserToModerate(target);
      setModerationMode(initialMode);
      setModerationPermanent(initialMode === 'deleted' ? false : false);
      setModerationDaysInput('7');
      setClearSubOnDelete(false);
    });
  };

  const openAdjustSubDialog = (target: UserWithId) => {
    const validPlans: SubscriptionPlanName[] = ['Daily Pass', '3 Days', '1 Week Plan', 'Book Now Pass'];
    const currentPlan =
      target.subscriptionPlan && validPlans.includes(target.subscriptionPlan)
        ? target.subscriptionPlan
        : '1 Week Plan';

    window.requestAnimationFrame(() => {
      setUserToAdjustSub(target);
      setAdjustmentPlan(currentPlan);
      setAdjustmentDaysInput('7');
    });
  };

  const statusCounts = useMemo(() => {
    const list = users || [];
    const now = new Date();
    let active = 0;
    let frozen = 0;
    let deleted = 0;
    for (const u of list) {
      const eff = evaluateAccountAccess(u, now).effectiveStatus;
      if (eff === 'deleted') deleted++;
      else if (eff === 'frozen') frozen++;
      else active++;
    }
    return { all: list.length, active, frozen, deleted };
  }, [users]);

  const filteredUsers = useMemo(() => {
    const list = users || [];
    const now = new Date();
    const q = searchQuery.trim().toLowerCase();
    return list.filter((u) => {
      const eff = evaluateAccountAccess(u, now).effectiveStatus;
      if (statusFilter !== 'all' && eff !== statusFilter) return false;
      if (!q) return true;
      return (
        (u.name || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q)
      );
    });
  }, [users, searchQuery, statusFilter]);

  const formatShortDate = (date: Date | null) => {
    if (!date) return '';
    return date.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  };

  const renderStatusBadge = (target: UserWithId) => {
    const access = evaluateAccountAccess(target, new Date());
    if (access.effectiveStatus === 'active') {
      return <Badge variant="default">Active</Badge>;
    }
    if (access.effectiveStatus === 'frozen') {
      return (
        <div className="flex flex-col items-start gap-0.5">
          <Badge variant="secondary" className="border border-sky-500/40 bg-sky-500/15 text-sky-700 dark:text-sky-300">
            Frozen
          </Badge>
          <span className="text-[11px] text-muted-foreground">
            {access.blockedUntil ? `Until ${formatShortDate(access.blockedUntil)}` : 'Permanent'}
          </span>
        </div>
      );
    }
    return (
      <div className="flex flex-col items-start gap-0.5">
        <Badge variant="destructive">Deleted</Badge>
        <span className="text-[11px] text-muted-foreground">
          {access.blockedUntil ? `Until ${formatShortDate(access.blockedUntil)}` : 'Permanent'}
        </span>
      </div>
    );
  };

  const ensureLandlordRegistrationRestored = async (target: UserWithId) => {
    if (!firestore || target.role !== 'landlord' || !target.email) return;
    try {
      const landlordsColRef = collection(firestore, 'landlords');
      const existingSnap = await getDocs(query(landlordsColRef, where('username', '==', target.email)));
      if (existingSnap.empty) {
        await addDoc(landlordsColRef, { username: target.email });
      }
    } catch (err) {
      console.warn('Could not verify landlord registration entry during unblock:', err);
    }
  };

  const handleQuickUnblockUser = async (target: UserWithId) => {
    if (!firestore) return;
    setUpdatingUserId(target.id);
    const userDocRef = doc(firestore, 'users', target.id);
    const updateData = {
      status: 'active' as const,
      frozenUntil: deleteField(),
      deletedUntil: deleteField(),
    };

    try {
      await updateDoc(userDocRef, updateData);
      await ensureLandlordRegistrationRestored(target);
      toast({
        title: 'Account Unblocked & Recovered',
        description: `${target.name || target.email} can now sign in and access their account again.`,
      });
    } catch (serverError: any) {
      console.error('Failed to unblock user:', serverError);
      errorEmitter.emit(
        'permission-error',
        new FirestorePermissionError({
          path: userDocRef.path,
          operation: 'update',
          requestResourceData: { status: 'active' },
        })
      );
      toast({
        variant: 'destructive',
        title: 'Unblock Failed',
        description: serverError?.message || 'Could not restore this account right now.',
      });
    } finally {
      setUpdatingUserId(null);
    }
  };

  const handleApplyModeration = async () => {
    if (!firestore || !userToModerate) return;

    const plan = computeModerationPlan({
      mode: moderationMode,
      permanent: moderationPermanent,
      durationDays: Number(moderationDaysInput),
    });

    if (!plan.valid) {
      toast({
        variant: 'destructive',
        title: 'Invalid Duration',
        description: plan.error,
      });
      return;
    }

    const target = userToModerate;
    setUpdatingUserId(target.id);
    const userDocRef = doc(firestore, 'users', target.id);

    try {
      if (plan.status === 'active') {
        await updateDoc(userDocRef, {
          status: 'active',
          frozenUntil: deleteField(),
          deletedUntil: deleteField(),
        });
        await ensureLandlordRegistrationRestored(target);
        toast({
          title: 'Account Active / Unblocked',
          description: `${target.name || target.email} has full active account access (no freeze or delete).`,
        });
      } else if (plan.status === 'frozen') {
        await updateDoc(userDocRef, {
          status: 'frozen',
          frozenUntil: plan.untilDate ? FirebaseTimestamp.fromDate(plan.untilDate) : deleteField(),
          deletedUntil: deleteField(),
        });
        toast({
          title: 'Account Frozen',
          description: plan.isPermanent
            ? `${target.name}'s account is frozen until you unblock it.`
            : `${target.name}'s account is frozen for ${plan.durationDays} day${plan.durationDays === 1 ? '' : 's'}.`,
        });
      } else {
        const batch = writeBatch(firestore);
        const deleteUpdate: Record<string, any> = {
          status: 'deleted',
          frozenUntil: deleteField(),
          deletedUntil: plan.untilDate ? FirebaseTimestamp.fromDate(plan.untilDate) : deleteField(),
        };
        if (clearSubOnDelete) {
          deleteUpdate.subscriptionPlan = deleteField();
          deleteUpdate.subscriptionExpires = deleteField();
          deleteUpdate.bookNowExpires = deleteField();
        }
        batch.update(userDocRef, deleteUpdate);
        await batch.commit();

        toast({
          title: 'Account Deleted / Blocked',
          description: plan.isPermanent
            ? `${target.name}'s account is blocked. You can unblock and recover it anytime.`
            : `${target.name}'s account is deleted/blocked for ${plan.durationDays} day${plan.durationDays === 1 ? '' : 's'} (recoverable anytime).`,
        });
      }
      setUserToModerate(null);
    } catch (serverError: any) {
      console.error('Failed to update account access status:', serverError);
      errorEmitter.emit(
        'permission-error',
        new FirestorePermissionError({
          path: userDocRef.path,
          operation: 'update',
          requestResourceData: { status: plan.status },
        })
      );
      toast({
        variant: 'destructive',
        title: 'Action Failed',
        description: serverError?.message || 'Could not update account status.',
      });
    } finally {
      setUpdatingUserId(null);
    }
  };

  async function handleQuickCoins(target: UserWithId, direction: 1 | -1) {
    if (!firestore) return;
    const parsed = Math.max(1, Math.min(100000, Math.floor(Number(coinInputs[target.id] || 100))));
    const delta = direction * parsed;
    setUpdatingUserId(target.id);
    try {
      const currentCoins = Math.max(0, Math.floor(Number(target.coins || 0)));
      const { nextCoins, appliedDelta } = computeAdjustedCoinBalance(currentCoins, delta);
      const payload: Record<string, any> = { coins: nextCoins };
      if (appliedDelta > 0) {
        payload.totalCoinsEarned = Math.max(0, Math.floor(Number(target.totalCoinsEarned || 0))) + appliedDelta;
      }
      await updateDoc(doc(firestore, 'users', target.id), payload);
      await addDoc(collection(firestore, 'users', target.id, 'coin_transactions'), {
        type: appliedDelta >= 0 ? 'admin_credit' : 'admin_deduct',
        amount: appliedDelta,
        title:
          appliedDelta >= 0
            ? `Developer Gift (+${appliedDelta} Coins)`
            : `Developer Coin Adjustment (${appliedDelta} Coins)`,
        createdAt: serverTimestamp(),
      });
      toast({
        title: appliedDelta >= 0 ? 'Coins Sent!' : 'Coins Deducted',
        description: `${target.name}: ${appliedDelta >= 0 ? `+${appliedDelta}` : appliedDelta} Coins (Balance: ${nextCoins})`,
      });
    } catch (err) {
      console.error('Failed to update coins:', err);
      toast({ variant: 'destructive', title: 'Coin Update Failed' });
    } finally {
      setUpdatingUserId(null);
    }
  }

  async function handleInstantRemoveSubscription(target: UserWithId) {
    if (!firestore) return;
    setUpdatingUserId(target.id);
    const userDocRef = doc(firestore, 'users', target.id);
    const updateData = {
      subscriptionPlan: deleteField(),
      subscriptionExpires: deleteField(),
      bookNowExpires: deleteField(),
    };

    try {
      await updateDoc(userDocRef, updateData);
      toast({
        title: 'Subscription Removed',
        description: `${target.name}'s subscription has been removed.`,
      });
    } catch (serverError: any) {
      console.error('Failed to remove subscription:', serverError);
      errorEmitter.emit(
        'permission-error',
        new FirestorePermissionError({
          path: userDocRef.path,
          operation: 'update',
          requestResourceData: { subscriptionPlan: null, subscriptionExpires: null, bookNowExpires: null },
        })
      );
      toast({
        variant: 'destructive',
        title: 'Remove Failed',
        description: serverError?.message || 'Could not remove subscription.',
      });
    } finally {
      setUpdatingUserId(null);
    }
  }

  const handleAdjustSubscription = async (operation: 'add' | 'deduct') => {
    if (!firestore || !userToAdjustSub) return;

    const result = computeSubscriptionAdjustment({
      operation,
      days: Number(adjustmentDaysInput),
      selectedPlan: adjustmentPlan,
      existingPlan: userToAdjustSub.subscriptionPlan,
      existingExpiry: userToAdjustSub.subscriptionExpires,
      existingBookNowExpiry: userToAdjustSub.bookNowExpires,
    });

    if (!result.valid) {
      toast({
        variant: 'destructive',
        title: 'Invalid Input',
        description: result.error,
      });
      return;
    }

    const target = userToAdjustSub;
    setUpdatingUserId(target.id);
    const userDocRef = doc(firestore, 'users', target.id);

    try {
      const nextTs = FirebaseTimestamp.fromDate(result.newExpiryDate);
      const updateData: Record<string, any> = {
        subscriptionPlan: result.planName,
        subscriptionExpires: nextTs,
      };
      if (result.updateBookNowExpires) {
        updateData.bookNowExpires = nextTs;
      }

      await updateDoc(userDocRef, updateData);
      setUserToAdjustSub(null);
      toast({
        title: operation === 'add' ? 'Subscription Extended' : 'Subscription Days Deducted',
        description: `${target.name || target.email}: ${result.planName} (${result.daysDelta > 0 ? `+${result.daysDelta}` : result.daysDelta} days, until ${formatShortDate(result.newExpiryDate)}).`,
      });
    } catch (serverError: any) {
      console.error('Failed to adjust subscription:', serverError);
      errorEmitter.emit(
        'permission-error',
        new FirestorePermissionError({
          path: userDocRef.path,
          operation: 'update',
          requestResourceData: { subscriptionPlan: result.planName },
        })
      );
      toast({
        variant: 'destructive',
        title: 'Subscription Update Failed',
        description: serverError?.message || 'Could not extend subscription right now.',
      });
    } finally {
      setUpdatingUserId(null);
    }
  };

  const isLoading = userLoading || usersLoading;

  if (isLoading || !user || user.profile?.role !== 'developer') {
    return (
      <div className="container mx-auto py-12">
        <Card>
          <CardHeader>
            <Skeleton className="h-8 w-48" />
            <Skeleton className="h-4 w-72" />
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {[...Array(5)].map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const now = new Date();

  return (
    <div className="container mx-auto py-10 px-4 animate-in fade-in-0 duration-300">
      <Card>
        <CardHeader className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <Users className="h-6 w-6" />
                <CardTitle className="font-headline text-2xl">User Management</CardTitle>
              </div>
              <CardDescription className="mt-1">
                Extend subscriptions, manage coins, freeze or delete accounts by days, and unblock deleted accounts anytime.
              </CardDescription>
            </div>
          </div>

          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search by name or email..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `All (${statusCounts.all})` },
                  { id: 'active', label: `Active (${statusCounts.active})` },
                  { id: 'frozen', label: `Frozen (${statusCounts.frozen})` },
                  { id: 'deleted', label: `Deleted (${statusCounts.deleted})` },
                ] as const
              ).map((tab) => (
                <Button
                  key={tab.id}
                  type="button"
                  size="sm"
                  variant={statusFilter === tab.id ? 'default' : 'outline'}
                  onClick={() => setStatusFilter(tab.id)}
                  className="h-8 text-xs"
                >
                  {tab.label}
                </Button>
              ))}
            </div>
          </div>
        </CardHeader>

        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Coins &amp; 1-Click Send/Deduct</TableHead>
                  <TableHead>Subscription</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredUsers.length > 0 ? (
                  filteredUsers.map((u) => {
                    const subExpDate = toSafeDate(u.subscriptionExpires);
                    const bookNowDate = toSafeDate(u.bookNowExpires);
                    const hasActiveSub = Boolean(u.subscriptionPlan && subExpDate && subExpDate > now);
                    const hasBookNow = Boolean(bookNowDate && bookNowDate > now);
                    const hasAnySub = Boolean(hasActiveSub || hasBookNow);
                    const userCoins = Math.max(0, Math.floor(Number(u.coins || 0)));
                    const access = evaluateAccountAccess(u, now);
                    const isRestricted = access.effectiveStatus !== 'active';
                    const isRowBusy = updatingUserId === u.id;

                    return (
                      <TableRow
                        key={u.id}
                        className={
                          access.effectiveStatus === 'deleted'
                            ? 'bg-destructive/10'
                            : access.effectiveStatus === 'frozen'
                            ? 'bg-sky-500/5'
                            : ''
                        }
                      >
                        <TableCell className="font-medium">
                          <div>{u.name || 'Unnamed'}</div>
                          <Badge variant={u.role === 'landlord' ? 'secondary' : 'outline'} className="mt-1 text-[10px]">
                            {u.role}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs">{u.email}</TableCell>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-2 py-0.5 font-mono text-xs font-bold tabular-nums text-amber-700 dark:text-amber-300">
                              <Coins className="h-3 w-3 text-amber-500" />
                              {userCoins}
                            </span>
                            {!isRestricted && (
                              <>
                                <Input
                                  type="number"
                                  min={1}
                                  max={100000}
                                  placeholder="100"
                                  value={coinInputs[u.id] ?? ''}
                                  onChange={(e) => setCoinInputs((prev) => ({ ...prev, [u.id]: e.target.value }))}
                                  className="h-7 w-16 px-1.5 font-mono text-xs tabular-nums"
                                />
                                <Button
                                  type="button"
                                  size="sm"
                                  disabled={isRowBusy}
                                  onClick={() => handleQuickCoins(u, 1)}
                                  className="h-7 bg-emerald-600 px-2 text-[11px] font-bold text-white hover:bg-emerald-500"
                                  title="Send coins in 1 click"
                                >
                                  <Plus className="h-3 w-3" />
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={isRowBusy || userCoins <= 0}
                                  onClick={() => handleQuickCoins(u, -1)}
                                  className="h-7 border-rose-500/40 px-2 text-[11px] text-rose-600 hover:bg-rose-500/10"
                                  title="Deduct coins in 1 click"
                                >
                                  <Minus className="h-3 w-3" />
                                </Button>
                              </>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {u.subscriptionPlan && hasActiveSub ? (
                              <div className="flex flex-col gap-0.5">
                                <PremiumPlanBadge planName={u.subscriptionPlan} />
                                {subExpDate && (
                                  <span className="text-[10px] text-muted-foreground">
                                    Ends {formatShortDate(subExpDate)}
                                  </span>
                                )}
                              </div>
                            ) : hasBookNow ? (
                              <div className="flex flex-col gap-0.5">
                                <PremiumPlanBadge planName="Book Now Pass" />
                                {bookNowDate && (
                                  <span className="text-[10px] text-muted-foreground">
                                    Ends {formatShortDate(bookNowDate)}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-muted-foreground text-xs">None</span>
                            )}
                            {!isRestricted && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={isRowBusy}
                                onClick={() => openAdjustSubDialog(u)}
                                data-testid={`extend-sub-btn-${u.id}`}
                                className="h-6 px-2 text-[11px]"
                                title="Extend or adjust subscription"
                              >
                                <CalendarPlus className="mr-1 h-3 w-3" />
                                Extend
                              </Button>
                            )}
                            {hasAnySub && !isRestricted && (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                disabled={isRowBusy}
                                onClick={() => handleInstantRemoveSubscription(u)}
                                className="h-6 px-1.5 text-[11px] text-destructive hover:bg-destructive/10 hover:text-destructive"
                                title="Remove subscription in 1 click"
                              >
                                <XCircle className="mr-1 h-3 w-3" />
                                Remove
                              </Button>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>{renderStatusBadge(u)}</TableCell>
                        <TableCell className="text-right">
                          {isRowBusy ? (
                            <Loader2 className="h-4 w-4 animate-spin ml-auto" />
                          ) : (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {isRestricted && (
                                <Button
                                  type="button"
                                  size="sm"
                                  onClick={() => handleQuickUnblockUser(u)}
                                  data-testid={`unblock-user-btn-${u.id}`}
                                  className="h-7 bg-emerald-600 px-2.5 text-xs font-semibold text-white hover:bg-emerald-500"
                                >
                                  <RotateCcw className="mr-1 h-3 w-3" />
                                  Unblock
                                </Button>
                              )}

                              <DropdownMenu modal={false}>
                                <DropdownMenuTrigger asChild>
                                  <Button variant="ghost" size="icon" aria-label={`Actions for ${u.name}`}>
                                    <MoreVertical className="h-4 w-4" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuLabel>Actions</DropdownMenuLabel>
                                  {isRestricted && (
                                    <>
                                      <DropdownMenuItem
                                        onSelect={() => handleQuickUnblockUser(u)}
                                        className="text-emerald-600 font-semibold focus:text-emerald-600"
                                      >
                                        <RotateCcw className="mr-2 h-4 w-4" /> Unblock &amp; Recover Account
                                      </DropdownMenuItem>
                                      <DropdownMenuSeparator />
                                    </>
                                  )}
                                  <DropdownMenuItem onSelect={() => openAdjustSubDialog(u)}>
                                    <CalendarPlus className="mr-2 h-4 w-4" /> Extend / Adjust Subscription
                                  </DropdownMenuItem>
                                  {hasAnySub && (
                                    <DropdownMenuItem onSelect={() => handleInstantRemoveSubscription(u)}>
                                      <XCircle className="mr-2 h-4 w-4" /> Remove Subscription
                                    </DropdownMenuItem>
                                  )}
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem onSelect={() => openModerationDialog(u, 'active')}>
                                    <ShieldCheck className="mr-2 h-4 w-4" /> Account Access Settings
                                  </DropdownMenuItem>
                                  <DropdownMenuItem onSelect={() => openModerationDialog(u, 'frozen')}>
                                    <Snowflake className="mr-2 h-4 w-4" /> Freeze Account (Choose Days)
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    onSelect={() => openModerationDialog(u, 'deleted')}
                                    className="text-destructive focus:text-destructive"
                                  >
                                    <Trash2 className="mr-2 h-4 w-4" /> Delete Account (Choose Days)
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })
                ) : (
                  <TableRow>
                    <TableCell colSpan={6} className="h-24 text-center">
                      No matching users found.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* Account Access & Moderation Dialog (Active / Freeze for N days / Delete for N days / Permanent) */}
      <Dialog
        open={Boolean(userToModerate)}
        onOpenChange={(open) => {
          if (!open && updatingUserId !== userToModerate?.id) {
            setUserToModerate(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-headline">Manage Account Access</DialogTitle>
            <DialogDescription>
              Choose whether to keep {userToModerate?.name || userToModerate?.email} active, freeze for specific days, or delete/block for specific days. Deleted accounts can always be unblocked later.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-1">
            <div className="space-y-2">
              <Label>Account Status Action</Label>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => setModerationMode('active')}
                  className={cn(
                    'flex flex-col items-start gap-1 rounded-lg border p-3 text-left transition',
                    moderationMode === 'active'
                      ? 'border-emerald-500 bg-emerald-500/10 ring-1 ring-emerald-500'
                      : 'border-border hover:bg-muted/50'
                  )}
                >
                  <span className="flex items-center gap-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                    <ShieldCheck className="h-4 w-4" />
                    Keep Active
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    No freeze or delete (Unblock)
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setModerationMode('frozen')}
                  className={cn(
                    'flex flex-col items-start gap-1 rounded-lg border p-3 text-left transition',
                    moderationMode === 'frozen'
                      ? 'border-sky-500 bg-sky-500/10 ring-1 ring-sky-500'
                      : 'border-border hover:bg-muted/50'
                  )}
                >
                  <span className="flex items-center gap-1.5 text-xs font-bold text-sky-600 dark:text-sky-400">
                    <Snowflake className="h-4 w-4" />
                    Freeze
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    Pause login by days or indefinite
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setModerationMode('deleted')}
                  className={cn(
                    'flex flex-col items-start gap-1 rounded-lg border p-3 text-left transition',
                    moderationMode === 'deleted'
                      ? 'border-destructive bg-destructive/10 ring-1 ring-destructive'
                      : 'border-border hover:bg-muted/50'
                  )}
                >
                  <span className="flex items-center gap-1.5 text-xs font-bold text-destructive">
                    <Trash2 className="h-4 w-4" />
                    Delete / Block
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    Timed or permanent (recoverable)
                  </span>
                </button>
              </div>
            </div>

            {moderationMode !== 'active' && (
              <div className="space-y-3 rounded-lg border bg-muted/25 p-3.5">
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={!moderationPermanent ? 'default' : 'outline'}
                    onClick={() => setModerationPermanent(false)}
                    className="h-8 text-xs"
                  >
                    Set Number of Days
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={moderationPermanent ? 'default' : 'outline'}
                    onClick={() => setModerationPermanent(true)}
                    className="h-8 text-xs"
                  >
                    Permanent (Until Unblocked)
                  </Button>
                </div>

                {!moderationPermanent && (
                  <div className="space-y-2">
                    <Label htmlFor="moderation-days-input">
                      Duration (Days before automatic recovery)
                    </Label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {QUICK_DAYS.map((d) => (
                        <Button
                          key={d}
                          type="button"
                          size="sm"
                          variant={moderationDaysInput === String(d) ? 'default' : 'outline'}
                          onClick={() => setModerationDaysInput(String(d))}
                          className="h-7 px-2.5 text-xs tabular-nums"
                        >
                          {d}d
                        </Button>
                      ))}
                    </div>
                    <Input
                      id="moderation-days-input"
                      type="number"
                      min={1}
                      max={3650}
                      value={moderationDaysInput}
                      onChange={(e) => setModerationDaysInput(e.target.value)}
                      placeholder="Enter days (e.g. 7)"
                    />
                  </div>
                )}

                {moderationMode === 'deleted' && (
                  <div className="flex items-center gap-2 pt-1">
                    <Checkbox
                      id="clear-sub-on-delete"
                      checked={clearSubOnDelete}
                      onCheckedChange={(checked) => setClearSubOnDelete(Boolean(checked))}
                    />
                    <Label htmlFor="clear-sub-on-delete" className="text-xs font-normal cursor-pointer">
                      Also remove this user&apos;s active subscription plan
                    </Label>
                  </div>
                )}
              </div>
            )}
          </div>

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setUserToModerate(null)}
              disabled={updatingUserId === userToModerate?.id}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant={moderationMode === 'deleted' ? 'destructive' : 'default'}
              onClick={handleApplyModeration}
              disabled={updatingUserId === userToModerate?.id}
              className={moderationMode === 'active' ? 'bg-emerald-600 hover:bg-emerald-500 text-white' : ''}
            >
              {updatingUserId === userToModerate?.id && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {moderationMode === 'active'
                ? 'Save as Active (Unblock)'
                : moderationMode === 'frozen'
                ? moderationPermanent
                  ? 'Freeze Permanently'
                  : `Freeze for ${moderationDaysInput || '0'} Days`
                : moderationPermanent
                ? 'Delete Permanently'
                : `Delete for ${moderationDaysInput || '0'} Days`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Extend / Adjust Subscription Dialog (No nested Radix Select portal -> zero UI sticking) */}
      <Dialog
        open={Boolean(userToAdjustSub)}
        onOpenChange={(open) => {
          if (!open && updatingUserId !== userToAdjustSub?.id) {
            setUserToAdjustSub(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-headline">Extend / Adjust Subscription</DialogTitle>
            <DialogDescription>
              Manage subscription for {userToAdjustSub?.name || userToAdjustSub?.email}. Current plan:{' '}
              <span className="font-semibold text-foreground">
                {userToAdjustSub?.subscriptionPlan || 'None'}
              </span>
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-1">
            <div className="space-y-2">
              <Label>Subscription Plan</Label>
              <div className="grid grid-cols-2 gap-2">
                {PLAN_OPTIONS.map((plan) => (
                  <button
                    key={plan.value}
                    type="button"
                    onClick={() => setAdjustmentPlan(plan.value)}
                    className={cn(
                      'flex flex-col items-start rounded-lg border px-3 py-2 text-left transition',
                      adjustmentPlan === plan.value
                        ? 'border-primary bg-primary/10 ring-1 ring-primary'
                        : 'border-border hover:bg-muted/50'
                    )}
                  >
                    <span className="text-xs font-bold text-foreground">{plan.label}</span>
                    <span className="text-[11px] text-muted-foreground">{plan.hint}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="adjustment-days">Days to Extend / Deduct</Label>
              <div className="flex flex-wrap items-center gap-1.5">
                {QUICK_DAYS.map((d) => (
                  <Button
                    key={d}
                    type="button"
                    size="sm"
                    variant={adjustmentDaysInput === String(d) ? 'default' : 'outline'}
                    onClick={() => setAdjustmentDaysInput(String(d))}
                    className="h-7 px-2.5 text-xs tabular-nums"
                  >
                    {d}d
                  </Button>
                ))}
              </div>
              <Input
                id="adjustment-days"
                type="number"
                value={adjustmentDaysInput}
                onChange={(e) => setAdjustmentDaysInput(e.target.value)}
                min={1}
                max={3650}
                placeholder="Enter number of days"
              />
            </div>
          </div>

          <DialogFooter className="flex-col gap-2 sm:flex-row">
            <Button
              type="button"
              variant="outline"
              onClick={() => setUserToAdjustSub(null)}
              disabled={updatingUserId === userToAdjustSub?.id}
            >
              Cancel
            </Button>
            {userToAdjustSub?.subscriptionPlan && (
              <Button
                type="button"
                variant="outline"
                onClick={() => handleAdjustSubscription('deduct')}
                disabled={updatingUserId === userToAdjustSub?.id}
              >
                {updatingUserId === userToAdjustSub?.id ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <CalendarMinus className="mr-2 h-4 w-4" />
                )}
                Deduct Days
              </Button>
            )}
            <Button
              type="button"
              onClick={() => handleAdjustSubscription('add')}
              disabled={updatingUserId === userToAdjustSub?.id}
            >
              {updatingUserId === userToAdjustSub?.id ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <CalendarPlus className="mr-2 h-4 w-4" />
              )}
              Extend Subscription
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
