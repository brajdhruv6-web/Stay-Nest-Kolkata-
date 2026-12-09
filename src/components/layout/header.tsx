
'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTrigger, SheetHeader, SheetTitle, SheetDescription, SheetClose } from '@/components/ui/sheet';
import { Heart, Coins, Building, LogOut, User, Crown, Star, UserCog, Briefcase, LayoutDashboard, Award, Download } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useUser } from '@/firebase/auth/use-user';
import { signOut } from '@/lib/firebase/auth';
import { useToast } from '@/hooks/use-toast';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Skeleton } from '../ui/skeleton';
import { useAuth, useFirestore } from '@/firebase';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { differenceInCalendarDays, format } from 'date-fns';
import SubscriptionCountdown from '../subscription-countdown';
import { Clock } from 'lucide-react';
import { Badge } from '../ui/badge';
import { Separator } from '@/components/ui/separator';
import { Notifications } from './Notifications';
import { useCeoNames } from '@/hooks/use-ceo-names';
import { BrandPremiumTag, PremiumPlanBadge } from '../premium-badge';
import { attachGmailAuthCleanup, clearGmailAccessToken } from '@/lib/gmail-auth';
import {
  syncSubscriptionForAutoAlerts,
  triggerSubscriptionEmailAlert,
} from '@/lib/email-notifications';
import { LocationBadge } from '../location-badge';
import { triggerRouteLoading } from '../navigation-progress';


const navLinks = [
  { href: '/wishlist', label: 'Wishlist', icon: Heart, iconClassName: 'text-primary' },
  { href: '/watch-earn', label: 'Watch & Earn', icon: Coins, iconClassName: 'text-amber-500' },
  { href: '/pricing', label: 'Pricing', icon: Star, iconClassName: 'text-golden' },
  { href: '/download', label: 'Download App', icon: Download, iconClassName: 'text-primary' },
];

