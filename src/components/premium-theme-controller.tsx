'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Eye, X } from 'lucide-react';
import { useUser } from '@/firebase/auth/use-user';
import {
  PREMIUM_THEME_CONFIGS,
  PREVIEW_PREMIUM_THEME_EVENT,
  resolveActivePremiumTheme,
  SUBSCRIPTION_ACTIVATED_EVENT,
  type PremiumThemeTier,
} from '@/lib/premium-themes';
import { cn } from '@/lib/utils';

const THEME_ANIMATION_MS = 1200;

function buildAnimatedKey(uid: string, tier: PremiumThemeTier, expiryMs: number): string {
  return `staynest_theme_anim_once_${uid}_${tier}_${expiryMs}`;
}

function hasAlreadyAnimatedSubscription(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function markSubscriptionAnimated(key: string): void {
  try {
    localStorage.setItem(key, '1');
  } catch {
    // ignore storage errors
  }
}

export function PremiumThemeController() {
  const { user, loading } = useUser();

  const [previewTier, setPreviewTier] = useState<PremiumThemeTier | null>(null);
  const [animatingTier, setAnimatingTier] = useState<PremiumThemeTier | null>(null);

  const prevActiveTierRef = useRef<PremiumThemeTier | null>(null);
  const initializedForUserRef = useRef<string | null>(null);
  const timersRef = useRef<number[]>([]);

  const clearTimers = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  }, []);

  const applyHtmlTheme = useCallback(
    (tier: PremiumThemeTier | null, withSmoothTransition: boolean) => {
      if (typeof document === 'undefined') return;
      const root = document.documentElement;

      if (withSmoothTransition) {
        root.classList.add('theme-converting');
        const removeTransitionId = window.setTimeout(() => {
          root.classList.remove('theme-converting');
        }, 900);
        timersRef.current.push(removeTransitionId);
      }

      if (tier) {
        root.setAttribute('data-premium-theme', tier);
        if (PREMIUM_THEME_CONFIGS[tier].isDarkTheme) {
          root.classList.add('dark');
        } else {
          root.classList.remove('dark');
        }
      } else {
        root.removeAttribute('data-premium-theme');
        root.classList.remove('dark');
      }
    },
    []
  );

  // Pure one-time visual theme-changing animation (no popup box, no enter button, runs once)
  const playThemeConversionAnimation = useCallback(
    (tier: PremiumThemeTier) => {
      clearTimers();

      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      if (prefersReducedMotion) {
        applyHtmlTheme(tier, false);
        setAnimatingTier(null);
        return;
      }

      setAnimatingTier(tier);

      const applyId = window.setTimeout(() => {
        applyHtmlTheme(tier, true);
      }, 160);

      const finishId = window.setTimeout(() => {
        setAnimatingTier(null);
      }, THEME_ANIMATION_MS);

      timersRef.current.push(applyId, finishId);
    },
    [applyHtmlTheme, clearTimers]
  );

  const activeSubscriptionTier = resolveActivePremiumTheme(user?.profile);
  const activeExpiryMs = user?.profile?.subscriptionExpires?.toDate
    ? user.profile.subscriptionExpires.toDate().getTime()
    : 0;
  const effectiveTier = previewTier ?? activeSubscriptionTier;

  // Apply theme silently on page load / revisit; play animation ONLY ONCE per newly activated subscription
  useEffect(() => {
    if (loading) return;

    const currentUserKey = user ? `${user.uid}:${Boolean(user.profile)}` : 'anon';

    // While user is signed in and profile is still hydrating, don't prematurely initialize as null
    if (user && !user.profile) return;

    if (initializedForUserRef.current !== currentUserKey) {
      initializedForUserRef.current = currentUserKey;
      prevActiveTierRef.current = activeSubscriptionTier;
      if (user?.uid && activeSubscriptionTier && activeExpiryMs > 0) {
        // Record existing active subscription so reloading or switching pages NEVER replays the animation
        markSubscriptionAnimated(buildAnimatedKey(user.uid, activeSubscriptionTier, activeExpiryMs));
      }
      applyHtmlTheme(effectiveTier, false);
      return;
    }

    if (
      activeSubscriptionTier &&
      activeSubscriptionTier !== prevActiveTierRef.current &&
      !previewTier
    ) {
      prevActiveTierRef.current = activeSubscriptionTier;
      const animKey =
        user?.uid && activeExpiryMs > 0
          ? buildAnimatedKey(user.uid, activeSubscriptionTier, activeExpiryMs)
          : null;

      if (!animKey || !hasAlreadyAnimatedSubscription(animKey)) {
        if (animKey) markSubscriptionAnimated(animKey);
        playThemeConversionAnimation(activeSubscriptionTier);
      } else {
        applyHtmlTheme(activeSubscriptionTier, false);
      }
      return;
    }

    prevActiveTierRef.current = activeSubscriptionTier;
    if (!animatingTier) {
      applyHtmlTheme(effectiveTier, false);
    }
  }, [
    loading,
    user,
    activeSubscriptionTier,
    activeExpiryMs,
    effectiveTier,
    previewTier,
    animatingTier,
    applyHtmlTheme,
    playThemeConversionAnimation,
  ]);

  // Listen for explicit newly-activated subscription events & pricing theme previews
  useEffect(() => {
    const onActivated = (event: Event) => {
      const detail = (
        event as CustomEvent<{ tier?: PremiumThemeTier; isFreeWelcomeGift?: boolean }>
      ).detail;
      if (!detail?.tier) return;
      setPreviewTier(null);
      prevActiveTierRef.current = detail.tier;
      if (user?.uid && activeExpiryMs > 0) {
        markSubscriptionAnimated(buildAnimatedKey(user.uid, detail.tier, activeExpiryMs));
      }
      playThemeConversionAnimation(detail.tier);
    };

    const onPreview = (event: Event) => {
      const detail = (event as CustomEvent<{ tier: PremiumThemeTier | null }>).detail;
      if (!detail || detail.tier === null) {
        clearTimers();
        setAnimatingTier(null);
        setPreviewTier(null);
        applyHtmlTheme(activeSubscriptionTier, false);
        return;
      }
      setPreviewTier(detail.tier);
      playThemeConversionAnimation(detail.tier);
    };

    window.addEventListener(SUBSCRIPTION_ACTIVATED_EVENT, onActivated);
    window.addEventListener(PREVIEW_PREMIUM_THEME_EVENT, onPreview);
    return () => {
      window.removeEventListener(SUBSCRIPTION_ACTIVATED_EVENT, onActivated);
      window.removeEventListener(PREVIEW_PREMIUM_THEME_EVENT, onPreview);
      clearTimers();
    };
  }, [user?.uid, activeExpiryMs, activeSubscriptionTier, applyHtmlTheme, clearTimers, playThemeConversionAnimation]);

  const previewConfig = previewTier ? PREMIUM_THEME_CONFIGS[previewTier] : null;

  return (
    <>
      {/* Signature Top Accent Hairline when an active Premium theme is applied */}
      {effectiveTier && (
        <div
          aria-hidden="true"
          data-premium-ribbon={effectiveTier}
          className={cn(
            'pointer-events-none fixed inset-x-0 top-0 z-[95] h-[3px]',
            effectiveTier === 'daily' &&
              'bg-gradient-to-r from-sky-500 via-cyan-300 to-blue-600',
            effectiveTier === 'three-days' &&
              'bg-gradient-to-r from-indigo-500 via-purple-400 to-fuchsia-500',
            effectiveTier === 'one-week' &&
              'bg-gradient-to-r from-amber-500 via-yellow-200 to-amber-500'
          )}
        />
      )}

      {/* Minimal Exit Preview Bar (ONLY visible when user explicitly clicks Preview Theme on /pricing) */}
      {previewConfig && !animatingTier && (
        <div
          data-theme-preview-banner={previewConfig.tier}
          className="fixed bottom-5 right-5 z-[110] flex items-center gap-3 rounded-xl border border-primary/40 bg-card/95 px-4 py-2.5 text-card-foreground shadow-2xl backdrop-blur-md animate-loader-card-in"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/15 text-primary">
            <Eye className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-primary">
              Theme Preview
            </p>
            <p className="text-xs font-semibold truncate">{previewConfig.themeTitle}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              setPreviewTier(null);
              applyHtmlTheme(activeSubscriptionTier, false);
            }}
            className="inline-flex h-8 items-center gap-1 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground shadow-sm transition hover:brightness-110"
          >
            <X className="h-3.5 w-3.5" />
            <span>Exit</span>
          </button>
        </div>
      )}

      {/* One-Time Pure Visual Theme-Changing Animation (No Popup Box, No Enter Button) */}
      {animatingTier && (
        <div
          aria-hidden="true"
          data-theme-transition-animation={animatingTier}
          className="pointer-events-none fixed inset-0 z-[140] flex items-center justify-center overflow-hidden"
        >
          {animatingTier === 'daily' && (
            <>
              <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,rgba(56,189,248,0.28),rgba(2,132,199,0.08)_50%,transparent_75%)] animate-in fade-in-0 duration-300" />
              <div className="absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-sky-300/45 to-transparent animate-ceremony-sweep" />
              <div className="absolute h-[28rem] w-[28rem] rounded-full border-2 border-sky-400/50 animate-ceremony-ring" />
            </>
          )}

          {animatingTier === 'three-days' && (
            <>
              <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,rgba(168,85,247,0.34),rgba(217,70,239,0.12)_50%,transparent_76%)] animate-in fade-in-0 duration-300" />
              <div className="absolute h-[34rem] w-[34rem] rounded-full border-2 border-fuchsia-400/50 animate-ceremony-ring" />
              <div className="absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-fuchsia-400/30 to-transparent animate-ceremony-sweep" />
            </>
          )}

          {animatingTier === 'one-week' && (
            <>
              <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,rgba(234,179,8,0.34),rgba(180,83,9,0.12)_52%,transparent_76%)] animate-in fade-in-0 duration-300" />
              <div className="absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-amber-300/45 to-transparent animate-ceremony-sweep" />
              <div className="absolute h-[30rem] w-[30rem] rounded-full border-2 border-amber-300/55 animate-ceremony-ring" />
            </>
          )}
        </div>
      )}
    </>
  );
}
