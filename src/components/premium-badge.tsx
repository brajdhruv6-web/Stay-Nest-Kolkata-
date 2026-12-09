'use client';

import React from 'react';
import { Crown, Diamond, Gem, Zap } from 'lucide-react';
import { cn } from '@/lib/utils';

export type PlanTier = 'Daily Pass' | '3 Days' | '1 Week Plan' | 'Book Now Pass' | string | undefined;

export function normalizePlanTier(planName: PlanTier): 'daily' | 'three-days' | 'one-week' | 'book-now' | null {
  if (!planName) return null;
  if (planName === 'Daily Pass' || planName === '1 Day') return 'daily';
  if (planName === '3 Days' || planName === '4 Days') return 'three-days';
  if (planName === '1 Week Plan' || planName === '1 Month') return 'one-week';
  if (planName === 'Book Now Pass') return 'book-now';
  return null;
}

/**
 * Three distinct luxury badge designs — each displaying "Premium" in its own bespoke style —
 * plus a crisp Book Now Pass badge for the ₹19 3-day pass.
 */
export function PremiumPlanBadge({
  planName,
  size = 'sm',
  className,
}: {
  planName: PlanTier;
  size?: 'sm' | 'md';
  className?: string;
}) {
  const tier = normalizePlanTier(planName);
  if (!tier) return null;

  const isMd = size === 'md';

  if (tier === 'daily') {
    // Design 1: Platinum Obsidian — brushed slate metal + ice-cyan engraved "PREMIUM"
    return (
      <span
        className={cn(
          'premium-shine-surface inline-flex items-center gap-1.5 rounded-md border border-sky-300/60 bg-gradient-to-r from-slate-950 via-slate-800 to-slate-900 text-slate-100 shadow-md shadow-sky-500/20 whitespace-nowrap shrink-0',
          isMd ? 'px-3 py-1 text-xs' : 'px-2 py-0.5 text-[11px]',
          className
        )}
      >
        <Diamond className={cn('text-sky-300 fill-sky-300/25 shrink-0', isMd ? 'h-3.5 w-3.5' : 'h-3 w-3')} />
        <span className="font-semibold tracking-tight text-white">Daily</span>
        <span className="h-3 w-[1px] bg-sky-300/40" aria-hidden="true" />
        <span className="font-mono font-bold tracking-wider uppercase text-sky-200 text-[10px]">
          Premium
        </span>
      </span>
    );
  }

  if (tier === 'three-days') {
    // Design 2: Royal Amethyst — velvet indigo-violet silk gradient + luminous pearl italic "Premium"
    return (
      <span
        className={cn(
          'premium-shine-surface inline-flex items-center gap-1.5 rounded-full border border-fuchsia-300/65 bg-gradient-to-r from-indigo-950 via-purple-800 to-fuchsia-900 text-white shadow-md shadow-purple-600/35 whitespace-nowrap shrink-0',
          isMd ? 'px-3.5 py-1 text-xs' : 'px-2.5 py-0.5 text-[11px]',
          className
        )}
      >
        <Gem className={cn('text-fuchsia-200 shrink-0', isMd ? 'h-3.5 w-3.5' : 'h-3 w-3')} />
        <span className="font-semibold tracking-tight text-purple-100">3 Days</span>
        <span className="rounded-full bg-white/15 px-1.5 py-[1px] font-serif italic font-semibold tracking-wide text-fuchsia-100 text-[10px] border border-fuchsia-200/35">
          Premium
        </span>
      </span>
    );
  }

  if (tier === 'one-week') {
    // Design 3: 24K Liquid Gold — gleaming animated gold bar + embossed royal crown "PREMIUM"
    return (
      <span
        className={cn(
          'premium-shine-surface inline-flex items-center gap-1.5 rounded-md border border-yellow-100 bg-gradient-to-r from-amber-500 via-yellow-200 to-amber-500 text-amber-950 shadow-lg shadow-amber-500/45 whitespace-nowrap shrink-0',
          isMd ? 'px-3.5 py-1 text-xs' : 'px-2.5 py-0.5 text-[11px]',
          className
        )}
      >
        <Crown className={cn('text-amber-900 fill-amber-700/40 shrink-0', isMd ? 'h-3.5 w-3.5' : 'h-3 w-3')} />
        <span className="font-extrabold tracking-tight text-amber-950">1 Week</span>
        <span className="rounded bg-amber-950 px-1.5 py-[1px] font-bold tracking-widest uppercase text-yellow-200 text-[9px] shadow-inner">
          Premium
        </span>
      </span>
    );
  }

  // Book Now Pass (₹19 / 3 Days)
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md border border-emerald-300/60 bg-gradient-to-r from-emerald-950 via-emerald-800 to-teal-900 text-emerald-50 shadow-md shadow-emerald-600/25 whitespace-nowrap shrink-0',
        isMd ? 'px-3 py-1 text-xs' : 'px-2 py-0.5 text-[11px]',
        className
      )}
    >
      <Zap className={cn('text-amber-300 fill-amber-300 shrink-0', isMd ? 'h-3.5 w-3.5' : 'h-3 w-3')} />
      <span className="font-semibold tracking-tight">Book Now Pass</span>
    </span>
  );
}

/**
 * YouTube-Premium-inspired inline "Premium" lockup rendered right next to "Stay Nest Kolkata"
 * in the header, styled distinctly for each of the 3 premium tiers.
 */
export function BrandPremiumTag({
  planName,
  className,
}: {
  planName: PlanTier;
  className?: string;
}) {
  const tier = normalizePlanTier(planName);
  if (!tier || tier === 'book-now') return null;

  if (tier === 'daily') {
    // Style 1: Clean Platinum Silver YouTube-Premium wordmark
    return (
      <span
        className={cn(
          'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold tracking-tight leading-none border border-sky-400/50 bg-slate-900/90 text-sky-100 shadow-sm whitespace-nowrap shrink-0',
          className
        )}
        title="Daily Pass Premium Member"
      >
        <Diamond className="h-2.5 w-2.5 text-sky-300 fill-sky-300/30" />
        <span className="bg-gradient-to-r from-white via-sky-200 to-slate-300 bg-clip-text text-transparent font-bold">
          Premium
        </span>
      </span>
    );
  }

  if (tier === 'three-days') {
    // Style 2: Royal Amethyst YouTube-Premium wordmark
    return (
      <span
        className={cn(
          'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-serif italic font-bold tracking-wide leading-none border border-fuchsia-400/60 bg-gradient-to-r from-indigo-950 via-purple-800 to-fuchsia-900 text-fuchsia-100 shadow-sm shadow-purple-500/30 whitespace-nowrap shrink-0',
          className
        )}
        title="3 Days Premium Member"
      >
        <Gem className="h-2.5 w-2.5 text-fuchsia-200" />
        <span>Premium</span>
      </span>
    );
  }

  // Style 3: 24K Shining Gold YouTube-Premium wordmark (1 Week Plan)
  return (
    <span
      className={cn(
        'premium-shine-surface inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-extrabold tracking-wide leading-none border border-yellow-100 bg-gradient-to-r from-amber-400 via-yellow-200 to-amber-500 text-amber-950 shadow-md shadow-amber-500/40 whitespace-nowrap shrink-0',
        className
      )}
      title="1 Week Gold Premium Member"
    >
      <Crown className="h-2.5 w-2.5 text-amber-900 fill-amber-700/40" />
      <span>Premium</span>
    </span>
  );
}
