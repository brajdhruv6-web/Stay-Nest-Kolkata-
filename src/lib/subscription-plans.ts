import type { SubscriptionPlanName } from './types';

export interface SubscriptionPlanDefinition {
  slug: 'book-now' | 'daily-pass' | '3-days' | '1-week';
  name: SubscriptionPlanName;
  shortLabel: string;
  amountInr: number;
  priceDisplay: string;
  period: string;
  durationDays: number;
  keyPrefix: 'BNW' | 'SNK' | 'VIP';
  description: string;
  features: string[];
  isPopular?: boolean;
  isGolden?: boolean;
  isBookNowOnly?: boolean;
  /** Distinct vibrant button classes for each of the 4 subscription Purchase buttons */
  purchaseButtonClass: string;
  /** Accent text color for the INR price */
  priceTextClass: string;
  /** Subtle card border / surface class */
  cardSurfaceClass: string;
}

export const SUBSCRIPTION_PLANS: SubscriptionPlanDefinition[] = [
  {
    slug: 'book-now',
    name: 'Book Now Pass',
    shortLabel: 'Book Now (3 Days)',
    amountInr: 19,
    priceDisplay: '₹19',
    period: '3 Days Access',
    durationDays: 3,
    keyPrefix: 'BNW',
    description:
      'Budget-friendly pass that exclusively unlocks the Book Now button on every property.',
    features: [
      'Instant Book Now access on all properties',
      'Direct room & property reservation confirmation',
      'Valid for 3 full days from activation',
      'Exclusive to Book Now (excludes Agent Visit)',
    ],
    isBookNowOnly: true,
    purchaseButtonClass:
      'bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-600 text-white font-semibold hover:brightness-110 shadow-md shadow-emerald-600/25 border border-emerald-500/40',
    priceTextClass: 'text-emerald-600 dark:text-emerald-400',
    cardSurfaceClass:
      'border-emerald-500/45 bg-gradient-to-b from-emerald-500/5 via-card to-card',
  },
  {
    slug: 'daily-pass',
    name: 'Daily Pass',
    shortLabel: '1 Day Pass',
    amountInr: 19,
    priceDisplay: '₹19',
    period: '1 Day Access',
    durationDays: 1,
    keyPrefix: 'SNK',
    description:
      'Full Platinum Premium access for 24 hours with landlord contacts and guided visits.',
    features: [
      'Instant Book Now button unlocked',
      'Contact Unlimited Landlords',
      'Agent-Guided Visit Requests',
      'Stay Nest Kolkata Platinum Premium Header',
    ],
    purchaseButtonClass:
      'bg-gradient-to-r from-blue-600 via-sky-600 to-cyan-600 text-white font-semibold hover:brightness-110 shadow-md shadow-sky-600/25 border border-sky-400/40',
    priceTextClass: 'text-blue-600 dark:text-sky-400',
    cardSurfaceClass:
      'border-sky-500/45 bg-gradient-to-b from-sky-500/5 via-card to-card',
  },
  {
    slug: '3-days',
    name: '3 Days',
    shortLabel: '3 Days Plan',
    amountInr: 39,
    priceDisplay: '₹39',
    period: '3 Days Access',
    durationDays: 3,
    keyPrefix: 'SNK',
    description:
      'Royal Amethyst Premium access for 3 full days to compare rooms and book comfortably.',
    features: [
      'Instant Book Now button unlocked',
      'Contact Unlimited Landlords',
      'Agent-Guided Visit Requests',
      'Stay Nest Kolkata Amethyst Premium Header',
    ],
    isPopular: true,
    purchaseButtonClass:
      'bg-gradient-to-r from-violet-600 via-purple-600 to-fuchsia-600 text-white font-semibold hover:brightness-110 shadow-md shadow-purple-600/30 border border-fuchsia-400/40',
    priceTextClass: 'text-violet-600 dark:text-fuchsia-400',
    cardSurfaceClass:
      'border-2 border-fuchsia-500/65 shadow-lg shadow-purple-500/15',
  },
  {
    slug: '1-week',
    name: '1 Week Plan',
    shortLabel: '1 Week Gold',
    amountInr: 49,
    priceDisplay: '₹49',
    period: '7 Days Access',
    durationDays: 7,
    keyPrefix: 'VIP',
    description:
      'Our signature 24K Shining Gold Premium tier for a full week of priority access.',
    features: [
      'Instant Book Now button unlocked',
      'Contact Unlimited Landlords',
      'Priority Agent-Guided Visit Requests',
      'Stay Nest Kolkata 24K Gold Premium Header',
    ],
    isGolden: true,
    purchaseButtonClass: 'premium-gold-btn',
    priceTextClass:
      'bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-600 bg-clip-text text-transparent',
    cardSurfaceClass: 'premium-gold-card',
  },
];

export function getPlanBySlugOrName(value?: string | null): SubscriptionPlanDefinition {
  if (!value) return SUBSCRIPTION_PLANS[2]; // Default to popular 3 Days plan
  const normalized = value.trim().toLowerCase();
  return (
    SUBSCRIPTION_PLANS.find(
      (p) =>
        p.slug === normalized ||
        p.name.toLowerCase() === normalized ||
        p.shortLabel.toLowerCase() === normalized
    ) || SUBSCRIPTION_PLANS[2]
  );
}

export function generateSubscriptionKeyCode(planName: SubscriptionPlanName): string {
  const plan = getPlanBySlugOrName(planName);
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let part1 = '';
  let part2 = '';
  for (let i = 0; i < 4; i++) {
    part1 += chars.charAt(Math.floor(Math.random() * chars.length));
    part2 += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `${plan.keyPrefix}-${part1}-${part2}`;
}

/**
 * Compresses an uploaded image file (QR scanner or payment receipt screenshot)
 * into a clean, sharp JPEG/WebP data URL safely under Firestore's 1 MB document limit.
 */
export async function compressImageToDataUrl(
  file: File,
  options?: { maxDimension?: number; maxDataUrlChars?: number }
): Promise<string> {
  if (!file || !file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (PNG, JPG, or WebP).');
  }

  const maxDimension = options?.maxDimension ?? 960;
  const maxDataUrlChars = options?.maxDataUrlChars ?? 360_000;

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Could not read the selected image.'));
      image.src = objectUrl;
    });

    const scale = Math.min(1, maxDimension / Math.max(img.width || 1, img.height || 1));
    let width = Math.max(1, Math.round(img.width * scale));
    let height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Image processing is not supported in this browser.');
    }

    const qualities = [0.86, 0.76, 0.66, 0.56, 0.46];
    for (let pass = 0; pass < 2; pass++) {
      canvas.width = width;
      canvas.height = height;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);

      for (const quality of qualities) {
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        if (dataUrl.length <= maxDataUrlChars) {
          return dataUrl;
        }
      }
      // Second pass downscales further if image was extremely dense
      width = Math.max(320, Math.round(width * 0.72));
      height = Math.max(320, Math.round(height * 0.72));
    }

    const finalUrl = canvas.toDataURL('image/jpeg', 0.42);
    if (finalUrl.length > 480_000) {
      throw new Error('Image is still too large. Please upload a smaller screenshot.');
    }
    return finalUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