export function Header({ initialCeoNames }: { initialCeoNames?: string | null }) {
  const pathname = usePathname();
  const router = useRouter();
  const { toast } = useToast();
  const { user, loading } = useUser();
  const auth = useAuth();
  const firestore = useFirestore();
  const { ceoNames } = useCeoNames(initialCeoNames);

  useEffect(() => {
    attachGmailAuthCleanup(auth);
  }, [auth]);
  const [isScrolled, setIsScrolled] = useState(false);
  const [isClient, setIsClient] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [landlordUsername, setLandlordUsername] = useState<string|null>(null);

  const navigateWithLoader = (href: string) => {
    if (pathname !== href) {
      triggerRouteLoading(href);
    }
    router.push(href);
  };
  
  const prevUserRef = useRef<typeof user | undefined>(undefined);
  useEffect(() => {
    prevUserRef.current = user;
  });
  const prevUser = prevUserRef.current;

  useEffect(() => {
    setIsClient(true);
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 10);
    };
    window.addEventListener('scroll', handleScroll);
    if (typeof window !== 'undefined') {
        setLandlordUsername(sessionStorage.getItem('landlordUsername'));
    }
    return () => {
      window.removeEventListener('scroll', handleScroll);
    };
  }, []);

  useEffect(() => {
    if (isClient && prevUser && !user) {
        const reason = sessionStorage.getItem('signout_reason');
        if (reason) {
            toast({
                variant: 'destructive',
                title: 'You Have Been Signed Out',
                description: reason,
                duration: 8000,
            });
            sessionStorage.removeItem('signout_reason');
        }
        return;
    }

    if (loading || !user || !user.profile) return;
    
    const { profile } = user;
    const prevProfile = prevUser?.profile;
    const now = new Date();

    const wasSubscribedInPrevRender = !!(prevProfile?.subscriptionPlan && prevProfile.subscriptionExpires);
    const isNowUnsubscribed = !profile.subscriptionPlan || (profile.subscriptionExpires && profile.subscriptionExpires.toDate() < now);
    const userEmail = user.email || profile.email;
    const todayKey = now.toISOString().slice(0, 10);

    // Register every signed-in user in the 24/7 server auto-dispatch pool (daily 2x digests & new listing alerts)
    if (userEmail) {
        const contactSyncKey = `user_autosync_${user.uid}_${profile.phoneNumber || ''}`;
        if (sessionStorage.getItem(contactSyncKey) !== 'true') {
            sessionStorage.setItem(contactSyncKey, 'true');
            void user.getIdToken().then((idToken) => {
                if (!idToken) return;
                void fetch('/api/notifications/auto-dispatch', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'x-firebase-id-token': idToken,
                    },
                    body: JSON.stringify({
                        action: 'sync_subscribers',
                        subscribers: [
                            {
                                email: userEmail,
                                name: profile.name,
                                ...(profile.phoneNumber ? { phone: profile.phoneNumber } : {}),
                            },
                        ],
                    }),
                }).catch(() => {});
            }).catch(() => {});
        }
    }

    // Register user's subscription with server auto-scheduler for 24/7 unattended expiry alerts
    if (userEmail && profile.subscriptionPlan && profile.subscriptionExpires) {
        const expMs = profile.subscriptionExpires.toDate().getTime();
        const syncKey = `sub_autosync_${user.uid}_${expMs}`;
        if (sessionStorage.getItem(syncKey) !== 'true') {
            sessionStorage.setItem(syncKey, 'true');
            void syncSubscriptionForAutoAlerts({
                firebaseUser: user,
                userEmail,
                userName: profile.name,
                planName: profile.subscriptionPlan,
                expiresAtMs: expMs,
            });
        }
    }

    const dispatchSubEmailOnce = (status: 'expired' | 'expiring', daysRemaining?: number) => {
        if (!firestore || !userEmail) return;
        const emailSentKey = `sub_email_${status}_${user.uid}_${todayKey}`;
        try {
            if (localStorage.getItem(emailSentKey) === 'true') return;
            localStorage.setItem(emailSentKey, 'true');
        } catch (err) {
            console.error('Failed to read subscription email dedup flag:', err);
        }
        void triggerSubscriptionEmailAlert({
            firestore,
            firebaseUser: user,
            userName: profile.name,
            userEmail,
            planName: profile.subscriptionPlan || prevProfile?.subscriptionPlan || 'Premium',
            status,
            daysRemaining,
        });
    };
    
    if (wasSubscribedInPrevRender && isNowUnsubscribed) {
        toast({
            variant: 'destructive',
            title: 'Subscription Expired',
            description: 'Your plan has ended. Please renew to keep premium features.',
            duration: 10000,
        });
        sessionStorage.setItem(`sub_notif_expired_${user.uid}`, 'true');
        dispatchSubEmailOnce('expired');
        return; 
    }
    
    const hasExpiredSubscription = profile.subscriptionPlan && profile.subscriptionExpires && profile.subscriptionExpires.toDate() < now;
    if (hasExpiredSubscription) {
        const expirationNotifiedKey = `sub_notif_expired_${user.uid}`;
        if (sessionStorage.getItem(expirationNotifiedKey) !== 'true') {
            toast({
                variant: 'destructive',
                title: 'Subscription Expired',
                description: 'Your plan has ended. Please renew to keep premium features.',
                duration: 10000,
            });
            sessionStorage.setItem(expirationNotifiedKey, 'true');
        }
        dispatchSubEmailOnce('expired');
    }

    const isCurrentlySubscribed = profile.subscriptionPlan && profile.subscriptionExpires && profile.subscriptionExpires.toDate() > now;
    if (isCurrentlySubscribed) {
        const expiryDate = profile.subscriptionExpires!.toDate();
        const daysUntilExpiry = differenceInCalendarDays(expiryDate, now);
        
        if (daysUntilExpiry <= 3) {
            const dailyNotificationKey = `sub_notif_expiring_${user.uid}_${now.toDateString()}`;
            
            if (sessionStorage.getItem(dailyNotificationKey) !== 'true') {
                let message;
                if (daysUntilExpiry < 0) {
                } else if (daysUntilExpiry === 0) {
                    message = `Your ${profile.subscriptionPlan} plan expires today!`;
                } else if (daysUntilExpiry === 1) {
                    message = `Your ${profile.subscriptionPlan} plan expires tomorrow.`;
                } else {
                    message = `Your ${profile.subscriptionPlan} plan expires in ${daysUntilExpiry} days.`;
                }

                if (message) {
                    toast({
                        title: 'Subscription Expiring Soon!',
                        description: message,
                        duration: 10000,
                    });
                    sessionStorage.setItem(dailyNotificationKey, 'true');
                }
            }
            if (daysUntilExpiry >= 0) {
                dispatchSubEmailOnce('expiring', daysUntilExpiry);
            }
        }
    }
  }, [user, loading, prevUser, toast, isClient, firestore]);


  const now = new Date();
  const hasSubscription = Boolean(
    user?.profile?.subscriptionPlan &&
    user?.profile?.subscriptionExpires &&
    user.profile.subscriptionExpires.toDate() > now &&
    user.profile.status !== 'frozen'
  );
  const hasFullPremium = Boolean(
    hasSubscription &&
    user?.profile?.subscriptionPlan &&
    ['Daily Pass', '3 Days', '1 Week Plan'].includes(user.profile.subscriptionPlan)
  );
  const hasBookNowPass = Boolean(
    user?.profile?.bookNowExpires &&
    user.profile.bookNowExpires.toDate() > now &&
    user.profile.status !== 'frozen'
  );

  const isLandlord = user?.profile?.role === 'landlord';
  const isDeveloper = user?.profile?.role === 'developer';
  const isTrustedLandlord = isLandlord && user?.profile?.isTrusted && user.profile.trustedExpires && user.profile.trustedExpires.toDate() > now;


  const handleSignOut = async () => {
    try {
      if (!auth) return;
      clearGmailAccessToken();
      await signOut(auth);
      toast({ title: 'Signed out successfully.' });
      router.push('/');
    } catch (error) {
      console.error('Failed to sign out:', error);
      toast({ variant: 'destructive', title: 'Failed to sign out.' });
    }
  };

  const navItems = navLinks.map(({ href, label, icon: Icon, iconClassName }) => (
    <Link
      key={href}
      href={href}
      className={cn(
        'flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-all hover:bg-accent hover:text-accent-foreground whitespace-nowrap',
        pathname === href ? 'bg-accent text-accent-foreground' : 'text-muted-foreground'
      )}
    >
      <Icon className={cn('h-4 w-4', iconClassName)} />
      <span className='hidden lg:inline'>{label}</span>
    </Link>
  ));

  return (
    <header className={cn(
        "sticky top-0 z-50 w-full border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 transition-shadow",
        isScrolled && "shadow-lg"
      )}>
      <div className="container mx-auto flex h-16 items-center justify-between gap-2 px-3 sm:px-4">
        <Link href="/" className="flex items-center gap-2 sm:gap-3 min-w-0 shrink">
          <div className="grid min-w-0">
            <div className="flex items-center gap-1.5 sm:gap-2 flex-nowrap">
              <span className="font-logo text-lg sm:text-xl leading-none font-bold animate-text-shimmer bg-gradient-to-r from-premium-gradient-start to-premium-gradient-end bg-[length:200%_auto] text-transparent bg-clip-text whitespace-nowrap truncate">
                Stay Nest Kolkata
              </span>
              {isClient && hasFullPremium && (
                <BrandPremiumTag planName={user?.profile?.subscriptionPlan} />
              )}
            </div>
            <p className="font-tagline text-xs sm:text-sm text-muted-foreground truncate">Category: Housing/Education</p>
          </div>
        </Link>
        
        {/* Desktop navigation and user actions */}
        <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            <nav className="hidden lg:flex items-center gap-1">
              {navItems}
              {isClient && isDeveloper && (
                 <Link
                  href="/admin"
                  className={cn(
                    'flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-all hover:bg-accent hover:text-accent-foreground whitespace-nowrap',
                    pathname.startsWith('/admin') ? 'bg-accent text-accent-foreground' : 'text-muted-foreground'
                  )}
                >
                  <Crown className="h-4 w-4 text-primary" />
                  <span>Admin</span>
                </Link>
              )}
            </nav>

            {ceoNames ? (
              <Badge variant="vip" className="cursor-default whitespace-nowrap hidden xl:inline-flex">
                <Crown className="mr-1 h-3 w-3" />
                CEO - {ceoNames}
              </Badge>
            ) : (
              <Skeleton className="h-6 w-36 rounded-full hidden xl:block" />
            )}

            <div className="flex items-center gap-1.5 sm:gap-2">
              {isClient && (
                <Link
                  href="/watch-earn"
                  data-testid="header-coin-badge"
                  aria-label="Your Stay Nest Coins - Open Watch & Earn"
                  title="Watch & Earn Coins"
                  className="coin-badge-transparent group inline-flex h-8 sm:h-9 shrink-0 items-center gap-1 sm:gap-1.5 px-1.5 sm:px-2 transition-transform duration-200 hover:scale-105 active:scale-95"
                >
                  <Coins className="coin-icon-glint h-4 w-4 sm:h-[18px] sm:w-[18px] text-amber-500 dark:text-amber-400 stroke-[2.3]" />
                  <span className="coin-text-shine text-sm sm:text-[15px] font-extrabold tracking-tight tabular-nums leading-none">
                    {user
                      ? Math.max(0, Math.floor(Number(user.profile?.coins || 0))).toLocaleString('en-IN')
                      : '0'}
                  </span>
                </Link>
              )}
              <Notifications />
              <div className="hidden lg:flex items-center gap-2">
              {loading || !isClient ? (
                <Skeleton className="h-10 w-32 rounded-lg" />
              ) : user ? (
                <>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="secondary" className="gap-2">
                        {isDeveloper ? (
                          <Badge variant="vip">
                            <Crown className="mr-1 h-3 w-3" />
                            Developer
                          </Badge>
                        ) : hasSubscription ? (
                            <PremiumPlanBadge planName={user.profile?.subscriptionPlan} />
                        ) : hasBookNowPass ? (
                            <PremiumPlanBadge planName="Book Now Pass" />
                        ) : isLandlord ? (
                            <div className='flex items-center gap-2'>
                            {isTrustedLandlord && <Award className="h-4 w-4 text-yellow-400" />}
                            <Briefcase className="h-4 w-4" />
                            </div>
                        ) : (
                            <User className="h-4 w-4" />
                        )}
                        <span className="truncate max-w-[150px] font-logo font-bold text-lg">{ isLandlord ? (landlordUsername || user.profile?.name || user.email) : (user.profile?.name || user.email) }</span>
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-60">
                      <DropdownMenuLabel>My Account</DropdownMenuLabel>
                      <DropdownMenuSeparator />
                      
                      {!isLandlord && (
                        <DropdownMenuItem onClick={() => navigateWithLoader('/my-account')}>
                            <UserCog className="mr-2 h-4 w-4" />
                            <span>Account & Bookings</span>
                        </DropdownMenuItem>
                      )}

                      {hasSubscription && user.profile?.subscriptionExpires && (
                          <>
                              <DropdownMenuSeparator />
                              <div className="px-2 py-1.5">
                                  <PremiumPlanBadge planName={user.profile.subscriptionPlan} size="md" />
                              </div>
                              <DropdownMenuItem disabled className="!opacity-100 !cursor-default focus:bg-transparent">
                                  <Clock className="mr-2 h-4 w-4 text-muted-foreground" />
                                  <SubscriptionCountdown expiryTimestamp={user.profile.subscriptionExpires} />
                              </DropdownMenuItem>
                          </>
                      )}
                      {hasBookNowPass && user.profile?.bookNowExpires && user.profile?.subscriptionPlan !== 'Book Now Pass' && (
                          <>
                              <DropdownMenuSeparator />
                              <div className="px-2 py-1.5">
                                  <PremiumPlanBadge planName="Book Now Pass" size="md" />
                              </div>
                              <DropdownMenuItem disabled className="!opacity-100 !cursor-default focus:bg-transparent">
                                  <Clock className="mr-2 h-4 w-4 text-muted-foreground" />
                                  <SubscriptionCountdown expiryTimestamp={user.profile.bookNowExpires} />
                              </DropdownMenuItem>
                          </>
                      )}
                      {isTrustedLandlord && user.profile?.trustedExpires && (
                          <>
                              <DropdownMenuSeparator />
                              <div className="px-2 py-1.5">
                                  <Badge variant="secondary" className="border-yellow-400 text-yellow-400">
                                      <Award className="mr-1 h-3 w-3" />
                                      Trusted Landlord
                                  </Badge>
                              </div>
                              <DropdownMenuItem disabled className="!opacity-100 !cursor-default focus:bg-transparent">
                                  <Clock className="mr-2 h-4 w-4 text-muted-foreground" />
                                  <SubscriptionCountdown expiryTimestamp={user.profile.trustedExpires} />
                              </DropdownMenuItem>
                          </>
                      )}
                      <DropdownMenuSeparator />
                      {isLandlord && (
                        <DropdownMenuItem onClick={() => navigateWithLoader('/my-properties')}>
                          <LayoutDashboard className="mr-2 h-4 w-4" />
                          <span>Dashboard</span>
                        </DropdownMenuItem>
                      )}
                      {!isLandlord && (
                        <DropdownMenuItem onClick={() => navigateWithLoader('/wishlist')}>
                          <Heart className="mr-2 h-4 w-4 text-primary" />
                          <span>Wishlist</span>
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem onClick={() => navigateWithLoader('/watch-earn')}>
                        <Coins className="mr-2 h-4 w-4 text-amber-500" />
                        <span className="flex-1">Watch &amp; Earn</span>
                        <span className="ml-2 rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-amber-600 dark:text-amber-400">
                          {Math.max(0, Math.floor(Number(user.profile?.coins || 0)))}
                        </span>
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => navigateWithLoader('/pricing')}>
                        <Star className="mr-2 h-4 w-4 text-golden" />
                        <span>Pricing</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => navigateWithLoader('/download')}>
                        <Download className="mr-2 h-4 w-4" />
                        <span>Download App</span>
                      </DropdownMenuItem>
                      {isDeveloper && (
                        <DropdownMenuItem onClick={() => navigateWithLoader('/admin')}>
                          <Crown className="mr-2 h-4 w-4 text-primary" />
                          <span>Admin</span>
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={handleSignOut}>
                        <LogOut className="mr-2 h-4 w-4" />
                        <span>Sign out</span>
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </>
              ) : (
                <>
                  <Link href="/login">
                    <Button variant="ghost">Sign In</Button>
                  </Link>
                  <Link href="/signup">
                    <Button>Sign Up</Button>
                  </Link>
                </>
              )}
              </div>
              {/* Animated 3-lines menu visible on every device (mobile, iPad, and desktop) */}
              <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
                <SheetTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label="Open menu"
                    className="group relative overflow-hidden transition-all duration-200 hover:border-primary/50 hover:bg-primary/5 active:scale-95"
                  >
                    <span className="flex h-4 w-5 flex-col items-center justify-between" aria-hidden="true">
                      <span
                        className={cn(
                          'h-0.5 w-full rounded-full bg-foreground transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]',
                          menuOpen ? 'translate-y-[7px] rotate-45 bg-primary' : 'group-hover:bg-primary'
                        )}
                      />
                      <span
                        className={cn(
                          'h-0.5 w-full rounded-full bg-foreground transition-all duration-200 ease-out',
                          menuOpen ? 'scale-x-0 opacity-0' : 'group-hover:w-3.5 group-hover:bg-primary'
                        )}
                      />
                      <span
                        className={cn(
                          'h-0.5 w-full rounded-full bg-foreground transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]',
                          menuOpen ? '-translate-y-[7px] -rotate-45 bg-primary' : 'group-hover:bg-primary'
                        )}
                      />
                    </span>
                    <span className="sr-only">Open menu</span>
                  </Button>
                </SheetTrigger>
              <SheetContent
                side="right"
                className="flex flex-col p-0"
                onOpenAutoFocus={(e) => e.preventDefault()}
              >
                <div className="animate-menu-item border-b p-6" style={{ animationDelay: '30ms' }}>
                  <SheetHeader className="p-0 text-left mb-4">
                    <SheetTitle className="sr-only">Menu</SheetTitle>
                    <SheetDescription className="sr-only">Main navigation and account options.</SheetDescription>
                  </SheetHeader>
                  <SheetClose asChild>
                    <Link href="/" className="flex items-center gap-3">
                      <div className="grid">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-logo text-xl leading-none font-bold animate-text-shimmer bg-gradient-to-r from-premium-gradient-start to-premium-gradient-end bg-[length:200%_auto] text-transparent bg-clip-text">
                            Stay Nest Kolkata
                          </span>
                          {isClient && hasFullPremium && (
                            <BrandPremiumTag planName={user?.profile?.subscriptionPlan} />
                          )}
                        </div>
                        <p className="font-tagline text-sm text-muted-foreground">Category: Housing/Education</p>
                      </div>
                    </Link>
                  </SheetClose>
                  <div className="mt-4 border-t pt-4">
                      {ceoNames ? (
                        <Badge variant="vip" className="w-full justify-center">
                            <Crown className="mr-1 h-3 w-3" />
                            CEO - {ceoNames}
                        </Badge>
                      ) : (
                        <Skeleton className="h-6 w-full rounded-full" />
                      )}
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto p-6">
                  {isClient && (
                    <div className="mb-5">
                      <div className="animate-menu-item" style={{ animationDelay: '70ms' }}>
                        <LocationBadge variant="menu" />
                      </div>
                    </div>
                  )}
                  <nav className="flex flex-col gap-1.5">
                    {navLinks.map(({ href, label, icon: Icon, iconClassName }, index) => (
                      <div
                        key={href}
                        className="animate-menu-item"
                        style={{ animationDelay: `${145 + index * 35}ms` }}
                      >
                        <SheetClose asChild>
                          <Link
                            href={href}
                            className={cn(
                              'group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-muted-foreground transition-all duration-200 hover:translate-x-0.5 hover:bg-accent hover:text-primary',
                              pathname === href && 'bg-accent text-primary font-semibold'
                            )}
                          >
                            <Icon className={cn('h-4 w-4 transition-transform duration-200 group-hover:scale-110', iconClassName)} />
                            <span>{label}</span>
                          </Link>
                        </SheetClose>
                      </div>
                    ))}
                    {isClient && user && !isLandlord && !isDeveloper && (
                      <div className="animate-menu-item" style={{ animationDelay: '295ms' }}>
                        <SheetClose asChild>
                          <Link
                            href="/my-account"
                            className={cn(
                              'group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-muted-foreground transition-all duration-200 hover:translate-x-0.5 hover:bg-accent hover:text-primary',
                              pathname.startsWith('/my-account') && 'bg-accent text-primary font-semibold'
                            )}
                          >
                            <UserCog className="h-4 w-4 transition-transform duration-200 group-hover:scale-110" />
                            <span>Account & Bookings</span>
                          </Link>
                        </SheetClose>
                      </div>
                    )}
                    {isClient && isDeveloper && (
                      <div className="animate-menu-item" style={{ animationDelay: '325ms' }}>
                        <SheetClose asChild>
                          <Link
                            href="/admin"
                            className={cn(
                              'group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-muted-foreground transition-all duration-200 hover:translate-x-0.5 hover:bg-accent hover:text-primary',
                              pathname.startsWith('/admin') && 'bg-accent text-primary font-semibold'
                            )}
                          >
                            <Crown className="h-4 w-4 text-primary transition-transform duration-200 group-hover:scale-110" />
                            <span>Admin</span>
                          </Link>
                        </SheetClose>
                      </div>
                    )}
                    {isClient && isLandlord && (
                      <div className="animate-menu-item" style={{ animationDelay: '325ms' }}>
                        <SheetClose asChild>
                          <Link
                            href="/my-properties"
                            className={cn(
                              'group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-muted-foreground transition-all duration-200 hover:translate-x-0.5 hover:bg-accent hover:text-primary',
                              pathname.startsWith('/my-properties') && 'bg-accent text-primary font-semibold'
                            )}
                          >
                            <LayoutDashboard className="h-4 w-4 transition-transform duration-200 group-hover:scale-110" />
                            <span>Dashboard</span>
                          </Link>
                        </SheetClose>
                      </div>
                    )}
                  </nav>
                </div>

                <div className="p-6 border-t animate-menu-item" style={{ animationDelay: '340ms' }}>
                  <div className="flex flex-col gap-2">
                    {!isClient || loading ? (
                        <>
                            <Skeleton className="h-10 w-full" />
                            <Skeleton className="h-10 w-full" />
                        </>
                    ) : user ? (
                        <div className="rounded-lg border p-3">
                            <div className="flex items-center gap-3">
                                <div className="flex-shrink-0">
                                    {isDeveloper ? (
                                        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10"><Crown className="h-6 w-6 text-primary" /></div>
                                    ) : isLandlord ? (
                                        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-secondary"><Briefcase className="h-6 w-6 text-secondary-foreground" /></div>
                                    ) : (
                                        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted"><User className="h-6 w-6 text-muted-foreground" /></div>
                                    )}
                                </div>
                                <div className="flex-1 truncate">
                                    <p className="truncate font-logo font-bold text-lg text-foreground">{isLandlord ? (landlordUsername || user.profile?.name || user.email) : (user.profile?.name || user.email)}</p>
                                    <div className="flex flex-wrap items-center gap-1 mt-0.5">
                                        {hasSubscription ? (
                                            <PremiumPlanBadge planName={user.profile?.subscriptionPlan} />
                                        ) : hasBookNowPass ? (
                                            <PremiumPlanBadge planName="Book Now Pass" />
                                        ) : isTrustedLandlord ? (
                                            <Badge variant="secondary" className="border-yellow-400 text-yellow-400"><Award className="mr-1 h-3 w-3" /> Trusted</Badge>
                                        ) : (
                                            <p className="text-xs text-muted-foreground capitalize">{user.profile?.role}</p>
                                        )}
                                    </div>
                                </div>
                            </div>
                            
                            {(hasSubscription && user.profile?.subscriptionExpires) && (
                                <>
                                    <Separator className="my-3" />
                                    <div className="space-y-1 text-xs">
                                        <p className="text-muted-foreground">Plan expires in:</p>
                                        <div className="flex items-center font-medium">
                                            <Clock className="mr-2 h-4 w-4 text-muted-foreground" />
                                            <SubscriptionCountdown expiryTimestamp={user.profile.subscriptionExpires} />
                                        </div>
                                    </div>
                                </>
                            )}
                            {(hasBookNowPass && user.profile?.bookNowExpires && user.profile?.subscriptionPlan !== 'Book Now Pass') && (
                                <>
                                    <Separator className="my-3" />
                                    <div className="space-y-1 text-xs">
                                        <p className="text-muted-foreground">Book Now Pass expires in:</p>
                                        <div className="flex items-center font-medium">
                                            <Clock className="mr-2 h-4 w-4 text-muted-foreground" />
                                            <SubscriptionCountdown expiryTimestamp={user.profile.bookNowExpires} />
                                        </div>
                                    </div>
                                </>
                            )}
                            {(isTrustedLandlord && user.profile?.trustedExpires) && (
                                    <>
                                    <Separator className="my-3" />
                                    <div className="space-y-1 text-xs">
                                        <p className="text-muted-foreground">Trusted status expires in:</p>
                                        <div className="flex items-center font-medium">
                                            <Clock className="mr-2 h-4 w-4 text-muted-foreground" />
                                            <SubscriptionCountdown expiryTimestamp={user.profile.trustedExpires} />
                                        </div>
                                    </div>
                                </>
                            )}
                            <SheetClose asChild>
                              <Button variant="outline" className="mt-3 w-full" onClick={handleSignOut}>
                                  <LogOut className="mr-2 h-4 w-4" />
                                  Sign Out
                              </Button>
                            </SheetClose>
                        </div>
                    ) : (
                        <>
                        <SheetClose asChild>
                          <Link href="/login">
                              <Button variant="outline" className="w-full">Sign In</Button>
                          </Link>
                        </SheetClose>
                        <SheetClose asChild>
                          <Link href="/signup">
                              <Button className="w-full">Sign Up</Button>
                          </Link>
                        </SheetClose>
                        </>
                    )}
                  </div>
                </div>

              </SheetContent>
            </Sheet>
            </div>
        </div>
      </div>
    </header>
  );
}
