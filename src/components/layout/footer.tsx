
'use client';

import Link from 'next/link';
import { Home, Users } from 'lucide-react';
import { useFirestore, useCollection, useMemoFirebase, useUser } from '@/firebase';
import { collection } from 'firebase/firestore';
import { useAppRelease } from '@/hooks/use-app-release';
import { JoinCommunityCard } from '@/components/join-community-card';

export function Footer() {
  const currentYear = new Date().getFullYear();
  const firestore = useFirestore();
  const { user, loading: userLoading } = useUser();
  const { release } = useAppRelease();

  const canQueryUsers = user?.profile?.role === 'developer';

  const usersQuery = useMemoFirebase(() => {
    if (!firestore || !canQueryUsers) return null;
    return collection(firestore, 'users');
  }, [firestore, canQueryUsers]);

  const { data: users, isLoading: usersDataLoading } = useCollection(usersQuery);

  const isLoading = userLoading || (canQueryUsers && usersDataLoading);
  const userCount = users ? users.length : 0;

  return (
    <footer className="border-t">
      <div className="container mx-auto px-4 py-8">
        <JoinCommunityCard />
        <div className="flex flex-col items-center justify-between gap-6 sm:flex-row">
          <div className="flex flex-col items-center text-center sm:items-start sm:text-left">
            <Link href="/" className="flex items-center gap-2">
              <Home className="h-6 w-6 text-primary" />
              <span className="font-logo text-xl font-bold animate-text-shimmer bg-gradient-to-r from-premium-gradient-start to-premium-gradient-end bg-[length:200%_auto] text-transparent bg-clip-text">
                Stay Nest Kolkata
              </span>
            </Link>
            <p className="font-tagline text-lg text-primary">Category: Housing/Education</p>
          </div>
          <nav className="flex flex-wrap justify-center gap-4 text-sm text-muted-foreground sm:gap-6">
            <Link href="/listings" className="transition-colors hover:text-primary">Listings</Link>
            <Link href="/wishlist" className="transition-colors hover:text-primary">Wishlist</Link>
            <Link href="/watch-earn" className="transition-colors hover:text-primary">Watch &amp; Earn</Link>
            <Link href="/pricing" className="transition-colors hover:text-primary">Pricing</Link>
            <Link href="/download" className="transition-colors hover:text-primary">Download App</Link>
            <Link href="/privacy-policy" className="transition-colors hover:text-primary">Privacy Policy</Link>
          </nav>
        </div>
        <div className="mt-6 border-t pt-6 text-center text-sm text-muted-foreground">
           <div className="flex flex-col items-center justify-center gap-2 sm:flex-row sm:gap-4">
             <p>&copy; {currentYear} Stay Nest Kolkata. All rights reserved.</p>
             <div className="hidden h-4 w-px bg-border sm:block"></div>
             <span className="tabular-nums font-medium text-foreground">App v{release.latestVersion}</span>
             <div className="hidden h-4 w-px bg-border sm:block"></div>
             {canQueryUsers ? (
                isLoading ? (
                  <div className="flex h-5 w-48 items-center justify-center rounded-md bg-muted animate-pulse"></div>
                ) : (
                  <div className="flex items-center gap-1.5 animate-in fade-in duration-500">
                      <Users className="h-4 w-4 text-primary" />
                      <span className="font-bold text-foreground tabular-nums">{userCount}</span>
                      <span>users have joined our community!</span>
                  </div>
                )
             ) : (
                <div className="flex items-center gap-1.5">
                    <Users className="h-4 w-4 text-primary" />
                    <span>Join our growing community!</span>
                </div>
             )}
          </div>
        </div>
      </div>
    </footer>
  );
}
