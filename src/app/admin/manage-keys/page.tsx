'use client';

import { useUser } from '@/firebase/auth/use-user';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useFirestore, useCollection, useMemoFirebase } from '@/firebase';
import { collection, doc, setDoc, serverTimestamp, Timestamp, query, orderBy } from 'firebase/firestore';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { Loader2, KeyRound, Copy, Zap, Crown, Gem, Diamond } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import type { SubscriptionKey, SubscriptionPlanName } from '@/lib/types';
import { formatDistanceToNow, format } from 'date-fns';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { errorEmitter } from '@/firebase/error-emitter';
import { FirestorePermissionError } from '@/firebase/errors';
import { PremiumPlanBadge } from '@/components/premium-badge';

const planOptions: {
  plan: SubscriptionPlanName;
  label: string;
  subtitle: string;
  prefix: string;
  variant: 'bookNow' | 'daily' | 'gradient' | 'goldShine';
}[] = [
  {
    plan: 'Book Now Pass',
    label: 'Book Now Pass (₹19)',
    subtitle: '3 Days • Book Now Button Only',
    prefix: 'BNW-',
    variant: 'bookNow',
  },
  {
    plan: 'Daily Pass',
    label: 'Daily Pass Key',
    subtitle: '1 Day • Full Premium',
    prefix: 'SNK-',
    variant: 'daily',
  },
  {
    plan: '3 Days',
    label: '3 Days Key',
    subtitle: '3 Days • Full Premium',
    prefix: 'SNK-',
    variant: 'gradient',
  },
  {
    plan: '1 Week Plan',
    label: '1 Week Gold Key',
    subtitle: '7 Days • 24K Gold Premium',
    prefix: 'VIP-',
    variant: 'goldShine',
  },
];

