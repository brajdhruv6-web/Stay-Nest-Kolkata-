'use client';

import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { useToast } from '@/hooks/use-toast';
import { useUser, type UserProfile } from '@/firebase/auth/use-user';
import { useFirestore, useCollection, useMemoFirebase } from '@/firebase';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  updateDoc,
  query,
  where,
  Timestamp,
  getDocs,
  deleteField,
} from 'firebase/firestore';
import {
  Loader2,
  Users,
  UserPlus,
  Trash2,
  Briefcase,
  MoreVertical,
  Crown,
  ShieldOff,
  Award,
  RotateCcw,
  Snowflake,
  ShieldCheck,
} from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import type { Landlord } from '@/lib/types';
import { Separator } from '@/components/ui/separator';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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
import { addDays } from 'date-fns';
import SubscriptionCountdown from '@/components/subscription-countdown';
import {
  computeModerationPlan,
  evaluateAccountAccess,
  toSafeDate,
  type ModerationActionMode,
} from '@/lib/account-status';
import { cn } from '@/lib/utils';

type UserWithId = UserProfile & { id: string };

const QUICK_DAYS = [1, 3, 7, 14, 30] as const;

const registrationFormSchema = z.object({
  username: z.string().email('Please enter a valid email address.'),
});
type RegistrationFormValues = z.infer<typeof registrationFormSchema>;

