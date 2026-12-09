export const AD_SHOWN_SESSION_KEY = 'staynest_prelaunch_ad_shown_v1';
export const AD_LAST_PLAYED_ID_KEY = 'staynest_prelaunch_last_ad_id_v1';

export interface AdVideoAttachment {
  videoId: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  totalChunks: number;
  uploadedAt: number;
}

export interface PrelaunchAdItem {
  id: string;
  enabled: boolean;
  sourceType: 'url' | 'upload';
  videoUrl: string;
  videoAttachment?: AdVideoAttachment | null;
  adLink: string;
  brandName: string;
  headline: string;
  ctaText: string;
  skipAfterSeconds: number;
  createdAt?: number;
}

export interface PrelaunchAdConfig {
  enabled: boolean;
  sourceType: 'url' | 'upload';
  videoUrl: string;
  videoAttachment?: AdVideoAttachment | null;
  adLink: string;
  brandName: string;
  headline: string;
  ctaText: string;
  skipAfterSeconds: number;
  frequency: 'session' | 'always';
  mixMode?: 'random';
  ads?: PrelaunchAdItem[];
  updatedAt?: any;
  updatedBy?: string;
}

export interface NormalizedAdPoolConfig {
  enabled: boolean;
  frequency: 'session' | 'always';
  mixMode: 'random';
  ads: PrelaunchAdItem[];
}

export const DEFAULT_PRELAUNCH_AD_CONFIG: PrelaunchAdConfig = {
  enabled: false,
  sourceType: 'url',
  videoUrl: '',
  videoAttachment: null,
  adLink: '',
  brandName: 'Stay Nest Partner',
  headline: 'Featured Offer',
  ctaText: 'Visit Offer',
  skipAfterSeconds: 5,
  frequency: 'session',
  mixMode: 'random',
  ads: [],
};

/**
 * Strictly validates ad redirect and video URLs.
 * Allows only https://, http://, or relative paths starting with "/".
 * Blocks javascript:, data:, vbscript:, and malformed URLs.
 */
export function sanitizeAdUrl(raw: string | undefined | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('file:')
  ) {
    return '';
  }

  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }

  const candidate = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : trimmed.includes('.') && !trimmed.includes(' ')
    ? `https://${trimmed}`
    : '';

  if (!candidate) return '';

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

export type ParsedAdVideoSource =
  | { kind: 'youtube'; embedUrl: string; videoId: string }
  | { kind: 'direct'; src: string }
  | { kind: 'none' };

/**
 * Builds a clean privacy-enhanced YouTube embed URL with sound enabled by default,
 * captions/annotations forcibly disabled, controls hidden, and JS API enabled for playback control.
 */
export function buildYouTubeAdEmbedUrl(
  videoId: string,
  options?: { muted?: boolean; origin?: string }
): string {
  const params = new URLSearchParams({
    autoplay: '1',
    mute: options?.muted ? '1' : '0',
    playsinline: '1',
    rel: '0',
    controls: '0',
    modestbranding: '1',
    iv_load_policy: '3',
    cc_load_policy: '0',
    disablekb: '1',
    fs: '0',
    showinfo: '0',
    enablejsapi: '1',
  });
  if (options?.origin) {
    params.set('origin', options.origin);
  }
  return `https://www.youtube-nocookie.com/embed/${videoId}?${params.toString()}`;
}

/**
 * Parses an external video link into either a safe YouTube embed URL or a direct HTML5 video URL.
 */
export function parseAdVideoUrl(rawUrl: string | undefined | null): ParsedAdVideoSource {
  const safe = sanitizeAdUrl(rawUrl);
  if (!safe) return { kind: 'none' };

  if (safe.startsWith('/')) {
    return { kind: 'direct', src: safe };
  }

  try {
    const parsed = new URL(safe);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();

    let ytId = '';
    if (host === 'youtu.be') {
      ytId = parsed.pathname.split('/').filter(Boolean)[0] || '';
    } else if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      if (parsed.pathname === '/watch') {
        ytId = parsed.searchParams.get('v') || '';
      } else if (parsed.pathname.startsWith('/shorts/')) {
        ytId = parsed.pathname.split('/')[2] || '';
      } else if (parsed.pathname.startsWith('/embed/')) {
        ytId = parsed.pathname.split('/')[2] || '';
      }
    }

    if (ytId && /^[A-Za-z0-9_-]{11}$/.test(ytId)) {
      return {
        kind: 'youtube',
        videoId: ytId,
        embedUrl: buildYouTubeAdEmbedUrl(ytId, { muted: false }),
      };
    }

    return { kind: 'direct', src: safe };
  } catch {
    return { kind: 'none' };
  }
}

