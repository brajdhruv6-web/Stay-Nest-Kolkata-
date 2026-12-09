import type { AppReleaseConfig } from '@/lib/types';

export const CODE_APP_VERSION = '2.0';
export const APP_VERSION_STORAGE_KEY = 'staynest_installed_app_version';
export const APP_UPDATE_DISMISSED_KEY = 'staynest_update_dismissed_version';

export const LEGACY_DEAD_URLS = new Set([
  'https://neststoreinc.weebly.com/download-app.html',
  'https://bit.ly/staynestkolkata',
  'http://bit.ly/staynestkolkata',
]);

export function isLegacyDeadUrl(url?: string | null): boolean {
  if (!url) return false;
  return LEGACY_DEAD_URLS.has(url.trim().toLowerCase());
}

export const DEFAULT_APP_RELEASE_CONFIG: AppReleaseConfig = {
  latestVersion: '2.0',
  minSupportedVersion: '2.0',
  forceUpdate: false,
  releaseNotes:
    'Stay Nest Kolkata v2.0 is here with instant Book Now, the ₹19 3-Day Pass, Golden 1-Week Premium, AI OYO Room Photo Studio, and faster performance.',
  androidDownloadText: 'Download & Install APK (v2.0)',
  androidDownloadUrl: '',
  androidApk: null,
  iosDownloadText: 'Install on iOS / Download IPA',
  iosDownloadUrl: '',
  iosIpa: null,
  shareButtonText: 'Share App',
  shareUrl: '',
  shareMessage: 'Find student rooms, PGs & hotels in Kolkata with Stay Nest Kolkata v2.0!',
  updateModalTitle: 'Update Available — Stay Nest v2.0',
  updateButtonText: 'Update Now to v2.0',
  updateButtonUrl: '',
  updateApk: null,
};

/**
 * Compares two version strings (e.g. "1.0" vs "2.0", "2.1.3" vs "2.10").
 * Returns -1 if a < b, 0 if equal, 1 if a > b.
 */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string) =>
    v
      .trim()
      .replace(/^v/i, '')
      .split('.')
      .map((part) => {
        const n = parseInt(part.replace(/[^0-9]/g, ''), 10);
        return Number.isNaN(n) ? 0 : n;
      });

  const pa = parse(a || '1.0');
  const pb = parse(b || '1.0');
  const maxLen = Math.max(pa.length, pb.length);

  for (let i = 0; i < maxLen; i++) {
    const na = pa[i] ?? 0;
    const nb = pb[i] ?? 0;
    if (na < nb) return -1;
    if (na > nb) return 1;
  }
  return 0;
}

export type VersionDetectionResult = {
  version: string;
  source: 'native-query' | 'native-ua' | 'storage' | 'profile-legacy' | 'fresh';
  isNativeWrapper: boolean;
};

/**
 * Detects the user's current installed app version across:
 * 1. Native Android/iOS WebView query parameter (?appVersion=1.0)
 * 2. Native WebView User-Agent token (StayNestKolkata/1.0 or StayNestApp/1.0)
 * 3. Persisted client version in localStorage
 * 4. Signed-in Firestore user profile lastAppVersion (pre-v2.0 accounts default to "1.0")
 * 5. Brand-new visitor (initialized to CODE_APP_VERSION so future bumps trigger updates)
 */
export function detectClientAppVersion(options?: {
  isAuthenticated?: boolean;
  profileLastVersion?: string | null;
}): VersionDetectionResult {
  if (typeof window === 'undefined') {
    return { version: CODE_APP_VERSION, source: 'fresh', isNativeWrapper: false };
  }

  // 1. Check native WebView query param (?appVersion=1.0)
  try {
    const params = new URLSearchParams(window.location.search);
    const queryVer = params.get('appVersion') || params.get('app_version');
    if (queryVer && /^\d+(\.\d+)*$/.test(queryVer.trim().replace(/^v/i, ''))) {
      return {
        version: queryVer.trim().replace(/^v/i, ''),
        source: 'native-query',
        isNativeWrapper: true,
      };
    }
  } catch (err) {
    console.error('Error parsing appVersion query param:', err);
  }

  // 2. Check custom Android/iOS WebView User-Agent
  try {
    const uaMatch = navigator.userAgent.match(/StayNest(?:Kolkata|App)\/(\d+(?:\.\d+)*)/i);
    if (uaMatch && uaMatch[1]) {
      return {
        version: uaMatch[1],
        source: 'native-ua',
        isNativeWrapper: true,
      };
    }
  } catch (err) {
    console.error('Error reading userAgent for app version:', err);
  }

  // 3. Check localStorage version
  let storedVersion: string | null = null;
  try {
    storedVersion = window.localStorage.getItem(APP_VERSION_STORAGE_KEY);
  } catch (err) {
    console.error('Error reading localStorage app version:', err);
  }

  if (storedVersion) {
    return {
      version: storedVersion,
      source: 'storage',
      isNativeWrapper: false,
    };
  }

  // 4. Existing signed-in user from v1.0 (before version tracking existed) or with older lastAppVersion
  if (options?.isAuthenticated) {
    const profileVer = options.profileLastVersion?.trim();
    if (!profileVer) {
      return {
        version: '1.0',
        source: 'profile-legacy',
        isNativeWrapper: false,
      };
    }
    return {
      version: profileVer,
      source: 'profile-legacy',
      isNativeWrapper: false,
    };
  }

  // 5. Brand-new visitor: stamp current shipped code version so future developer bumps (e.g. 2.1, 3.0) trigger updates
  try {
    window.localStorage.setItem(APP_VERSION_STORAGE_KEY, CODE_APP_VERSION);
  } catch (err) {
    console.error('Error storing initial app version:', err);
  }

  return {
    version: CODE_APP_VERSION,
    source: 'fresh',
    isNativeWrapper: false,
  };
}

/**
 * Saves upgraded version locally and clears stale browser caches / service workers
 * so returning users immediately receive the newest app assets.
 */
export async function applyWebClientUpgrade(targetVersion: string): Promise<void> {
  if (typeof window === 'undefined') return;

  try {
    window.localStorage.setItem(APP_VERSION_STORAGE_KEY, targetVersion);
    window.sessionStorage.removeItem(APP_UPDATE_DISMISSED_KEY);
  } catch (err) {
    console.error('Failed to persist upgraded app version:', err);
  }

  try {
    if ('caches' in window) {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((key) => window.caches.delete(key)));
    }
  } catch (err) {
    console.error('Failed to clear browser caches during update:', err);
  }

  try {
    if ('serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((reg) => reg.unregister()));
    }
  } catch (err) {
    console.error('Failed to refresh service workers during update:', err);
  }
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
