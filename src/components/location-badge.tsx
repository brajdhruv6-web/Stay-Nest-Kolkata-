'use client';

import { useMemo, useState } from 'react';
import {
  MapPin,
  Navigation,
  RefreshCw,
  ChevronDown,
  Check,
  LocateFixed,
  Search,
  Crown,
} from 'lucide-react';
import { useUserLocation } from '@/components/user-location-provider';
import { useUser } from '@/firebase/auth/use-user';
import { normalizePlanTier } from '@/components/premium-badge';
import { KOLKATA_LOCALITIES } from '@/lib/geo';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ScrollArea } from '@/components/ui/scroll-area';

interface LocationBadgeProps {
  variant?: 'header' | 'menu';
  className?: string;
}

type BadgeThemeKey = 'none' | 'one-week' | 'three-days' | 'daily' | 'book-now';

function resolveBadgeTheme(user: ReturnType<typeof useUser>['user']): {
  tier: BadgeThemeKey;
  surfaceClass: string;
  iconBoxClass: string;
  labelClass: string;
  chevronClass: string;
  accentRingClass: string;
  isPremium: boolean;
} {
  const profile = user?.profile;
  const now = new Date();
  const notFrozen = profile?.status !== 'frozen';

  let tier: BadgeThemeKey = 'none';

  if (profile?.role === 'developer' || profile?.isTester) {
    tier = 'one-week';
  } else if (
    notFrozen &&
    profile?.subscriptionPlan &&
    profile?.subscriptionExpires &&
    typeof profile.subscriptionExpires.toDate === 'function' &&
    profile.subscriptionExpires.toDate() > now
  ) {
    const normalized = normalizePlanTier(profile.subscriptionPlan);
    tier = normalized || 'one-week';
  } else if (
    notFrozen &&
    profile?.bookNowExpires &&
    typeof profile.bookNowExpires.toDate === 'function' &&
    profile.bookNowExpires.toDate() > now
  ) {
    tier = 'book-now';
  }

  switch (tier) {
    case 'one-week':
      return {
        tier,
        isPremium: true,
        surfaceClass:
          'border-amber-400/50 bg-gradient-to-r from-amber-50/90 via-background to-amber-50/60 dark:from-amber-950/35 dark:via-card dark:to-amber-950/25 text-foreground shadow-sm hover:border-amber-400/80 hover:shadow-md',
        iconBoxClass: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 ring-1 ring-amber-400/30',
        labelClass: 'text-foreground',
        chevronClass: 'text-amber-600/80 dark:text-amber-400/80',
        accentRingClass: 'focus-visible:ring-amber-400',
      };
    case 'three-days':
      return {
        tier,
        isPremium: true,
        surfaceClass:
          'border-primary/40 bg-gradient-to-r from-primary/[0.07] via-background to-fuchsia-500/[0.06] dark:from-primary/15 dark:via-card dark:to-fuchsia-950/20 text-foreground shadow-sm hover:border-primary/70 hover:shadow-md',
        iconBoxClass: 'bg-primary/15 text-primary ring-1 ring-primary/25',
        labelClass: 'text-foreground',
        chevronClass: 'text-primary/75',
        accentRingClass: 'focus-visible:ring-primary',
      };
    case 'daily':
      return {
        tier,
        isPremium: true,
        surfaceClass:
          'border-sky-400/45 bg-gradient-to-r from-sky-50/80 via-background to-slate-50/70 dark:from-sky-950/30 dark:via-card dark:to-slate-900/50 text-foreground shadow-sm hover:border-sky-400/75 hover:shadow-md',
        iconBoxClass: 'bg-sky-500/15 text-sky-600 dark:text-sky-400 ring-1 ring-sky-400/25',
        labelClass: 'text-foreground',
        chevronClass: 'text-sky-600/80 dark:text-sky-400/80',
        accentRingClass: 'focus-visible:ring-sky-400',
      };
    case 'book-now':
      return {
        tier,
        isPremium: true,
        surfaceClass:
          'border-emerald-400/45 bg-gradient-to-r from-emerald-50/80 via-background to-teal-50/60 dark:from-emerald-950/30 dark:via-card dark:to-teal-950/25 text-foreground shadow-sm hover:border-emerald-400/75 hover:shadow-md',
        iconBoxClass: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 ring-1 ring-emerald-400/25',
        labelClass: 'text-foreground',
        chevronClass: 'text-emerald-600/80 dark:text-emerald-400/80',
        accentRingClass: 'focus-visible:ring-emerald-400',
      };
    case 'none':
    default:
      return {
        tier: 'none',
        isPremium: false,
        surfaceClass:
          'border-border/85 bg-card text-foreground shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-primary/45 hover:bg-accent/45 hover:shadow-sm',
        iconBoxClass: 'bg-primary/10 text-primary ring-1 ring-primary/15',
        labelClass: 'text-foreground',
        chevronClass: 'text-muted-foreground group-hover:text-primary',
        accentRingClass: 'focus-visible:ring-primary',
      };
  }
}

