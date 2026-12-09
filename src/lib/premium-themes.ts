export type PremiumThemeTier = 'daily' | 'three-days' | 'one-week';

export interface PremiumThemeConfig {
  tier: PremiumThemeTier;
  planName: 'Daily Pass' | '3 Days' | '1 Week Plan';
  themeTitle: string;
  subtitle: string;
  enteringLabel: string;
  badgeLabel: string;
  perks: string[];
  accentHex: string;
  secondaryHex: string;
  isDarkTheme: boolean;
}

export const PREMIUM_THEME_CONFIGS: Record<PremiumThemeTier, PremiumThemeConfig> = {
  daily: {
    tier: 'daily',
    planName: 'Daily Pass',
    themeTitle: 'Platinum Sapphire',
    subtitle: 'Architectural ice-slate precision with crisp sapphire accents',
    enteringLabel: 'ACTIVATING PLATINUM SAPPHIRE EDITION',
    badgeLabel: 'Daily Platinum',
    perks: ['Platinum Ice-Slate App Theme', 'Instant Book Now & Direct Contacts', '24h Full Executive Access'],
    accentHex: '#0284c7',
    secondaryHex: '#38bdf8',
    isDarkTheme: false,
  },
  'three-days': {
    tier: 'three-days',
    planName: '3 Days',
    themeTitle: 'Royal Amethyst Noir',
    subtitle: 'Deep midnight velvet obsidian illuminated with orchid-violet glow',
    enteringLabel: 'ENTERING ROYAL AMETHYST EDITION',
    badgeLabel: '3-Day Royal Amethyst',
    perks: ['Royal Amethyst Noir App Theme', 'Unlimited Landlord Contacts', 'Guided Visit Priority'],
    accentHex: '#a855f7',
    secondaryHex: '#e879f9',
    isDarkTheme: true,
  },
  'one-week': {
    tier: 'one-week',
    planName: '1 Week Plan',
    themeTitle: '24K Imperial Gold Noir',
    subtitle: 'Bespoke obsidian-espresso surfaces forged with luminous 24K gold',
    enteringLabel: 'UNLOCKING 24K IMPERIAL GOLD EDITION',
    badgeLabel: '1-Week 24K Gold VIP',
    perks: ['Signature 24K Gold Noir App Theme', '7 Days Priority VIP Access', 'Direct Contacts & Instant Booking'],
    accentHex: '#eab308',
    secondaryHex: '#fde047',
    isDarkTheme: true,
  },
};

export const SUBSCRIPTION_ACTIVATED_EVENT = 'staynest:subscription-activated';
export const PREVIEW_PREMIUM_THEME_EVENT = 'staynest:preview-premium-theme';

export function resolveActivePremiumTheme(profile?: {
  role?: string;
  status?: string;
  subscriptionPlan?: string;
  subscriptionExpires?: { toDate?: () => Date } | Date | null;
} | null): PremiumThemeTier | null {
  if (!profile) return null;
  if (profile.status === 'frozen' || profile.status === 'deleted') return null;

  const plan = profile.subscriptionPlan;
  if (!plan) return null;

  let expiresAt: Date | null = null;
  if (profile.subscriptionExpires instanceof Date) {
    expiresAt = profile.subscriptionExpires;
  } else if (
    profile.subscriptionExpires &&
    typeof profile.subscriptionExpires.toDate === 'function'
  ) {
    expiresAt = profile.subscriptionExpires.toDate();
  }

  if (!expiresAt || expiresAt.getTime() <= Date.now()) {
    return null;
  }

  if (plan === 'Daily Pass' || plan === '1 Day') return 'daily';
  if (plan === '3 Days' || plan === '4 Days') return 'three-days';
  if (plan === '1 Week Plan' || plan === '1 Month') return 'one-week';
  return null;
}

export function triggerSubscriptionActivationCeremony(
  tier: PremiumThemeTier,
  options?: { isFreeWelcomeGift?: boolean }
) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(SUBSCRIPTION_ACTIVATED_EVENT, {
      detail: { tier, isFreeWelcomeGift: Boolean(options?.isFreeWelcomeGift) },
    })
  );
}

export function triggerPremiumThemePreview(tier: PremiumThemeTier | null) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(PREVIEW_PREMIUM_THEME_EVENT, {
      detail: { tier },
    })
  );
}