export function extractDisplayDomain(url: string | undefined | null): string {
  const safe = sanitizeAdUrl(url);
  if (!safe) return '';
  if (safe.startsWith('/')) return 'staynestkolkata.app';
  try {
    return new URL(safe).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function clampSkipSeconds(value: unknown, fallback = 5): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(30, Math.round(value)));
}

export function isAdItemPlayable(item: Pick<PrelaunchAdItem, 'sourceType' | 'videoUrl' | 'videoAttachment'>): boolean {
  if (item.sourceType === 'upload') {
    return Boolean(item.videoAttachment?.videoId);
  }
  return parseAdVideoUrl(item.videoUrl).kind !== 'none';
}

function normalizeAdItem(raw: Partial<PrelaunchAdItem>, fallbackId: string): PrelaunchAdItem {
  const sourceType = raw.sourceType === 'upload' ? 'upload' : 'url';
  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : fallbackId,
    enabled: raw.enabled !== false,
    sourceType,
    videoUrl: sanitizeAdUrl(raw.videoUrl),
    videoAttachment: raw.videoAttachment || null,
    adLink: sanitizeAdUrl(raw.adLink),
    brandName: (raw.brandName || '').trim() || 'Stay Nest Partner',
    headline: (raw.headline || '').trim() || 'Featured Offer',
    ctaText: (raw.ctaText || '').trim() || 'Visit Offer',
    skipAfterSeconds: clampSkipSeconds(raw.skipAfterSeconds, 5),
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : Date.now(),
  };
}

/**
 * Normalizes Firestore `app_settings/ad_config` supporting both the new multi-ad `ads[]` pool
 * and legacy single-ad documents transparently.
 */
export function normalizeAdConfig(
  raw: Partial<PrelaunchAdConfig> | null | undefined
): NormalizedAdPoolConfig {
  if (!raw) {
    return {
      enabled: false,
      frequency: 'session',
      mixMode: 'random',
      ads: [],
    };
  }

  const frequency: 'session' | 'always' = raw.frequency === 'always' ? 'always' : 'session';
  const enabled = Boolean(raw.enabled);

  if (Array.isArray(raw.ads)) {
    const normalizedAds = (raw.ads as Array<Partial<PrelaunchAdItem> | null | undefined>)
      .filter((entry): entry is Partial<PrelaunchAdItem> => Boolean(entry && typeof entry === 'object'))
      .map((entry, idx) => normalizeAdItem(entry, `ad_item_${idx + 1}`));

    return {
      enabled,
      frequency,
      mixMode: 'random',
      ads: normalizedAds,
    };
  }

  // Backward compatibility: migrate legacy single-ad fields into a 1-item pool
  const legacyItem = normalizeAdItem(
    {
      id: 'legacy_primary_ad',
      enabled: true,
      sourceType: raw.sourceType,
      videoUrl: raw.videoUrl,
      videoAttachment: raw.videoAttachment,
      adLink: raw.adLink,
      brandName: raw.brandName,
      headline: raw.headline,
      ctaText: raw.ctaText,
      skipAfterSeconds: raw.skipAfterSeconds,
    },
    'legacy_primary_ad'
  );

  return {
    enabled,
    frequency,
    mixMode: 'random',
    ads: isAdItemPlayable(legacyItem) ? [legacyItem] : [],
  };
}

/**
 * Returns all active ads in the pool that have a valid playable video source.
 */
export function getPlayableActiveAds(ads: PrelaunchAdItem[]): PrelaunchAdItem[] {
  return ads.filter((item) => item.enabled && isAdItemPlayable(item));
}

/**
 * Picks a random playable active ad from the pool for mixed playback.
 * When 2 or more active ads exist, avoids repeating `lastShownAdId` back-to-back.
 */
export function pickRandomMixedAd(
  ads: PrelaunchAdItem[],
  lastShownAdId?: string | null,
  rng: () => number = Math.random
): PrelaunchAdItem | null {
  const playable = getPlayableActiveAds(ads);
  if (playable.length === 0) return null;
  if (playable.length === 1) return playable[0];

  const nonRepeating = lastShownAdId
    ? playable.filter((ad) => ad.id !== lastShownAdId)
    : playable;
  const candidates = nonRepeating.length > 0 ? nonRepeating : playable;

  const rawRandom = rng();
  const safeRandom = Number.isFinite(rawRandom)
    ? Math.min(0.999999999, Math.max(0, rawRandom))
    : 0;
  const index = Math.floor(safeRandom * candidates.length);
  return candidates[index] || candidates[0];
}