export function LocationBadge({ variant = 'menu', className }: LocationBadgeProps) {
  const {
    locationName,
    status,
    errorMessage,
    refreshLocation,
    setManualLocality,
  } = useUserLocation();
  const { user } = useUser();
  const [open, setOpen] = useState(false);
  const [areaQuery, setAreaQuery] = useState('');

  const isLocating = status === 'locating';
  const isLiveGps = status === 'live';
  const theme = resolveBadgeTheme(user);

  const statusTag = isLocating
    ? 'Locating'
    : isLiveGps
    ? 'Live GPS'
    : status === 'manual'
    ? 'Selected Area'
    : 'Nearby Area';

  const filteredLocalities = useMemo(() => {
    const q = areaQuery.trim().toLowerCase();
    if (!q) return KOLKATA_LOCALITIES;
    return KOLKATA_LOCALITIES.filter(
      (loc) =>
        loc.name.toLowerCase().includes(q) ||
        loc.aliases.some((alias) => alias.toLowerCase().includes(q))
    );
  }, [areaQuery]);

  const isMenu = variant === 'menu';

  const triggerButton = (
    <button
      type="button"
      data-location-tier={theme.tier}
      aria-expanded={open}
      onClick={
        isMenu
          ? () => {
              setOpen((prev) => {
                const next = !prev;
                if (!next) setAreaQuery('');
                return next;
              });
            }
          : undefined
      }
      className={cn(
        'group relative inline-flex items-center gap-2.5 rounded-lg border text-left transition-all duration-200 ease-out active:scale-[0.985] focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-1',
        isMenu
          ? 'h-10 w-full justify-between px-3 text-sm font-medium'
          : 'h-9 max-w-[220px] px-2.5 text-xs font-medium',
        open && isMenu && 'border-primary/50 bg-accent/40 shadow-sm',
        theme.surfaceClass,
        theme.accentRingClass,
        className
      )}
      aria-label={`Current location: ${locationName}. Click to update or change area.`}
    >
      <span
        className={cn(
          'flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md transition-transform duration-200 group-hover:scale-105',
          theme.iconBoxClass
        )}
      >
        {isLocating ? (
          <RefreshCw className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <MapPin className="h-3.5 w-3.5" />
        )}
      </span>

      <span className="flex min-w-0 flex-1 items-center gap-1.5">
        <span className={cn('truncate text-sm font-semibold tracking-tight', theme.labelClass)}>
          {locationName}
        </span>
        {theme.isPremium && (
          <Crown className="h-3 w-3 flex-shrink-0 text-amber-500" aria-hidden="true" />
        )}
      </span>

      <ChevronDown
        className={cn(
          'h-4 w-4 flex-shrink-0 transition-transform duration-200 ease-out',
          open && 'rotate-180',
          theme.chevronClass
        )}
      />
    </button>
  );

  const selectorPanelContent = (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
            <Navigation className="h-3 w-3 text-primary" />
            <span>{statusTag}</span>
          </div>
          <p className="mt-0.5 truncate text-sm font-semibold text-foreground">
            {locationName}
          </p>
        </div>
      </div>

      {errorMessage && (
        <p className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-2.5 py-1.5 text-[11px] leading-snug text-amber-700 dark:text-amber-300">
          {errorMessage}
        </p>
      )}

      <Button
        type="button"
        size="sm"
        className="h-9 w-full rounded-lg font-medium shadow-sm transition-transform active:scale-[0.98]"
        onClick={() => {
          refreshLocation();
          setOpen(false);
          setAreaQuery('');
        }}
        disabled={isLocating}
      >
        <LocateFixed className={cn('mr-2 h-4 w-4', isLocating && 'animate-spin')} />
        {isLocating ? 'Detecting GPS...' : 'Use Live GPS Location'}
      </Button>

      <div className="space-y-2 border-t border-border/70 pt-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={areaQuery}
            onChange={(e) => setAreaQuery(e.target.value)}
            placeholder="Search Kolkata area..."
            className="h-8 pl-8 text-xs"
            aria-label="Search Kolkata area"
          />
        </div>

        <ScrollArea className="h-44 pr-2">
          <div className="space-y-0.5">
            {filteredLocalities.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">
                No matching locality found.
              </p>
            ) : (
              filteredLocalities.map((loc) => {
                const isSelected = locationName.toLowerCase() === loc.name.toLowerCase();
                return (
                  <button
                    key={loc.name}
                    type="button"
                    onClick={() => {
                      setManualLocality(loc);
                      setOpen(false);
                      setAreaQuery('');
                    }}
                    className={cn(
                      'flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs transition-colors',
                      isSelected
                        ? 'bg-primary/10 font-semibold text-primary'
                        : 'text-foreground hover:bg-accent'
                    )}
                  >
                    <span className="truncate">{loc.name}</span>
                    {isSelected && <Check className="h-3.5 w-3.5 flex-shrink-0 text-primary" />}
                  </button>
                );
              })
            )}
          </div>
        </ScrollArea>
      </div>
    </div>
  );

  if (isMenu) {
    return (
      <div className="w-full space-y-2">
        {triggerButton}
        {open && (
          <div
            data-location-panel="open"
            className="rounded-xl border border-border/80 bg-popover p-3.5 shadow-lg animate-in fade-in-0 slide-in-from-top-1 duration-200"
          >
            {selectorPanelContent}
          </div>
        )}
      </div>
    );
  }

  return (
    <Popover
      modal={false}
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) setAreaQuery('');
      }}
    >
      <PopoverTrigger asChild>{triggerButton}</PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        className="z-[70] w-72 rounded-xl border-border/80 bg-popover/98 p-3.5 shadow-xl backdrop-blur-md"
      >
        {selectorPanelContent}
      </PopoverContent>
    </Popover>
  );
}
