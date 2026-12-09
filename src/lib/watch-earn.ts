import { parseAdVideoUrl, sanitizeAdUrl, type AdVideoAttachment } from './ad-pool';
import type { PremiumThemeTier } from './premium-themes';

export type RedeemablePlanName =
  | 'Book Now Pass'
  | 'Daily Pass'
  | '3 Days'
  | '1 Week Plan';

export interface CoinPlanConfig {
  planName: RedeemablePlanName;
  coins: number;
  durationDays: number;
  enabled: boolean;
  tagline: string;
  tier: PremiumThemeTier | null;
}

export interface RewardVideoItem {
  id: string;
  title: string;
  sponsorName: string;
  sourceType: 'url' | 'upload';
  videoUrl: string;
  thumbnailUrl?: string;
  videoAttachment?: AdVideoAttachment | null;
  rewardCoins: number;
  minWatchSeconds: number;
  enabled: boolean;
  ctaText?: string;
  ctaLink?: string;
  createdAt?: number;
}

export interface WatchEarnConfig {
  enabled: boolean;
  dailyWatchLimit: number;
  dailyCheckInCoins: number;
  videos: RewardVideoItem[];
  plans: Record<RedeemablePlanName, CoinPlanConfig>;
  updatedAt?: unknown;
  updatedBy?: string;
}

export const REDEEMABLE_PLAN_ORDER: RedeemablePlanName[] = [
  'Book Now Pass',
  'Daily Pass',
  '3 Days',
  '1 Week Plan',
];

export const DEFAULT_COIN_PLANS: Record<RedeemablePlanName, CoinPlanConfig> = {
  'Book Now Pass': {
    planName: 'Book Now Pass',
    coins: 120,
    durationDays: 3,
    enabled: true,
    tagline: 'Unlock instant Book Now across all verified properties for 3 days',
    tier: null,
  },
  'Daily Pass': {
    planName: 'Daily Pass',
    coins: 150,
    durationDays: 1,
    enabled: true,
    tagline: 'Platinum Sapphire theme, landlord contacts & 24h full access',
    tier: 'daily',
  },
  '3 Days': {
    planName: '3 Days',
    coins: 320,
    durationDays: 3,
    enabled: true,
    tagline: 'Royal Amethyst Noir theme, unlimited contacts & guided visits',
    tier: 'three-days',
  },
  '1 Week Plan': {
    planName: '1 Week Plan',
    coins: 500,
    durationDays: 7,
    enabled: true,
    tagline: '24K Imperial Gold Noir VIP theme & 7 full days priority access',
    tier: 'one-week',
  },
};

export const BUNDLED_VIDEO_THUMBNAILS: Record<string, string> = {
  '/videos/stay-nest-kolkata-15s-ad.mp4': '/videos/stay-nest-kolkata-15s-thumb.jpg',
  '/videos/stay-nest-kolkata-atoz-promo.mp4': '/videos/stay-nest-kolkata-atoz-thumb.jpg',
};

export const DEFAULT_REWARD_VIDEOS: RewardVideoItem[] = [
  {
    id: 'reward_staynest_showcase_15s',
    title: 'Stay Nest Kolkata — Verified Stays & 3 Luxury Themes',
    sponsorName: 'Stay Nest Kolkata',
    sourceType: 'url',
    videoUrl: '/videos/stay-nest-kolkata-15s-ad.mp4',
    thumbnailUrl: '/videos/stay-nest-kolkata-15s-thumb.jpg',
    videoAttachment: null,
    rewardCoins: 25,
    minWatchSeconds: 12,
    enabled: true,
    ctaText: 'Explore Plans',
    ctaLink: '/pricing',
    createdAt: 1733600000000,
  },
];

export const DEFAULT_WATCH_EARN_CONFIG: WatchEarnConfig = {
  enabled: true,
  dailyWatchLimit: 10,
  dailyCheckInCoins: 15,
  videos: DEFAULT_REWARD_VIDEOS,
  plans: DEFAULT_COIN_PLANS,
};