export function adItemToPlayerConfig(
  item: PrelaunchAdItem,
  frequency: 'session' | 'always'
): PrelaunchAdConfig {
  return {
    enabled: true,
    sourceType: item.sourceType,
    videoUrl: item.videoUrl,
    videoAttachment: item.videoAttachment || null,
    adLink: item.adLink,
    brandName: item.brandName || 'Sponsored',
    headline: item.headline || 'Featured Promotion',
    ctaText: item.ctaText || 'Visit Offer',
    skipAfterSeconds: clampSkipSeconds(item.skipAfterSeconds, 5),
    frequency,
    mixMode: 'random',
  };
}

export type AutoplayErrorAction = 'retry-unmuted' | 'mute-fallback' | 'failed';

/**
 * Classifies HTMLMediaElement.play() rejections so transient AbortError races
 * (e.g. from fast mount/load timing) NEVER needlessly mute the ad audio.
 */
export function classifyAutoplayError(err: unknown): AutoplayErrorAction {
  const name =
    err && typeof err === 'object' && 'name' in err
      ? String((err as { name?: unknown }).name || '')
      : '';
  const message =
    err && typeof err === 'object' && 'message' in err
      ? String((err as { message?: unknown }).message || '').toLowerCase()
      : '';

  if (name === 'AbortError' || message.includes('interrupted by a new load')) {
    return 'retry-unmuted';
  }
  if (
    name === 'NotAllowedError' ||
    message.includes('user didn\'t interact') ||
    message.includes('not allowed') ||
    message.includes('autoplay')
  ) {
    return 'mute-fallback';
  }
  return 'failed';
}

/**
 * Determines whether a YouTube ad iframe should start muted initially so autoplay
 * begins immediately without getting stuck on YouTube's paused red Play screen
 * (especially on iOS/iPadOS Safari and on pre-launch page load before any tap).
 */
export function shouldStartYouTubeMuted(params: {
  hasUserGesture: boolean;
  isAppleTouchDevice: boolean;
}): boolean {
  if (!params.hasUserGesture) return true;
  if (params.isAppleTouchDevice) return true;
  return false;
}

/**
 * Detects iOS / iPadOS (including iPadOS 13+ reporting Macintosh with touch points).
 */
export function detectAppleTouchDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  if (/Macintosh/i.test(ua) && typeof navigator.maxTouchPoints === 'number' && navigator.maxTouchPoints > 1) {
    return true;
  }
  return false;
}

/**
 * Strictly decides whether the YouTube iframe should be revealed to the viewer.
 * Never reveals while unstarted (-1), paused (2), or ended (0) so YouTube's red Play button,
 * channel avatar, video title, and end-screen recommendations stay completely hidden.
 */
export function isYouTubeFrameVisible(params: {
  videoReady: boolean;
  isPlaying: boolean;
  isCompleted: boolean;
  hasError: boolean;
}): boolean {
  return params.videoReady && params.isPlaying && !params.isCompleted && !params.hasError;
}

/**
 * Computes full-video watch progress for strict Watch & Earn reward unlocking.
 * Rewards ONLY unlock when the entire video finishes (ended === true or within 0.35s of full duration).
 */
export function computeFullVideoWatchProgress(params: {
  currentTime: number;
  duration: number;
  ended?: boolean;
  fallbackDurationSeconds?: number;
}): {
  secondsLeft: number;
  progressPct: number;
  isComplete: boolean;
} {
  const safeCurrent = Math.max(0, Number.isFinite(params.currentTime) ? params.currentTime : 0);
  const validDuration =
    Number.isFinite(params.duration) && params.duration > 0
      ? params.duration
      : Math.max(1, params.fallbackDurationSeconds ?? 15);

  if (
    params.ended ||
    (Number.isFinite(params.duration) && params.duration > 0 && safeCurrent >= params.duration - 0.35)
  ) {
    return {
      secondsLeft: 0,
      progressPct: 100,
      isComplete: true,
    };
  }

  const secondsLeft = Math.max(1, Math.ceil(validDuration - safeCurrent));
  const progressPct = Math.min(99, Math.max(0, Math.round((safeCurrent / validDuration) * 100)));
  return {
    secondsLeft,
    progressPct,
    isComplete: false,
  };
}


