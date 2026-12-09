
'use client';
import { useUser } from '@/firebase/auth/use-user';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import Link from 'next/link';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Users, History, Home, UserCog, KeyRound, Briefcase, Award, ClipboardList, Crown, Star, Save, Loader2, QrCode, Film, Mail, Coins, Tv } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { useFirestore } from '@/firebase';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { useToast } from '@/hooks/use-toast';
import { useCeoNames, broadcastCeoNames } from '@/hooks/use-ceo-names';
import { AdminReleaseManager } from '@/components/admin-release-manager';

export default function AdminPage() {
    const { user, loading } = useUser();
    const router = useRouter();
    const firestore = useFirestore();
    const { toast } = useToast();
    const { ceoNames } = useCeoNames();

    const [ceoInput, setCeoInput] = useState(ceoNames || '');
    const [isSavingCeo, setIsSavingCeo] = useState(false);

    useEffect(() => {
        if (ceoNames) {
            setCeoInput(ceoNames);
        }
    }, [ceoNames]);

    useEffect(() => {
        if (!loading && (!user || user.profile?.role !== 'developer')) {
            router.push('/login');
        }
    }, [user, loading, router]);

    const handleSaveCeoNames = async (e: React.FormEvent) => {
        e.preventDefault();
        const trimmed = ceoInput.trim();
        if (!trimmed) {
            toast({
                variant: 'destructive',
                title: 'CEO Name Required',
                description: 'Please enter at least one CEO name before saving.',
            });
            return;
        }
        if (!firestore) return;

        const previousNames = ceoNames;
        // Reflect immediately in header and local cache (0ms latency)
        broadcastCeoNames(trimmed);
        setIsSavingCeo(true);
        try {
            const brandingRef = doc(firestore, 'app_settings', 'branding');
            await setDoc(
                brandingRef,
                {
                    ceoNames: trimmed,
                    updatedAt: serverTimestamp(),
                    updatedBy: user?.profile?.email || user?.email || 'developer',
                },
                { merge: true }
            );
            toast({
                title: 'CEO Names Updated!',
                description: `Live header badge now shows: CEO - ${trimmed}`,
            });
        } catch (error: any) {
            console.error('Failed to update CEO names:', error);
            if (previousNames) {
                broadcastCeoNames(previousNames);
            }
            toast({
                variant: 'destructive',
                title: 'Update Failed',
                description: error?.message || 'Could not save CEO names. Please check your permissions.',
            });
        } finally {
            setIsSavingCeo(false);
        }
    };

    if (loading || !user || user.profile?.role !== 'developer') {
        return <div className="container mx-auto flex min-h-[80vh] items-center justify-center">Loading...</div>;
    }

    return (
        <div className="container mx-auto py-12 animate-in fade-in-0 duration-500">
            <h1 className="font-headline text-4xl font-bold">Admin Dashboard</h1>
            <p className="mt-2 text-lg text-muted-foreground">
                Welcome, developer! Here you can manage listings, users, developers, branding, releases, and view activity.
            </p>

            {/* Real-time Change CEO Names Section */}
            <Card className="mt-8 border-amber-500/30 bg-gradient-to-br from-card via-card to-amber-500/5 shadow-md">
                <CardHeader className="pb-4">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex items-center gap-2.5">
                            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-500/15 text-amber-500">
                                <Crown className="h-5 w-5" />
                            </div>
                            <div>
                                <CardTitle className="font-headline text-xl">Change CEO Names</CardTitle>
                                <CardDescription>
                                    Updates in real time across the website header for all visitors and users.
                                </CardDescription>
                            </div>
                        </div>
                        <div className="flex items-center gap-2">
                            <span className="text-xs text-muted-foreground">Live Preview:</span>
                            <Badge variant="vip" className="cursor-default whitespace-nowrap">
                                <Crown className="mr-1 h-3 w-3" />
                                CEO - {ceoInput.trim() || ceoNames || '...'}
                            </Badge>
                        </div>
                    </div>
                </CardHeader>
                <CardContent>
                    <form onSubmit={handleSaveCeoNames} className="flex flex-col gap-3 sm:flex-row sm:items-end">
                        <div className="flex-1 space-y-1.5">
                            <Label htmlFor="ceo-names-input">CEO Name(s)</Label>
                            <Input
                                id="ceo-names-input"
                                value={ceoInput}
                                onChange={(e) => setCeoInput(e.target.value)}
                                placeholder="e.g., Alok Nayak & Braj"
                                maxLength={80}
                            />
                        </div>
                        <Button type="submit" disabled={isSavingCeo || !ceoInput.trim()} className="sm:w-auto w-full">
                            {isSavingCeo ? (
                                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            ) : (
                                <Save className="mr-2 h-4 w-4" />
                            )}
                            Save CEO Names
                        </Button>
                    </form>
                </CardContent>
            </Card>

            {/* Real-time App Version, Update Popup & Download/Share Manager */}
            <AdminReleaseManager />

            <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
                 <Card className="hover:shadow-lg transition-shadow border-amber-500/45 bg-gradient-to-br from-card to-amber-500/[0.06]">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Watch &amp; Earn Rewards</CardTitle>
                        <Tv className="h-4 w-4 text-amber-500" />
                    </CardHeader>
                    <CardContent>
                        <p className="text-xs text-muted-foreground">
                            Add ad-style reward videos, set coin rewards, and edit subscription card coin prices.
                        </p>
                        <Button asChild className="mt-4 bg-amber-500 text-neutral-950 font-bold hover:bg-amber-400">
                            <Link href="/admin/watch-earn">Open Watch &amp; Earn</Link>
                        </Button>
                    </CardContent>
                </Card>
                 <Card className="hover:shadow-lg transition-shadow border-amber-500/45 bg-gradient-to-br from-card to-amber-500/[0.06]">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">User Coins &amp; Subscriptions</CardTitle>
                        <Coins className="h-4 w-4 text-amber-500" />
                    </CardHeader>
                    <CardContent>
                        <p className="text-xs text-muted-foreground">
                            Send any amount of coins in 1 click, deduct coins, and remove user subscriptions instantly.
                        </p>
                        <Button asChild className="mt-4">
                            <Link href="/admin/manage-coins">Manage Coins &amp; Plans</Link>
                        </Button>
                    </CardContent>
                </Card>
                 <Card className="hover:shadow-lg transition-shadow border-amber-500/30">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Subscription Purchases</CardTitle>
                        <QrCode className="h-4 w-4 text-amber-500" />
                    </CardHeader>
                    <CardContent>
                        <p className="text-xs text-muted-foreground">
                            Manage UPI QR scanner, inspect payment receipts, and send keys or activate plans.
                        </p>
                        <Button asChild className="mt-4">
                            <Link href="/admin/subscription-purchases">Open Subscription Purchases</Link>
                        </Button>
                    </CardContent>
                </Card>
                 <Card className="hover:shadow-lg transition-shadow border-amber-500/30">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Ad Management (Mixed Ads)</CardTitle>
                        <Film className="h-4 w-4 text-amber-500" />
                    </CardHeader>
                    <CardContent>
                        <p className="text-xs text-muted-foreground">
                            Add multiple pre-launch video ads and play them in a random mixed rotation.
                        </p>
                        <Button asChild className="mt-4">
                            <Link href="/admin/ads">Open Ad Manager</Link>
                        </Button>
                    </CardContent>
                </Card>
                 <Card className="hover:shadow-lg transition-shadow border-amber-500/30">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Email &amp; SMS Notifications</CardTitle>
                        <Mail className="h-4 w-4 text-amber-500" />
                    </CardHeader>
                    <CardContent>
                        <p className="text-xs text-muted-foreground">
                            Change developer sending email, manage subscribers, and send Gmail/SMS alerts.
                        </p>
                        <Button asChild className="mt-4">
                            <Link href="/admin/notifications">Open Notifications</Link>
                        </Button>
                    </CardContent>
                </Card>
                 <Card className="hover:shadow-lg transition-shadow">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Top Deals</CardTitle>
                        <Star className="h-4 w-4 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                        <p className="text-xs text-muted-foreground">
                            View sponsored, App&apos;s Choice, and highly-rated properties.
                        </p>
                            <Button asChild className="mt-4">
                            <Link href="/admin/top-deals">View Top Deals</Link>
                        </Button>
                    </CardContent>
                </Card>
                 <Card className="hover:shadow-lg transition-shadow">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Sponsored Properties</CardTitle>
                        <Crown className="h-4 w-4 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                        <p className="text-xs text-muted-foreground">
                            View properties marked as "Sponsored".
                        </p>
                            <Button asChild className="mt-4">
                            <Link href="/admin/sponsored-properties">View Properties</Link>
                        </Button>
                    </CardContent>
                </Card>
                 <Card className="hover:shadow-lg transition-shadow">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">App's Choice Properties</CardTitle>
                        <Award className="h-4 w-4 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                        <p className="text-xs text-muted-foreground">
                            View properties marked as "App's Choice".
                        </p>
                         <Button asChild className="mt-4">
                            <Link href="/admin/app-choice-properties">View Properties</Link>
                        </Button>
                    </CardContent>
                </Card>
                 <Card className="hover:shadow-lg transition-shadow">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Agent Visit Requests</CardTitle>
                        <ClipboardList className="h-4 w-4 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                        <p className="text-xs text-muted-foreground">
                            View and manage requests from premium users.
                        </p>
                         <Button asChild className="mt-4">
                            <Link href="/admin/agent-requests">View Requests</Link>
                        </Button>
                    </CardContent>
                </Card>
                 <Card className="hover:shadow-lg transition-shadow">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Manage Users</CardTitle>
                        <Users className="h-4 w-4 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                         <p className="text-xs text-muted-foreground">
                            View all student users and their subscriptions.
                        </p>
                        <Button asChild className="mt-4" variant="outline">
                            <Link href="/admin/users">View Users</Link>
                        </Button>
                    </CardContent>
                </Card>
                <Card className="hover:shadow-lg transition-shadow">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Manage Developers</CardTitle>
                        <UserCog className="h-4 w-4 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                         <p className="text-xs text-muted-foreground">
                            Register new developer usernames.
                        </p>
                        <Button asChild className="mt-4" variant="outline">
                            <Link href="/admin/manage-developers">Go to Developers</Link>
                        </Button>
                    </CardContent>
                </Card>
                 <Card className="hover:shadow-lg transition-shadow">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Manage Landlords</CardTitle>
                        <Briefcase className="h-4 w-4 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                         <p className="text-xs text-muted-foreground">
                            Register new landlord usernames.
                        </p>
                        <Button asChild className="mt-4" variant="outline">
                            <Link href="/admin/manage-landlords">Go to Landlords</Link>
                        </Button>
                    </CardContent>
                </Card>
                 <Card className="hover:shadow-lg transition-shadow">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Manage Subscription Keys</CardTitle>
                        <KeyRound className="h-4 w-4 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                         <p className="text-xs text-muted-foreground">
                            Generate and track student subscription keys.
                        </p>
                        <Button asChild className="mt-4" variant="outline">
                           <Link href="/admin/manage-keys">Go to Keys</Link>
                        </Button>
                    </CardContent>
                </Card>
                 <Card className="hover:shadow-lg transition-shadow">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Manage Properties</CardTitle>
                        <Home className="h-4 w-4 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                        <p className="text-xs text-muted-foreground">
                            Add, edit, or remove property listings.
                        </p>
                         <Button asChild className="mt-4">
                            <Link href="/admin/properties/new">Add New Property</Link>
                        </Button>
                    </CardContent>
                </Card>
                <Card className="hover:shadow-lg transition-shadow">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Developer Login Activity</CardTitle>
                        <History className="h-4 w-4 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                         <p className="text-xs text-muted-foreground">
                            View developer login records.
                        </p>
                        <Button asChild className="mt-4" variant="outline">
                           <Link href="/admin/activity-log">View Logs</Link>
                        </Button>
                    </CardContent>
                </Card>
                 <Card className="hover:shadow-lg transition-shadow">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Landlord Login Activity</CardTitle>
                        <History className="h-4 w-4 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                         <p className="text-xs text-muted-foreground">
                            View landlord login records.
                        </p>
                        <Button asChild className="mt-4" variant="outline">
                           <Link href="/admin/landlord-activity-log">View Logs</Link>
                        </Button>
                    </CardContent>
                </Card>
                 <Card className="hover:shadow-lg transition-shadow">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">User Login Activity</CardTitle>
                        <History className="h-4 w-4 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                         <p className="text-xs text-muted-foreground">
                            View student user login records.
                        </p>
                        <Button asChild className="mt-4" variant="outline">
                           <Link href="/admin/user-activity-log">View Logs</Link>
                        </Button>
                    </CardContent>
                </Card>
            </div>
        </div>
    );
}
    

    
