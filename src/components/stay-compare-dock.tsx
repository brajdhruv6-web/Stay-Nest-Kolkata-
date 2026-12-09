'use client';

import { useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import {
  ArrowRight,
  Check,
  MapPin,
  Scale,
  ShieldCheck,
  Star,
  X,
} from 'lucide-react';
import type { Property } from '@/lib/types';
import { formatDistanceLabel, getPropertyAvailability } from '@/lib/geo';
import { getImageUrl } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ScrollArea } from '@/components/ui/scroll-area';

export interface ComparedStayEntry {
  property: Property;
  distanceKm: number | null;
}

interface StayCompareDockProps {
  items: ComparedStayEntry[];
  onRemove: (propertyId: string) => void;
  onClear: () => void;
}

export function StayCompareDock({ items, onRemove, onClear }: StayCompareDockProps) {
  const [modalOpen, setModalOpen] = useState(false);

  if (items.length === 0) return null;

  const lowestPrice = items.reduce((min, item) => {
    const p = Number(item.property.price || 0);
    return p > 0 && p < min ? p : min;
  }, Number.POSITIVE_INFINITY);

  const allAmenities = Array.from(
    new Set(
      items.flatMap((item) =>
        Array.isArray(item.property.amenities) ? item.property.amenities : []
      )
    )
  ).slice(0, 12);

  return (
    <>
      <div
        data-testid="stay-compare-dock"
        className="fixed bottom-4 left-1/2 z-40 w-[calc(100%-1.5rem)] max-w-3xl -translate-x-1/2 rounded-xl border border-neutral-800 bg-neutral-950/95 px-4 py-3 text-white shadow-2xl backdrop-blur-md animate-in slide-in-from-bottom-4 duration-200"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3 overflow-x-auto">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-400 text-neutral-950">
              <Scale className="h-4 w-4" />
            </span>
            <div className="flex items-center gap-2 overflow-x-auto">
              {items.map(({ property }) => (
                <div
                  key={property.id}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-white/15 bg-white/10 px-2.5 py-1 text-xs font-medium"
                >
                  <span className="max-w-[115px] truncate">{property.title}</span>
                  <button
                    type="button"
                    onClick={() => onRemove(property.id)}
                    aria-label={`Remove ${property.title} from compare`}
                    className="text-white/65 hover:text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onClear}
              className="h-8 text-xs text-white/75 hover:bg-white/10 hover:text-white"
            >
              Clear
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => setModalOpen(true)}
              className="h-8 bg-amber-400 px-3.5 text-xs font-bold text-neutral-950 hover:bg-amber-300"
            >
              Compare ({items.length}/3)
            </Button>
          </div>
        </div>
      </div>

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 font-headline text-2xl">
              <Scale className="h-5 w-5 text-primary" />
              Side-by-Side Stay Comparison
            </DialogTitle>
            <DialogDescription>
              Compare monthly rent, distance, ratings, availability, and amenities across your
              shortlisted Kolkata stays.
            </DialogDescription>
          </DialogHeader>

          <ScrollArea className="max-h-[72vh] pr-2">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 pt-2">
              {items.map(({ property, distanceKm }) => {
                const img = getImageUrl(property.images?.[0]) || {
                  url: 'https://picsum.photos/seed/placeholder/600/400',
                  hint: 'stay preview',
                };
                const price = Number(property.price || 0);
                const isBestPrice = items.length > 1 && price === lowestPrice;
                const availability = getPropertyAvailability(property);
                const distanceLabel = formatDistanceLabel(distanceKm);
                const amenitySet = new Set(
                  Array.isArray(property.amenities) ? property.amenities : []
                );

                return (
                  <div
                    key={property.id}
                    className="flex flex-col rounded-xl border bg-card overflow-hidden"
                  >
                    <div className="relative aspect-video bg-muted">
                      <Image
                        src={img.url}
                        alt={property.title}
                        width={420}
                        height={240}
                        unoptimized={img.url.startsWith('data:')}
                        className="h-full w-full object-cover"
                      />
                      {isBestPrice && (
                        <span className="absolute left-2 top-2 rounded bg-emerald-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white shadow">
                          Best Value
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => onRemove(property.id)}
                        aria-label={`Remove ${property.title}`}
                        className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white hover:bg-black"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="flex flex-1 flex-col space-y-3 p-4">
                      <div>
                        <h3 className="font-headline text-base font-bold leading-snug line-clamp-2">
                          {property.title}
                        </h3>
                        <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                          <MapPin className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{property.location || 'Kolkata'}</span>
                        </p>
                      </div>

                      <div className="flex items-baseline justify-between border-y py-2.5">
                        <span className="font-headline text-2xl font-bold tabular-nums">
                          ₹{price.toLocaleString('en-IN')}
                          <span className="text-xs font-normal text-muted-foreground">/mo</span>
                        </span>
                        <span className="text-xs font-semibold text-muted-foreground">
                          {property.type || 'Room'}
                        </span>
                      </div>

                      <dl className="space-y-1.5 text-xs">
                        <div className="flex items-center justify-between">
                          <dt className="text-muted-foreground">Distance</dt>
                          <dd className="font-semibold">{distanceLabel || 'Kolkata'}</dd>
                        </div>
                        <div className="flex items-center justify-between">
                          <dt className="text-muted-foreground">Rating</dt>
                          <dd className="inline-flex items-center gap-1 font-semibold tabular-nums">
                            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                            {property.rating ? Number(property.rating).toFixed(1) : 'New'}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between">
                          <dt className="text-muted-foreground">Availability</dt>
                          <dd className="font-semibold">{availability.label}</dd>
                        </div>
                        <div className="flex items-center justify-between">
                          <dt className="text-muted-foreground">Gender</dt>
                          <dd className="font-semibold">{property.gender || 'Co-ed'}</dd>
                        </div>
                        <div className="flex items-center justify-between">
                          <dt className="text-muted-foreground">Verified</dt>
                          <dd className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                            {property.verified ? (
                              <>
                                <ShieldCheck className="h-3.5 w-3.5" /> Yes
                              </>
                            ) : (
                              'Standard'
                            )}
                          </dd>
                        </div>
                      </dl>

                      {allAmenities.length > 0 && (
                        <div className="border-t pt-2.5 space-y-1">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                            Amenities
                          </p>
                          <ul className="grid grid-cols-2 gap-1 text-xs">
                            {allAmenities.map((am) => {
                              const hasIt = amenitySet.has(am);
                              return (
                                <li
                                  key={am}
                                  className={
                                    hasIt
                                      ? 'flex items-center gap-1 text-foreground'
                                      : 'flex items-center gap-1 text-muted-foreground/45 line-through'
                                  }
                                >
                                  <Check className="h-3 w-3 shrink-0" />
                                  <span className="truncate">{am}</span>
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      )}

                      <div className="mt-auto pt-3">
                        <Button asChild className="w-full h-9 text-xs font-semibold">
                          <Link href={`/listings/${property.id}`} onClick={() => setModalOpen(false)}>
                            <span>View Full Property</span>
                            <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                          </Link>
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </ScrollArea>
        </DialogContent>
      </Dialog>
    </>
  );
}