export function clampCoinAmount(value: unknown, fallback: number, min = 1, max = 100000): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export function sanitizeThumbnailUrl(raw: string | undefined | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    // Cap embedded data URLs so Firestore app_settings doc stays compact
    return trimmed.length <= 180_000 ? trimmed : '';
  }
  return sanitizeAdUrl(trimmed);
}

export type ResolvedRewardThumbnail =
  | { kind: 'image'; src: string }
  | { kind: 'video-frame'; src: string }
  | { kind: 'fallback' };

export function resolveRewardVideoThumbnail(
  video: Pick<RewardVideoItem, 'sourceType' | 'videoUrl' | 'thumbnailUrl'>
): ResolvedRewardThumbnail {
  const customThumb = sanitizeThumbnailUrl(video.thumbnailUrl);
  if (customThumb) {
    return { kind: 'image', src: customThumb };
  }

  const trimmedUrl = (video.videoUrl || '').trim();
  if (trimmedUrl && BUNDLED_VIDEO_THUMBNAILS[trimmedUrl]) {
    return { kind: 'image', src: BUNDLED_VIDEO_THUMBNAILS[trimmedUrl] };
  }

  if (video.sourceType === 'url') {
    const parsed = parseAdVideoUrl(trimmedUrl);
    if (parsed.kind === 'youtube') {
      return {
        kind: 'image',
        src: `https://i.ytimg.com/vi/${parsed.videoId}/hqdefault.jpg`,
      };
    }
    if (parsed.kind === 'direct') {
      return { kind: 'video-frame', src: parsed.src };
    }
  }

  return { kind: 'fallback' };
}

export function normalizeRewardVideo(raw: Partial<RewardVideoItem>, index = 0): RewardVideoItem {
  const sourceType: 'url' | 'upload' = raw.sourceType === 'upload' ? 'upload' : 'url';
  const videoUrl = typeof raw.videoUrl === 'string' ? raw.videoUrl.trim() : '';
  const sanitizedThumb = sanitizeThumbnailUrl(raw.thumbnailUrl);
  const resolvedThumb =
    sanitizedThumb || (videoUrl && BUNDLED_VIDEO_THUMBNAILS[videoUrl]) || '';

  return {
    id:
      typeof raw.id === 'string' && raw.id.trim().length > 0
        ? raw.id.trim()
        : `reward_vid_${Date.now()}_${index}`,
    title:
      typeof raw.title === 'string' && raw.title.trim().length > 0
        ? raw.title.trim().slice(0, 120)
        : `Featured Reward Video ${index + 1}`,
    sponsorName:
      typeof raw.sponsorName === 'string' && raw.sponsorName.trim().length > 0
        ? raw.sponsorName.trim().slice(0, 80)
        : 'Stay Nest Partner',
    sourceType,
    videoUrl,
    thumbnailUrl: resolvedThumb,
    videoAttachment: raw.videoAttachment ?? null,
    rewardCoins: clampCoinAmount(raw.rewardCoins, 25, 1, 5000),
    minWatchSeconds: clampCoinAmount(raw.minWatchSeconds, 12, 3, 180),
    enabled: raw.enabled !== false,
    ctaText: typeof raw.ctaText === 'string' ? raw.ctaText.trim().slice(0, 40) : '',
    ctaLink: typeof raw.ctaLink === 'string' ? raw.ctaLink.trim().slice(0, 300) : '',
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : Date.now(),
  };
}