function ManageLandlordAccounts() {
  const { toast } = useToast();
  const firestore = useFirestore();
  const [updatingUserId, setUpdatingUserId] = useState<string | null>(null);
  const [actionUser, setActionUser] = useState<UserWithId | null>(null);
  const [isPromoteDialogOpen, setIsPromoteDialogOpen] = useState(false);
  const [isRevokeDialogOpen, setIsRevokeDialogOpen] = useState(false);
  const [promotionDuration, setPromotionDuration] = useState<string>('30');

  const [landlordToModerate, setLandlordToModerate] = useState<UserWithId | null>(null);
  const [moderationMode, setModerationMode] = useState<ModerationActionMode>('active');
  const [moderationPermanent, setModerationPermanent] = useState<boolean>(false);
  const [moderationDaysInput, setModerationDaysInput] = useState<string>('7');

  const landlordsQuery = useMemoFirebase(() => {
    if (!firestore) return null;
    return query(collection(firestore, 'users'), where('role', '==', 'landlord'));
  }, [firestore]);

  const { data: landlords, isLoading: landlordsLoading } = useCollection<UserWithId>(landlordsQuery);

  // Prevent any stuck pointer-events on document.body when dialogs close
  useEffect(() => {
    if (!landlordToModerate && !isPromoteDialogOpen && !isRevokeDialogOpen) {
      const id = window.requestAnimationFrame(() => {
        if (document.body.style.pointerEvents === 'none') {
          document.body.style.pointerEvents = '';
        }
      });
      return () => window.cancelAnimationFrame(id);
    }
  }, [landlordToModerate, isPromoteDialogOpen, isRevokeDialogOpen]);

  const openModerationDialog = (target: UserWithId, initialMode: ModerationActionMode) => {
    window.requestAnimationFrame(() => {
      setLandlordToModerate(target);
      setModerationMode(initialMode);
      setModerationPermanent(false);
      setModerationDaysInput('7');
    });
  };

  const openPromoteDialog = (target: UserWithId) => {
    window.requestAnimationFrame(() => {
      setActionUser(target);
      setPromotionDuration('30');
      setIsPromoteDialogOpen(true);
    });
  };

  const openRevokeDialog = (target: UserWithId) => {
    window.requestAnimationFrame(() => {
      setActionUser(target);
      setIsRevokeDialogOpen(true);
    });
  };

  const ensureLandlordEmailRegistered = async (email?: string) => {
    if (!firestore || !email) return;
    try {
      const landlordsColRef = collection(firestore, 'landlords');
      const existing = await getDocs(query(landlordsColRef, where('username', '==', email)));
      if (existing.empty) {
        await addDoc(landlordsColRef, { username: email });
      }
    } catch (err) {
      console.warn('Could not re-register landlord email during recovery:', err);
    }
  };

  const handleQuickUnblockLandlord = async (target: UserWithId) => {
    if (!firestore) return;
    setUpdatingUserId(target.id);
    const userDocRef = doc(firestore, 'users', target.id);
    try {
      await updateDoc(userDocRef, {
        status: 'active',
        frozenUntil: deleteField(),
        deletedUntil: deleteField(),
      });
      await ensureLandlordEmailRegistered(target.email);
      toast({
        title: 'Landlord Account Unblocked',
        description: `${target.name || target.email} can now sign in and manage properties again.`,
      });
    } catch (serverError: any) {
      console.error('Failed to unblock landlord:', serverError);
      errorEmitter.emit(
        'permission-error',
        new FirestorePermissionError({
          path: userDocRef.path,
          operation: 'update',
          requestResourceData: { status: 'active' },
        })
      );
      toast({ variant: 'destructive', title: 'Unblock Failed', description: serverError?.message });
    } finally {
      setUpdatingUserId(null);
    }
  };

  const handleApplyLandlordModeration = async () => {
    if (!firestore || !landlordToModerate) return;

    const plan = computeModerationPlan({
      mode: moderationMode,
      permanent: moderationPermanent,
      durationDays: Number(moderationDaysInput),
    });

    if (!plan.valid) {
      toast({ variant: 'destructive', title: 'Invalid Duration', description: plan.error });
      return;
    }

    const target = landlordToModerate;
    setUpdatingUserId(target.id);
    const userDocRef = doc(firestore, 'users', target.id);

    try {
      if (plan.status === 'active') {
        await updateDoc(userDocRef, {
          status: 'active',
          frozenUntil: deleteField(),
          deletedUntil: deleteField(),
        });
        await ensureLandlordEmailRegistered(target.email);
        toast({
          title: 'Landlord Restored to Active',
          description: `${target.name || target.email} now has active account access.`,
        });
      } else if (plan.status === 'frozen') {
        await updateDoc(userDocRef, {
          status: 'frozen',
          frozenUntil: plan.untilDate ? Timestamp.fromDate(plan.untilDate) : deleteField(),
          deletedUntil: deleteField(),
        });
        toast({
          title: 'Landlord Frozen',
          description: plan.isPermanent
            ? `${target.name}'s account is frozen until you unblock it.`
            : `${target.name}'s account is frozen for ${plan.durationDays} days.`,
        });
      } else {
        await updateDoc(userDocRef, {
          status: 'deleted',
          frozenUntil: deleteField(),
          deletedUntil: plan.untilDate ? Timestamp.fromDate(plan.untilDate) : deleteField(),
        });
        toast({
          title: 'Landlord Account Deleted / Blocked',
          description: plan.isPermanent
            ? `${target.name}'s account is blocked (can be unblocked anytime).`
            : `${target.name}'s account is deleted/blocked for ${plan.durationDays} days (can be unblocked anytime).`,
        });
      }
      setLandlordToModerate(null);
    } catch (serverError: any) {
      console.error('Failed to update landlord access:', serverError);
      errorEmitter.emit(
        'permission-error',
        new FirestorePermissionError({
          path: userDocRef.path,
          operation: 'update',
          requestResourceData: { status: plan.status },
        })
      );
      toast({ variant: 'destructive', title: 'Update Failed', description: serverError?.message });
    } finally {
      setUpdatingUserId(null);
    }
  };

  const handlePromoteUser = async () => {
    const days = Math.floor(Number(promotionDuration));
    if (!firestore || !actionUser || !Number.isFinite(days) || days <= 0) {
      toast({ variant: 'destructive', title: 'Invalid duration', description: 'Please enter a positive number of days.' });
      return;
    }
    setUpdatingUserId(actionUser.id);
    const userDocRef = doc(firestore, 'users', actionUser.id);
    const expirationDate = addDays(new Date(), days);
    const updateData = {
      isTrusted: true,
      trustedExpires: Timestamp.fromDate(expirationDate),
    };

    try {
      await updateDoc(userDocRef, updateData);
      toast({
        title: 'Landlord Promoted',
        description: `${actionUser.name} is now a Trusted Landlord for ${days} days.`,
      });
      setIsPromoteDialogOpen(false);
      setActionUser(null);
    } catch (serverError: any) {
      console.error('Failed to promote landlord:', serverError);
      errorEmitter.emit(
        'permission-error',
        new FirestorePermissionError({ path: userDocRef.path, operation: 'update', requestResourceData: updateData })
      );
      toast({ variant: 'destructive', title: 'Promotion Failed', description: serverError?.message });
    } finally {
      setUpdatingUserId(null);
    }
  };

  const handleRevokeTrustedStatus = async () => {
    if (!firestore || !actionUser) return;
    setUpdatingUserId(actionUser.id);
    const userDocRef = doc(firestore, 'users', actionUser.id);
    const updateData = {
      isTrusted: deleteField(),
      trustedExpires: deleteField(),
    };

    try {
      await updateDoc(userDocRef, updateData);
      toast({
        title: 'Status Revoked',
        description: `${actionUser.name}'s trusted status has been revoked.`,
      });
      setIsRevokeDialogOpen(false);
      setActionUser(null);
    } catch (serverError: any) {
      console.error('Failed to revoke trusted status:', serverError);
      errorEmitter.emit(
        'permission-error',
        new FirestorePermissionError({ path: userDocRef.path, operation: 'update', requestResourceData: updateData })
      );
      toast({ variant: 'destructive', title: 'Revoke Failed', description: serverError?.message });
    } finally {
      setUpdatingUserId(null);
    }
  };

  const formatShortDate = (date: Date | null) =>
    date
      ? date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
      : '';

  const getStatusBadge = (target: UserWithId) => {
    const access = evaluateAccountAccess(target, new Date());
    if (access.effectiveStatus === 'active') return <Badge variant="default">Active</Badge>;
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

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Users className="h-6 w-6" />
            <CardTitle className="font-headline text-2xl">Manage Landlord Accounts</CardTitle>
          </div>
          <CardDescription>
            Review, promote, freeze/delete by days, or unblock deleted landlord accounts.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Trusted Status</TableHead>
                  <TableHead>Account Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {landlordsLoading && (
                  <TableRow>
                    <TableCell colSpan={5} className="h-24 text-center">
                      Loading...
                    </TableCell>
                  </TableRow>
                )}
                {!landlordsLoading && landlords && landlords.length > 0 ? (
                  landlords.map((landlord) => {
                    const trustedExpDate = toSafeDate(landlord.trustedExpires);
                    const isTrusted = Boolean(landlord.isTrusted && trustedExpDate && trustedExpDate > new Date());
                    const access = evaluateAccountAccess(landlord, new Date());
                    const isRestricted = access.effectiveStatus !== 'active';

                    return (
                      <TableRow
                        key={landlord.id}
                        className={access.effectiveStatus === 'deleted' ? 'bg-destructive/10' : ''}
                      >
                        <TableCell>{landlord.name}</TableCell>
                        <TableCell>{landlord.email}</TableCell>
                        <TableCell>
                          {isTrusted ? (
                            <div className="flex items-center gap-2">
                              <Badge variant="secondary" className="border-yellow-400 text-yellow-500">
                                <Award className="mr-1 h-3 w-3" /> Trusted
                              </Badge>
                              <span className="text-xs text-muted-foreground">
                                (<SubscriptionCountdown expiryTimestamp={landlord.trustedExpires!} />)
                              </span>
                            </div>
                          ) : (
                            <Badge variant="outline">Standard</Badge>
                          )}
                        </TableCell>
                        <TableCell>{getStatusBadge(landlord)}</TableCell>
                        <TableCell className="text-right">
                          {updatingUserId === landlord.id ? (
                            <Loader2 className="h-4 w-4 animate-spin ml-auto" />
                          ) : (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {isRestricted && (
                                <Button
                                  type="button"
                                  size="sm"
                                  onClick={() => handleQuickUnblockLandlord(landlord)}
                                  className="h-7 bg-emerald-600 px-2.5 text-xs font-semibold text-white hover:bg-emerald-500"
                                >
                                  <RotateCcw className="mr-1 h-3 w-3" />
                                  Unblock
                                </Button>
                              )}

                              <DropdownMenu modal={false}>
                                <DropdownMenuTrigger asChild>
                                  <Button variant="ghost" size="icon" aria-label={`Actions for ${landlord.name}`}>
                                    <MoreVertical className="h-4 w-4" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuLabel>Actions</DropdownMenuLabel>
                                  <DropdownMenuSeparator />
                                  {isRestricted && (
                                    <>
                                      <DropdownMenuItem
                                        onSelect={() => handleQuickUnblockLandlord(landlord)}
                                        className="text-emerald-600 font-semibold focus:text-emerald-600"
                                      >
                                        <RotateCcw className="mr-2 h-4 w-4" /> Unblock &amp; Recover
                                      </DropdownMenuItem>
                                      <DropdownMenuSeparator />
                                    </>
                                  )}
                                  {isTrusted ? (
                                    <DropdownMenuItem onSelect={() => openRevokeDialog(landlord)}>
                                      <ShieldOff className="mr-2 h-4 w-4" /> Revoke Trusted Status
                                    </DropdownMenuItem>
                                  ) : (
                                    <DropdownMenuItem onSelect={() => openPromoteDialog(landlord)}>
                                      <Crown className="mr-2 h-4 w-4" /> Promote to Trusted
                                    </DropdownMenuItem>
                                  )}
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem onSelect={() => openModerationDialog(landlord, 'active')}>
                                    <ShieldCheck className="mr-2 h-4 w-4" /> Account Access Settings
                                  </DropdownMenuItem>
                                  <DropdownMenuItem onSelect={() => openModerationDialog(landlord, 'frozen')}>
                                    <Snowflake className="mr-2 h-4 w-4" /> Freeze Account (Choose Days)
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    onSelect={() => openModerationDialog(landlord, 'deleted')}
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
                    <TableCell colSpan={5} className="h-24 text-center">
                      No landlord accounts found.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* Landlord Account Access / Freeze / Delete / Unblock Dialog */}
      <Dialog
        open={Boolean(landlordToModerate)}
        onOpenChange={(open) => {
          if (!open && updatingUserId !== landlordToModerate?.id) {
            setLandlordToModerate(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-headline">Manage Landlord Account Access</DialogTitle>
            <DialogDescription>
              Keep {landlordToModerate?.name || landlordToModerate?.email} active, freeze by days, or delete/block by days. Deleted accounts can be unblocked anytime.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-1">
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
                <span className="text-[11px] text-muted-foreground">No freeze or delete</span>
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
                <span className="text-[11px] text-muted-foreground">Pause access by days</span>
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
                <span className="text-[11px] text-muted-foreground">Timed or permanent</span>
              </button>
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
                    Set Days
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
                    <Label htmlFor="landlord-moderation-days">Duration (in days)</Label>
                    <div className="flex flex-wrap gap-1.5">
                      {QUICK_DAYS.map((d) => (
                        <Button
                          key={d}
                          type="button"
                          size="sm"
                          variant={moderationDaysInput === String(d) ? 'default' : 'outline'}
                          onClick={() => setModerationDaysInput(String(d))}
                          className="h-7 px-2.5 text-xs"
                        >
                          {d}d
                        </Button>
                      ))}
                    </div>
                    <Input
                      id="landlord-moderation-days"
                      type="number"
                      min={1}
                      max={3650}
                      value={moderationDaysInput}
                      onChange={(e) => setModerationDaysInput(e.target.value)}
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setLandlordToModerate(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant={moderationMode === 'deleted' ? 'destructive' : 'default'}
              onClick={handleApplyLandlordModeration}
              disabled={updatingUserId === landlordToModerate?.id}
              className={moderationMode === 'active' ? 'bg-emerald-600 hover:bg-emerald-500 text-white' : ''}
            >
              {updatingUserId === landlordToModerate?.id && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {moderationMode === 'active'
                ? 'Save as Active'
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

      <Dialog open={isPromoteDialogOpen} onOpenChange={setIsPromoteDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Promote to Trusted Landlord</DialogTitle>
            <DialogDescription>
              Grant a trusted badge to {actionUser?.name} for a specific duration.
            </DialogDescription>
          </DialogHeader>
          <div className="grid items-center gap-1.5 py-2">
            <Label htmlFor="promotion-duration">Duration (in days)</Label>
            <Input
              id="promotion-duration"
              type="number"
              value={promotionDuration}
              onChange={(e) => setPromotionDuration(e.target.value)}
              min="1"
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setIsPromoteDialogOpen(false)}>
              Cancel
            </Button>
            <Button type="button" onClick={handlePromoteUser} disabled={updatingUserId === actionUser?.id}>
              {updatingUserId === actionUser?.id && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Promote
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isRevokeDialogOpen} onOpenChange={setIsRevokeDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Revoke Trusted Status</DialogTitle>
            <DialogDescription>
              Are you sure you want to revoke the trusted landlord status for {actionUser?.name}?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setIsRevokeDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleRevokeTrustedStatus}
              disabled={updatingUserId === actionUser?.id}
            >
              {updatingUserId === actionUser?.id && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Revoke
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export default function ManageLandlordsPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const { user, loading: userLoading } = useUser();
  const firestore = useFirestore();

  const landlordsQuery = useMemoFirebase(() => {
    if (!firestore) return null;
    return collection(firestore, 'landlords');
  }, [firestore]);

  const { data: landlords, isLoading: landlordsLoading } = useCollection<Landlord>(landlordsQuery);

  useEffect(() => {
    if (!userLoading && (!user || user.profile?.role !== 'developer')) {
      router.push('/login');
    }
  }, [user, userLoading, router]);

  const form = useForm<RegistrationFormValues>({
    resolver: zodResolver(registrationFormSchema),
    defaultValues: {
      username: '',
    },
  });

  async function onSubmit(values: RegistrationFormValues) {
    setLoading(true);
    if (!firestore) return;
    try {
      if (landlords?.some((dev) => dev.username === values.username)) {
        toast({
          variant: 'destructive',
          title: 'Email exists',
          description: 'This landlord email is already registered.',
        });
        setLoading(false);
        return;
      }

      const landlordsCollection = collection(firestore, 'landlords');
      await addDoc(landlordsCollection, { username: values.username });

      toast({ title: 'Landlord registered successfully!' });
      form.reset();
    } catch (error: any) {
      console.error(error);
      toast({
        variant: 'destructive',
        title: 'Failed to register landlord',
        description: error.message || 'An unexpected error occurred.',
      });
    } finally {
      setLoading(false);
    }
  }

  async function deleteLandlordRegistration(landlordId: string) {
    if (!firestore) return;
    const devDocRef = doc(firestore, 'landlords', landlordId);

    deleteDoc(devDocRef)
      .then(() => {
        toast({ title: 'Landlord registration removed successfully.' });
      })
      .catch((serverError) => {
        console.error('Failed to delete landlord registration:', serverError);
        const permissionError = new FirestorePermissionError({
          path: devDocRef.path,
          operation: 'delete',
        });
        errorEmitter.emit('permission-error', permissionError);
      });
  }

  const isLoading = userLoading || landlordsLoading;

  if (isLoading || !user || user.profile?.role !== 'developer') {
    return (
      <div className="container mx-auto flex min-h-[80vh] items-center justify-center">
        Loading...
      </div>
    );
  }

  return (
    <div className="container mx-auto py-12 animate-in fade-in-0 duration-500">
      <div className="mx-auto max-w-4xl space-y-8">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <UserPlus className="h-6 w-6" />
              <CardTitle className="font-headline text-2xl">Register New Landlord</CardTitle>
            </div>
            <CardDescription>
              Add a new email to the list of authorized landlords who can sign up.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Alert>
              <AlertTitle>How Registration Works</AlertTitle>
              <AlertDescription>
                Adding an email here allows a user to sign up with the &apos;Landlord&apos; role. Their account is created when they complete the sign up form. You can then manage their account below.
              </AlertDescription>
            </Alert>
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="mt-6 space-y-4">
                <FormField
                  control={form.control}
                  name="username"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>New Landlord Email</FormLabel>
                      <FormControl>
                        <Input placeholder="e.g., landlord@email.com" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <Button type="submit" className="w-full" disabled={loading}>
                  {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Add Landlord to Registration List
                </Button>
              </form>
            </Form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Briefcase className="h-6 w-6" />
              <CardTitle className="font-headline text-2xl">Registered Landlord Emails</CardTitle>
            </div>
            <CardDescription>
              List of emails authorized to sign up as landlords. This does not include landlords who self-registered.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {landlords && landlords.length > 0 ? (
                landlords.map((dev) => (
                  <div key={dev.id} className="flex items-center justify-between rounded-md border p-3">
                    <p className="font-mono text-sm">{dev.username}</p>
                    <Button variant="ghost" size="icon" onClick={() => deleteLandlordRegistration(dev.id)}>
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                ))
              ) : (
                <p className="text-center text-sm text-muted-foreground">No landlords pre-registered yet.</p>
              )}
            </div>
          </CardContent>
        </Card>

        <Separator className="my-8" />

        <ManageLandlordAccounts />
      </div>
    </div>
  );
}
