'use client';

import { useEffect, useState } from 'react';
import { doc } from 'firebase/firestore';
import { useFirestore, useDoc, useMemoFirebase } from '@/firebase';
import type { AppBranding } from '@/lib/types';

export const DEFAULT_CEO_NAMES = 'Alok Nayak & Braj';
const CEO_NAMES_CACHE_KEY = 'staynest_live_ceo_names';
const CEO_NAMES_EVENT = 'staynest:ceo-names-updated';

let memoryCeoNames: string | null = null;

function readCachedCeoNames(): string | null {
  if (memoryCeoNames) return memoryCeoNames;
  if (typeof window === 'undefined') return null;
  try {
    const cached = window.localStorage.getItem(CEO_NAMES_CACHE_KEY);
    if (cached && cached.trim().length > 0) {
      memoryCeoNames = cached.trim();
      return memoryCeoNames;
    }
  } catch (err) {
    console.error('Failed to read cached CEO names:', err);
  }
  return null;
}

function writeCachedCeoNames(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return;
  memoryCeoNames = trimmed;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CEO_NAMES_CACHE_KEY, trimmed);
  } catch (err) {
    console.error('Failed to cache CEO names:', err);
  }
}

/**
 * Broadcasts an immediate optimistic update across all mounted header/admin components
 * and updates localStorage so CEO name changes reflect in 0ms without showing old names.
 */
export function broadcastCeoNames(newNames: string) {
  const trimmed = newNames.trim();
  if (!trimmed) return;
  writeCachedCeoNames(trimmed);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<string>(CEO_NAMES_EVENT, { detail: trimmed }));
  }
}

export function useCeoNames(initialCeoNames?: string | null) {
  const firestore = useFirestore();

  const [optimisticCeoNames, setOptimisticCeoNames] = useState<string | null>(null);
  const [instantCeoNames, setInstantCeoNames] = useState<string | null>(() => {
    if (initialCeoNames && initialCeoNames.trim().length > 0) {
      return initialCeoNames.trim();
    }
    return null;
  });

  // Hydrate from SSR prop or localStorage cache immediately on mount
  useEffect(() => {
    if (initialCeoNames && initialCeoNames.trim().length > 0) {
      const trimmed = initialCeoNames.trim();
      writeCachedCeoNames(trimmed);
      setInstantCeoNames(trimmed);
    } else {
      const cached = readCachedCeoNames();
      if (cached) {
        setInstantCeoNames((prev) => prev || cached);
      }
    }

    const onBroadcast = (event: Event) => {
      const custom = event as CustomEvent<string>;
      if (typeof custom.detail === 'string' && custom.detail.trim().length > 0) {
        const next = custom.detail.trim();
        setOptimisticCeoNames(next);
        setInstantCeoNames(next);
      }
    };

    const onStorage = (event: StorageEvent) => {
      if (event.key === CEO_NAMES_CACHE_KEY && event.newValue?.trim()) {
        const next = event.newValue.trim();
        memoryCeoNames = next;
        setInstantCeoNames(next);
      }
    };

    window.addEventListener(CEO_NAMES_EVENT, onBroadcast);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(CEO_NAMES_EVENT, onBroadcast);
      window.removeEventListener('storage', onStorage);
    };
  }, [initialCeoNames]);

  const brandingRef = useMemoFirebase(() => {
    if (!firestore) return null;
    return doc(firestore, 'app_settings', 'branding');
  }, [firestore]);

  const { data, isLoading } = useDoc<AppBranding>(brandingRef);

  const liveCeoNames =
    data?.ceoNames && data.ceoNames.trim().length > 0 ? data.ceoNames.trim() : null;

  // Keep cache and instant state aligned with Firestore live updates
  useEffect(() => {
    if (liveCeoNames) {
      writeCachedCeoNames(liveCeoNames);
      setInstantCeoNames(liveCeoNames);
      if (optimisticCeoNames && liveCeoNames === optimisticCeoNames) {
        setOptimisticCeoNames(null);
      }
    }
  }, [liveCeoNames, optimisticCeoNames]);

  // Never flash DEFAULT_CEO_NAMES while Firestore is still loading
  const resolvedCeoNames =
    optimisticCeoNames || liveCeoNames || instantCeoNames || (!isLoading ? DEFAULT_CEO_NAMES : null);

  return {
    ceoNames: resolvedCeoNames,
    isLoading: isLoading && !resolvedCeoNames,
    updatedAt: data?.updatedAt,
  };
}