export function normalizeWatchEarnConfig(
  raw?: Partial<WatchEarnConfig> | null
): WatchEarnConfig {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_WATCH_EARN_CONFIG,
      videos: [...DEFAULT_REWARD_VIDEOS],
      plans: {
        'Book Now Pass': { ...DEFAULT_COIN_PLANS['Book Now Pass'] },
        'Daily Pass': { ...DEFAULT_COIN_PLANS['Daily Pass'] },
        '3 Days': { ...DEFAULT_COIN_PLANS['3 Days'] },
        '1 Week Plan': { ...DEFAULT_COIN_PLANS['1 Week Plan'] },
      },
    };
  }

  const normalizedPlans = {} as Record<RedeemablePlanName, CoinPlanConfig>;
  for (const planName of REDEEMABLE_PLAN_ORDER) {
    const def = DEFAULT_COIN_PLANS[planName];
    const incoming = raw.plans?.[planName];
    normalizedPlans[planName] = {
      planName,
      coins: clampCoinAmount(incoming?.coins, def.coins, 1, 100000),
      durationDays: clampCoinAmount(incoming?.durationDays, def.durationDays, 1, 365),
      enabled: incoming?.enabled !== false,
      tagline:
        typeof incoming?.tagline === 'string' && incoming.tagline.trim().length > 0
          ? incoming.tagline.trim().slice(0, 160)
          : def.tagline,
      tier: def.tier,
    };
  }

  const rawVideos: unknown[] = Array.isArray(raw.videos) ? raw.videos : DEFAULT_REWARD_VIDEOS;
  const normalizedVideos = rawVideos
    .filter((v): v is Partial<RewardVideoItem> => Boolean(v && typeof v === 'object'))
    .map((v, idx) => normalizeRewardVideo(v, idx));

  return {
    enabled: raw.enabled !== false,
    dailyWatchLimit: clampCoinAmount(raw.dailyWatchLimit, 10, 1, 100),
    dailyCheckInCoins: clampCoinAmount(raw.dailyCheckInCoins, 15, 1, 1000),
    videos: normalizedVideos,
    plans: normalizedPlans,
    updatedAt: raw.updatedAt,
    updatedBy: raw.updatedBy,
  };
}

export function getTodayDateKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function computeAdjustedCoinBalance(
  currentCoins: number | undefined | null,
  delta: number
): { nextCoins: number; appliedDelta: number } {
  const safeCurrent = Math.max(0, Math.floor(Number(currentCoins || 0)));
  const safeDelta = Math.trunc(Number(delta || 0));
  const nextCoins = Math.max(0, Math.min(1000000, safeCurrent + safeDelta));
  return {
    nextCoins,
    appliedDelta: nextCoins - safeCurrent,
  };
}

export interface CoinRedemptionEvaluation {
  canRedeem: boolean;
  reason?: string;
  cost: number;
  remainingCoins: number;
  newExpiryDate: Date;
}

export function evaluateCoinPlanRedemption(params: {
  userCoins: number | undefined | null;
  plan: CoinPlanConfig;
  currentExpiry?: Date | null;
  now?: Date;
}): CoinRedemptionEvaluation {
  const now = params.now ?? new Date();
  const safeCoins = Math.max(0, Math.floor(Number(params.userCoins || 0)));
  const cost = clampCoinAmount(params.plan.coins, 100, 1, 100000);

  const baseTime =
    params.currentExpiry && params.currentExpiry.getTime() > now.getTime()
      ? params.currentExpiry.getTime()
      : now.getTime();
  const newExpiryDate = new Date(baseTime + params.plan.durationDays * 24 * 60 * 60 * 1000);

  if (!params.plan.enabled) {
    return {
      canRedeem: false,
      reason: 'This subscription card is currently paused by the developer.',
      cost,
      remainingCoins: safeCoins,
      newExpiryDate,
    };
  }

  if (safeCoins < cost) {
    return {
      canRedeem: false,
      reason: `You need ${cost - safeCoins} more coins to redeem ${params.plan.planName}.`,
      cost,
      remainingCoins: safeCoins,
      newExpiryDate,
    };
  }

  return {
    canRedeem: true,
    cost,
    remainingCoins: safeCoins - cost,
    newExpiryDate,
  };
}

export function evaluateWatchEligibility(params: {
  todayKey: string;
  lastWatchDate?: string | null;
  watchCountToday?: number | null;
  dailyLimit: number;
}): { canWatch: boolean; usedToday: number; remainingToday: number } {
  const usedToday =
    params.lastWatchDate === params.todayKey
      ? Math.max(0, Math.floor(Number(params.watchCountToday || 0)))
      : 0;
  const remainingToday = Math.max(0, params.dailyLimit - usedToday);
  return {
    canWatch: remainingToday > 0,
    usedToday,
    remainingToday,
  };
}
