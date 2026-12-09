'use client';

import { useMemo } from 'react';
import { doc } from 'firebase/firestore';
import { useFirestore, useDoc, useMemoFirebase } from '@/firebase';
import type { AppReleaseConfig } from '@/lib/types';
import { DEFAULT_APP_RELEASE_CONFIG, isLegacyDeadUrl } from '@/lib/app-version';
import { normalizeExternalUrl } from '@/lib/app-packages';

function cleanConfiguredUrl(raw: string | undefined, fallback: string): string {
  if (raw === undefined) return fallback;
  const trimmed = raw.trim();
  if (!trimmed || isLegacyDeadUrl(trimmed)) return '';
  return normalizeExternalUrl(trimmed);
}

export function useAppRelease() {
  const firestore = useFirestore();

  const releaseDocRef = useMemoFirebase(() => {
    if (!firestore) return null;
    return doc(firestore, 'app_settings', 'release');
  }, [firestore]);

  const { data, isLoading, error } = useDoc<Partial<AppReleaseConfig>>(releaseDocRef);

  const release = useMemo<AppReleaseConfig>(() => {
    if (!data) return DEFAULT_APP_RELEASE_CONFIG;
    return {
      ...DEFAULT_APP_RELEASE_CONFIG,
      ...data,
      latestVersion: data.latestVersion?.trim() || DEFAULT_APP_RELEASE_CONFIG.latestVersion,
      minSupportedVersion:
        data.minSupportedVersion?.trim() || DEFAULT_APP_RELEASE_CONFIG.minSupportedVersion,
      releaseNotes: data.releaseNotes?.trim() || DEFAULT_APP_RELEASE_CONFIG.releaseNotes,
      androidDownloadText:
        data.androidDownloadText?.trim() || DEFAULT_APP_RELEASE_CONFIG.androidDownloadText,
      androidDownloadUrl: cleanConfiguredUrl(
        data.androidDownloadUrl,
        DEFAULT_APP_RELEASE_CONFIG.androidDownloadUrl
      ),
      iosDownloadText:
        data.iosDownloadText?.trim() || DEFAULT_APP_RELEASE_CONFIG.iosDownloadText,
      iosDownloadUrl: cleanConfiguredUrl(
        data.iosDownloadUrl,
        DEFAULT_APP_RELEASE_CONFIG.iosDownloadUrl
      ),
      shareButtonText:
        data.shareButtonText?.trim() || DEFAULT_APP_RELEASE_CONFIG.shareButtonText,
      shareUrl: cleanConfiguredUrl(data.shareUrl, DEFAULT_APP_RELEASE_CONFIG.shareUrl),
      shareMessage: data.shareMessage?.trim() || DEFAULT_APP_RELEASE_CONFIG.shareMessage,
      updateModalTitle:
        data.updateModalTitle?.trim() || DEFAULT_APP_RELEASE_CONFIG.updateModalTitle,
      updateButtonText:
        data.updateButtonText?.trim() || DEFAULT_APP_RELEASE_CONFIG.updateButtonText,
      updateButtonUrl: cleanConfiguredUrl(
        data.updateButtonUrl,
        DEFAULT_APP_RELEASE_CONFIG.updateButtonUrl
      ),
    };
  }, [data]);

  return { release, isLoading, error };
}
