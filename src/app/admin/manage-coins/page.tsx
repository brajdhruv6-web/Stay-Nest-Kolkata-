'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  addDoc,
  collection,
  deleteField,
  doc,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  ArrowLeft,
  Coins,
  Loader2,
  Minus,
  Plus,
  Search,
  Tv,
  XCircle,
} from 'lucide-react';
import { useCollection, useFirestore, useMemoFirebase } from '@/firebase';
import { useUser, type UserProfile } from '@/firebase/auth/use-user';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { PremiumPlanBadge } from '@/components/premium-badge';
import { computeAdjustedCoinBalance } from '@/lib/watch-earn';

type UserWithId = UserProfile & { id: string };

export default function AdminManageCoinsPage() {
  const { user, loading: userLoading } = useUser();
  const router = useRouter();
  const firestore = useFirestore();
  const { toast } = useToast();

  const [searchTerm, setSearchTerm] = useState('');
  const [defaultAmount, setDefaultAmount] = useState<number>(100);
  const [rowAmounts, setRowAmounts] = useState<Record<string, string>>({});
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  useEffect(() => {
    if (!userLoading && (!user || user.profile?.role !== 'developer')) {
      router.push('/login');
    }
  }, [user, userLoading, router]);

  const usersQuery = useMemoFirebase(() => {
    if (!firestore) return null;
    return query(collection(firestore, 'users'), where('role', 'in', ['student', 'landlord']));
  }, [firestore]);

  const { data: users, isLoading: usersLoading } = useCollection<UserWithId>(usersQuery);

  const filteredUsers = useMemo(() => {
    const list = (users || []).filter((u) => u.status !== 'deleted');
    const q = searchTerm.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (u) =>
        (u.name || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q)
    );
  }, [users, searchTerm]);

  const getRowCoinAmount = (userId: string): number => {
    const raw = rowAmounts[userId];
    if (raw === undefined || raw === '') return Math.max(1, defaultAmount || 100);
    const parsed = Math.floor(Number(raw));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : Math.max(1, defaultAmount || 100);
  };

  const handleAdjustCoins = async (target: UserWithId, delta: number) => {
    if (!firestore || delta === 0) return;
    setBusyUserId(target.id);
    try {
      const currentCoins = Math.max(0, Math.floor(Number(target.coins || 0)));
      const { nextCoins, appliedDelta } = computeAdjustedCoinBalance(currentCoins, delta);

      const updatePayload: Record<string, any> = {
        coins: nextCoins,
      };
      if (appliedDelta > 0) {
        const prevTotal = Math.max(0, Math.floor(Number(target.totalCoinsEarned || 0)));
        updatePayload.totalCoinsEarned = prevTotal + appliedDelta;
      }

      await updateDoc(doc(firestore, 'users', target.id), updatePayload);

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
        description: `${target.name || target.email}: ${
          appliedDelta >= 0 ? `+${appliedDelta}` : appliedDelta
        } Coins (New balance: ${nextCoins.toLocaleString('en-IN')})`,
      });
    } catch (err: any) {
      console.error('Failed to adjust user coins:', err);
      toast({
        variant: 'destructive',
        title: 'Coin Update Failed',
        description: err?.message || 'Could not update this user balance.',
      });
    } finally {
      setBusyUserId(null);
    }
  };

  const handleRemoveSubscriptionInstant = async (target: UserWithId) => {
    if (!firestore) return;
    setBusyUserId(target.id);
    try {
      await updateDoc(doc(firestore, 'users', target.id), {
        subscriptionPlan: deleteField(),
        subscriptionExpires: deleteField(),
        bookNowExpires: deleteField(),
      });
      toast({
        title: 'Subscription Removed',
        description: `${target.name || target.email}'s subscription has been removed immediately.`,
      });
    } catch (err: any) {
      console.error('Failed to remove subscription:', err);
      toast({
        variant: 'destructive',
        title: 'Remove Failed',
        description: err?.message || 'Could not remove subscription.',
      });
    } finally {
      setBusyUserId(null);
    }
  };

  if (userLoading || usersLoading || !user || user.profile?.role !== 'developer') {
    return (
      <div className="container mx-auto flex min-h-[75vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  const now = new Date();

  return (
    <div className="container mx-auto max-w-7xl px-4 py-10 space-y-6 animate-in fade-in-0 duration-300">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Button asChild variant="ghost" size="sm" className="-ml-2 mb-2 text-muted-foreground">
            <Link href="/admin">
              <ArrowLeft className="mr-1.5 h-4 w-4" />
              Back to Developer Dashboard
            </Link>
          </Button>
          <h1 className="font-headline text-3xl font-bold flex items-center gap-2.5">
            <Coins className="h-7 w-7 text-amber-500" />
            1-Click User Coins &amp; Subscription Control
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Send any amount of coins, deduct coins, or remove any active subscription with a single
            click.
          </p>
        </div>

        <Button asChild variant="outline">
          <Link href="/admin/watch-earn">
            <Tv className="mr-2 h-4 w-4 text-amber-500" />
            Edit Videos &amp; Card Prices
          </Link>
        </Button>
      </div>

      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search user by name or email..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-9"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-muted-foreground">
                Default Quick Amount:
              </span>
              <Input
                type="number"
                min={1}
                max={100000}
                value={defaultAmount}
                onChange={(e) =>
                  setDefaultAmount(Math.max(1, Math.min(100000, Math.floor(Number(e.target.value) || 1))))
                }
                className="h-9 w-24 font-mono font-bold tabular-nums"
              />
              {[50, 100, 500].map((preset) => (
                <Button
                  key={preset}
                  type="button"
                  size="sm"
                  variant={defaultAmount === preset ? 'default' : 'outline'}
                  onClick={() => setDefaultAmount(preset)}
                  className="h-9 font-mono text-xs"
                >
                  {preset}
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
                  <TableHead>User</TableHead>
                  <TableHead>Coins</TableHead>
                  <TableHead>Active Subscription</TableHead>
                  <TableHead>1-Click Send / Deduct Coins</TableHead>
                  <TableHead className="text-right">Remove Plan</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredUsers.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                      No matching users found.
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredUsers.map((u) => {
                    const coins = Math.max(0, Math.floor(Number(u.coins || 0)));
                    const hasFullSub = Boolean(
                      u.subscriptionPlan &&
                        u.subscriptionExpires &&
                        u.subscriptionExpires.toDate() > now
                    );
                    const hasBookNow = Boolean(
                      u.bookNowExpires && u.bookNowExpires.toDate() > now
                    );
                    const hasAnySub = hasFullSub || hasBookNow;
                    const rowBusy = busyUserId === u.id;
                    const amount = getRowCoinAmount(u.id);

                    return (
                      <TableRow key={u.id}>
                        <TableCell>
                          <p className="font-semibold text-foreground">{u.name || 'Unnamed'}</p>
                          <p className="text-xs text-muted-foreground">{u.email}</p>
                        </TableCell>
                        <TableCell>
                          <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 font-mono text-sm font-bold tabular-nums text-amber-700 dark:text-amber-300">
                            <Coins className="h-3.5 w-3.5 text-amber-500" />
                            {coins.toLocaleString('en-IN')}
                          </span>
                        </TableCell>
                        <TableCell>
                          {hasFullSub && u.subscriptionPlan ? (
                            <PremiumPlanBadge planName={u.subscriptionPlan} />
                          ) : hasBookNow ? (
                            <PremiumPlanBadge planName="Book Now Pass" />
                          ) : (
                            <Badge variant="outline" className="text-muted-foreground">
                              None
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Input
                              type="number"
                              min={1}
                              max={100000}
                              placeholder={String(defaultAmount)}
                              value={rowAmounts[u.id] ?? ''}
                              onChange={(e) =>
                                setRowAmounts((prev) => ({
                                  ...prev,
                                  [u.id]: e.target.value,
                                }))
                              }
                              aria-label={`Coin amount for ${u.name}`}
                              className="h-8 w-24 font-mono text-xs tabular-nums"
                            />
                            <Button
                              type="button"
                              size="sm"
                              disabled={rowBusy}
                              onClick={() => handleAdjustCoins(u, amount)}
                              className="h-8 bg-emerald-600 px-2.5 text-xs font-bold text-white hover:bg-emerald-500"
                            >
                              {rowBusy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <>
                                  <Plus className="mr-1 h-3.5 w-3.5" />
                                  Send {amount}
                                </>
                              )}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={rowBusy || coins <= 0}
                              onClick={() => handleAdjustCoins(u, -amount)}
                              className="h-8 border-rose-500/40 px-2.5 text-xs font-semibold text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
                            >
                              <Minus className="mr-1 h-3.5 w-3.5" />
                              Deduct
                            </Button>
                          </div>
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            disabled={rowBusy || !hasAnySub}
                            onClick={() => handleRemoveSubscriptionInstant(u)}
                            className="h-8 text-xs font-semibold"
                          >
                            <XCircle className="mr-1.5 h-3.5 w-3.5" />
                            Remove Plan
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
