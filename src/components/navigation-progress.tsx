'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { Compass } from 'lucide-react';
import { cn } from '@/lib/utils';

const ROUTE_LOAD_EVENT = 'staynest:route-loading-start';

export function resolveLoadingLabel(href: string): string {
  const path = href.split('?')[0].split('#')[0];
  if (path.startsWith('/listings/')) return 'Loading property details...';
  if (path === '/listings') return 'Loading verified stays...';
  if (path.startsWith('/admin/watch-earn')) return 'Opening Watch & Earn settings...';
  if (path.startsWith('/admin/manage-coins')) return 'Opening Coin & Plan manager...';
  if (path.startsWith('/admin/subscription-purchases')) return 'Opening subscription purchases...';
  if (path.startsWith('/admin/ads')) return 'Opening ad manager...';
  if (path.startsWith('/admin/notifications')) return 'Opening email & SMS center...';
  if (path.startsWith('/admin')) return 'Opening developer dashboard...';
  if (path.startsWith('/my-properties')) return 'Loading landlord dashboard...';
  if (path.startsWith('/my-account')) return 'Loading your account...';
  if (path.startsWith('/watch-earn')) return 'Opening Watch & Earn rewards...';
  if (path.startsWith('/pricing')) return 'Loading subscription plans...';
  if (path.startsWith('/wishlist')) return 'Opening saved wishlist...';
  if (path.startsWith('/download')) return 'Opening app download...';
  if (path === '/login') return 'Opening sign in...';
  if (path === '/signup') return 'Opening sign up...';
  return 'Loading page...';
}

export function triggerRouteLoading(href?: string) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(ROUTE_LOAD_EVENT, {
      detail: { href: href || '' },
    })
  );
}

function NavigationProgressInner() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const routeKey = `${pathname}?${searchParams?.toString() || ''}`;

  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState(0);
  const [showOverlayCard, setShowOverlayCard] = useState(false);
  const [loadingLabel, setLoadingLabel] = useState('Loading page...');

  const isNavigatingRef = useRef(false);
  const trickleTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const overlayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const safetyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearAllTimers = useCallback(() => {
    if (trickleTimerRef.current) {
      clearInterval(trickleTimerRef.current);
      trickleTimerRef.current = null;
    }
    if (overlayTimerRef.current) {
      clearTimeout(overlayTimerRef.current);
      overlayTimerRef.current = null;
    }
    if (safetyTimerRef.current) {
      clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const finishLoading = useCallback(() => {
    if (!isNavigatingRef.current) return;
    isNavigatingRef.current = false;
    clearAllTimers();
    setProgress(100);
    setShowOverlayCard(false);
    hideTimerRef.current = setTimeout(() => {
      setVisible(false);
      setProgress(0);
    }, 220);
  }, [clearAllTimers]);

  const startLoading = useCallback(
    (targetHref: string) => {
      clearAllTimers();
      isNavigatingRef.current = true;
      setLoadingLabel(resolveLoadingLabel(targetHref));
      setVisible(true);
      setProgress(18);
      setShowOverlayCard(false);

      trickleTimerRef.current = setInterval(() => {
        setProgress((prev) => {
          if (prev >= 86) return prev;
          const step = prev < 50 ? 11 : prev < 72 ? 5 : 2;
          return Math.min(86, prev + step);
        });
      }, 140);

      // Only reveal the frosted progress card when a route takes noticeable time (>240ms)
      overlayTimerRef.current = setTimeout(() => {
        if (isNavigatingRef.current) {
          setShowOverlayCard(true);
        }
      }, 240);

      // Hard safety timeout so a cancelled navigation never traps the UI
      safetyTimerRef.current = setTimeout(() => {
        finishLoading();
      }, 9000);
    },
    [clearAllTimers, finishLoading]
  );

  // Complete loading whenever route changes
  useEffect(() => {
    finishLoading();
  }, [routeKey, finishLoading]);

  // Listen for internal link clicks and programmatic navigation events
  useEffect(() => {
    const handleDocumentClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const target = event.target as HTMLElement | null;
      const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.target && anchor.target !== '_self') return;
      if (anchor.hasAttribute('download')) return;

      const rawHref = anchor.getAttribute('href');
      if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('mailto:') || rawHref.startsWith('tel:')) {
        return;
      }

      let destUrl: URL;
      try {
        destUrl = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }

      if (destUrl.origin !== window.location.origin) return;

      const currentPathWithQuery = `${window.location.pathname}${window.location.search}`;
      const nextPathWithQuery = `${destUrl.pathname}${destUrl.search}`;
      if (currentPathWithQuery === nextPathWithQuery) return;

      startLoading(destUrl.pathname);
    };

    const handleCustomStart = (ev: Event) => {
      const customEv = ev as CustomEvent<{ href?: string }>;
      const href = customEv.detail?.href || '';
      if (href && href === window.location.pathname) return;
      startLoading(href);
    };

    const handlePopState = () => {
      startLoading(window.location.pathname);
    };

    document.addEventListener('click', handleDocumentClick, true);
    window.addEventListener(ROUTE_LOAD_EVENT, handleCustomStart);
    window.addEventListener('popstate', handlePopState);

    return () => {
      document.removeEventListener('click', handleDocumentClick, true);
      window.removeEventListener(ROUTE_LOAD_EVENT, handleCustomStart);
      window.removeEventListener('popstate', handlePopState);
      clearAllTimers();
    };
  }, [startLoading, clearAllTimers]);

  if (!visible) return null;

  return (
    <>
      {/* Sleek top progress bar */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 z-[95] h-[3px] bg-primary/10"
      >
        <div
          className="relative h-full overflow-hidden bg-gradient-to-r from-primary via-fuchsia-500 to-amber-400 transition-[width] duration-200 ease-out shadow-[0_0_10px_hsl(var(--primary)/0.65)]"
          style={{ width: `${progress}%` }}
        >
          <span className="animate-progress-shimmer absolute inset-0 bg-gradient-to-r from-transparent via-white/55 to-transparent" />
        </div>
      </div>

      {/* Frosted glass loading pill shown when a heavier page takes >240ms to open */}
      {showOverlayCard && (
        <div
          role="status"
          aria-live="polite"
          data-testid="route-loading-indicator"
          className="pointer-events-none fixed inset-x-0 bottom-6 z-[90] flex justify-center px-4"
        >
          <div
            className={cn(
              'animate-loader-card-in flex items-center gap-3 rounded-xl border border-border/80 bg-background/92 px-4 py-2.5 shadow-2xl backdrop-blur-xl'
            )}
          >
            <div className="relative flex h-7 w-7 items-center justify-center">
              <span className="absolute inset-0 rounded-full border-2 border-primary/20" />
              <span className="absolute inset-0 animate-spin rounded-full border-2 border-transparent border-t-primary border-r-fuchsia-500" />
              <Compass className="h-3.5 w-3.5 text-primary" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-foreground sm:text-sm">
                {loadingLabel}
              </p>
              <p className="text-[11px] text-muted-foreground">Stay Nest Kolkata</p>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function NavigationProgress() {
  return (
    <Suspense fallback={null}>
      <NavigationProgressInner />
    </Suspense>
  );
}