const generateClientSideKey = (prefix = 'SNK-'): string => {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let key = prefix;
  for (let i = 0; i < 8; i++) {
    key += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return key;
};

export default function ManageKeysPage() {
  const router = useRouter();
  const { toast } = useToast();
  const { user, loading: userLoading } = useUser();
  const firestore = useFirestore();

  const [isGenerating, setIsGenerating] = useState<SubscriptionPlanName | null>(null);
  const [generatedKey, setGeneratedKey] = useState<{ key: string; planName: SubscriptionPlanName } | null>(null);

  const keysQuery = useMemoFirebase(() => {
    if (!firestore) return null;
    return query(collection(firestore, 'subscription_keys'), orderBy('createdAt', 'desc'));
  }, [firestore]);

  const { data: keys, isLoading: keysLoading } = useCollection<SubscriptionKey>(keysQuery);

  useEffect(() => {
    if (!userLoading && (!user || user.profile?.role !== 'developer')) {
      router.push('/login');
    }
  }, [user, userLoading, router]);

  const handleGenerateKey = async (planName: SubscriptionPlanName, prefix: string) => {
    if (!firestore) return;
    setIsGenerating(planName);
    setGeneratedKey(null);

    const key = generateClientSideKey(prefix);
    const keyDocRef = doc(firestore, 'subscription_keys', key);

    const now = new Date();
    const keyExpires = new Date(now.getTime() + 10 * 60 * 1000); // Key is redeemable for 10 minutes

    const newKeyData = {
      key,
      planName,
      createdAt: serverTimestamp(),
      expiresAt: Timestamp.fromDate(keyExpires),
      status: 'active',
    };

    setDoc(keyDocRef, newKeyData)
      .then(() => {
        setGeneratedKey({ key, planName });
        toast({
          title: 'Key Generated!',
          description: `A new key for ${planName} has been created.`,
        });
        setIsGenerating(null);
      })
      .catch((serverError) => {
        console.error('Failed to generate subscription key:', serverError);
        const permissionError = new FirestorePermissionError({
          path: keyDocRef.path,
          operation: 'create',
          requestResourceData: newKeyData,
        });
        errorEmitter.emit('permission-error', permissionError);
        toast({
          variant: 'destructive',
          title: 'Key Generation Failed',
          description: 'Could not write key to database. Please verify developer permissions.',
        });
        setIsGenerating(null);
      });
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    toast({ title: 'Copied to clipboard!' });
  };

  const isLoading = userLoading || keysLoading;

  if (isLoading || !user || user.profile?.role !== 'developer') {
    return <div className="container mx-auto flex min-h-[80vh] items-center justify-center">Loading...</div>;
  }

  return (
    <div className="container mx-auto py-12 animate-in fade-in-0 duration-500">
      <div className="mx-auto max-w-5xl space-y-8">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <KeyRound className="h-6 w-6 text-primary" />
              <CardTitle className="font-headline text-2xl">Generate Subscription Keys</CardTitle>
            </div>
            <CardDescription>
              Generate one-time use keys valid for 10 minutes — including the ₹19 Book Now Pass (3 Days) and all 3 Premium plans.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {planOptions.map(({ plan, label, subtitle, prefix, variant }) => (
                <div key={plan} className="flex flex-col justify-between rounded-lg border p-4 bg-card gap-3">
                  <div className="space-y-1.5">
                    <PremiumPlanBadge planName={plan} />
                    <p className="font-semibold text-sm pt-1">{label}</p>
                    <p className="text-xs text-muted-foreground">{subtitle}</p>
                  </div>
                  <Button
                    onClick={() => handleGenerateKey(plan, prefix)}
                    disabled={!!isGenerating}
                    variant={variant}
                    className="w-full"
                    size="sm"
                  >
                    {isGenerating === plan ? (
                      <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                    ) : plan === 'Book Now Pass' ? (
                      <Zap className="mr-1.5 h-4 w-4" />
                    ) : plan === '1 Week Plan' ? (
                      <Crown className="mr-1.5 h-4 w-4" />
                    ) : plan === '3 Days' ? (
                      <Gem className="mr-1.5 h-4 w-4" />
                    ) : (
                      <Diamond className="mr-1.5 h-4 w-4" />
                    )}
                    Generate Key
                  </Button>
                </div>
              ))}
            </div>

            {generatedKey && (
              <div className="mt-6 rounded-md border border-dashed bg-muted p-4 text-center space-y-1.5">
                <div className="flex justify-center">
                  <PremiumPlanBadge planName={generatedKey.planName} size="md" />
                </div>
                <p className="text-sm text-muted-foreground pt-1">Your new one-time key:</p>
                <div className="flex items-center justify-center gap-2">
                  <p className="font-mono text-xl font-bold text-primary tracking-wider">{generatedKey.key}</p>
                  <Button size="icon" variant="ghost" onClick={() => copyToClipboard(generatedKey.key)}>
                    <Copy className="h-4 w-4" />
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">This key is valid for 10 minutes.</p>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="font-headline text-2xl">Key Management Log</CardTitle>
            <CardDescription>A log of all generated subscription and Book Now Pass keys.</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Key</TableHead>
                  <TableHead>Plan</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Expires In / Used By</TableHead>
                  <TableHead>Created</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {keys && keys.length > 0 ? (
                  keys.map((k) => {
                    return (
                      <TableRow key={k.id}>
                        <TableCell className="font-mono font-medium">{k.key}</TableCell>
                        <TableCell>
                          <PremiumPlanBadge planName={k.planName} />
                        </TableCell>
                        <TableCell>
                          <Badge variant={k.status === 'active' ? 'default' : k.status === 'used' ? 'secondary' : 'destructive'}>
                            {k.status}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          {k.status === 'used' ? (
                            <span>{k.usedByName || 'N/A'}</span>
                          ) : k.expiresAt && k.expiresAt.toDate() < new Date() ? (
                            <span className="text-destructive">Expired</span>
                          ) : k.expiresAt ? (
                            <span className="text-blue-500">
                              {formatDistanceToNow(k.expiresAt.toDate(), { addSuffix: true })}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">Calculating...</span>
                          )}
                        </TableCell>
                        <TableCell>
                          {k.createdAt ? (
                            format(k.createdAt.toDate(), 'PPP p')
                          ) : (
                            <span className="text-muted-foreground">Pending...</span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })
                ) : (
                  <TableRow>
                    <TableCell colSpan={5} className="h-24 text-center">
                      No keys generated yet.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
