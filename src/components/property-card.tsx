
'use client';

import Image from 'next/image';
import Link from 'next/link';
import type { Property, Room } from '@/lib/types';
import type { Timestamp } from 'firebase/firestore';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Heart, MapPin, ShieldCheck, CheckCircle, Star, Eye as QuickViewIcon, Scale,
  Wifi, Tv, Wind, UtensilsCrossed, Shield, Bath, Dumbbell, Car, Sun, Coffee, Video, WashingMachine, Bed, Home, Crown, Clock, Award, Navigation, CalendarCheck
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useState, useEffect, useRef, useMemo } from 'react';
import { formatDistanceLabel, getPropertyAvailability } from '@/lib/geo';
import { cn, getImageUrl } from '@/lib/utils';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Separator } from '@/components/ui/separator';
import { ScrollArea } from './ui/scroll-area';
import { useUser, useFirestore } from '@/firebase';
import { doc, updateDoc, arrayUnion, arrayRemove } from 'firebase/firestore';
import { Skeleton } from './ui/skeleton';


const amenityIcons: { [key: string]: React.ReactNode } = {
  "Wi-Fi": <Wifi className="mr-2 h-5 w-5 text-primary" />,
  "AC": <Wind className="mr-2 h-5 w-5 text-primary" />,
  "Furnished": <Bed className="mr-2 h-5 w-5 text-primary" />,
  "Housekeeping": <WashingMachine className="mr-2 h-5 w-5 text-primary" />,
  "TV": <Tv className="mr-2 h-5 w-5 text-primary" />,
  "Laundry": <WashingMachine className="mr-2 h-5 w-5 text-primary" />,
  "Pool": <Sun className="mr-2 h-5 w-5 text-primary" />,
  "Gym": <Dumbbell className="mr-2 h-5 w-5 text-primary" />,
  "Room Service": <UtensilsCrossed className="mr-2 h-5 w-5 text-primary" />,
  "Security": <Shield className="mr-2 h-5 w-5 text-primary" />,
  "Attached Bathroom": <Bath className="mr-2 h-5 w-5 text-primary" />,
  "Breakfast": <Coffee className="mr-2 h-5 w-5 text-primary" />,
  "Lunch": <UtensilsCrossed className="mr-2 h-5 w-5 text-primary" />,
  "Dinner": <UtensilsCrossed className="mr-2 h-5 w-5 text-primary" />,
  "Parking": <Car className="mr-2 h-5 w-5 text-primary" />,
  "CCTV": <Video className="mr-2 h-5 w-5 text-primary" />,
  "Kitchenette": <UtensilsCrossed className="mr-2 h-5 w-5 text-primary" />,
};

type PropertyCardProps = {
  property: Property;
  distanceKm?: number | null;
  isUserBooked?: boolean;
  isUserPreBooked?: boolean;
  isNewListing?: boolean;
  isCompared?: boolean;
  onToggleCompare?: (property: Property) => void;
};

export function PropertyCard({
  property,
  distanceKm = null,
  isUserBooked = false,
  isUserPreBooked = false,
  isNewListing = false,
  isCompared = false,
  onToggleCompare,
}: PropertyCardProps) {
  const { toast } = useToast();
  const { user } = useUser();
  const firestore = useFirestore();
  const [isFavorite, setIsFavorite] = useState(false);
  const [isAnimating, setIsAnimating] = useState(false);
  const [isClient, setIsClient] = useState(false);
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);
  const [isOpeningQuickView, setIsOpeningQuickView] = useState(false);
  const [mapLoaded, setMapLoaded] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const quickViewTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (quickViewTimerRef.current) {
        window.clearTimeout(quickViewTimerRef.current);
      }
    };
  }, []);

  const handleOpenQuickView = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isOpeningQuickView) return;
    setIsOpeningQuickView(true);
    if (quickViewTimerRef.current) {
      window.clearTimeout(quickViewTimerRef.current);
    }
    quickViewTimerRef.current = window.setTimeout(() => {
      setIsQuickViewOpen(true);
      setIsOpeningQuickView(false);
    }, 150);
  };

  const mapUrl = useMemo(() => {
    if (!property?.location) return '';
    return `https://maps.google.com/maps?q=${encodeURIComponent(property.location)}&t=k&z=13&ie=UTF8&iwloc=&output=embed`;
  }, [property?.location]);

  useEffect(() => {
    if (isQuickViewOpen) {
      setMapLoaded(false);
    }
  }, [isQuickViewOpen]);

  useEffect(() => {
    setIsClient(true);
    // A short, royalty-free pop sound in base64 to prevent extra network requests.
    const boopSound = `data:audio/wav;base64,UklGRl9vT19XQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YVlYT19zSUQs/0BVVVVVVVVVVVVWDg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg-`;
    try {
      audioRef.current = new Audio(boopSound);
    } catch (e) {
      console.error("Failed to load audio:", e);
    }
  }, []);

  useEffect(() => {
    if (user?.profile?.wishlist) {
      setIsFavorite(user.profile.wishlist.includes(property.id));
    }
  }, [user, property.id]);

  const handleFavoriteClick = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!user || !firestore) {
      toast({
        variant: 'destructive',
        title: 'Please log in',
        description: 'You need to be logged in to add properties to your wishlist.',
      });
      return;
    }
    
    if (audioRef.current) {
        audioRef.current.play().catch(e => console.error("Audio playback failed:", e));
    }

    setIsAnimating(true);
    setTimeout(() => setIsAnimating(false), 300);

    const userRef = doc(firestore, 'users', user.uid);
    const newFavoriteStatus = !isFavorite;

    try {
      if (newFavoriteStatus) {
        await updateDoc(userRef, {
          wishlist: arrayUnion(property.id),
        });
        toast({ title: 'Added to your wishlist!' });
      } else {
        await updateDoc(userRef, {
          wishlist: arrayRemove(property.id),
        });
        toast({ title: 'Removed from your wishlist' });
      }
      setIsFavorite(newFavoriteStatus);
    } catch (error) {
      console.error('Error updating wishlist:', error);
      toast({
        variant: 'destructive',
        title: 'Update failed',
        description: 'Could not update your wishlist.',
      });
    }
  };
  
  const mainImage = getImageUrl(property.images?.[0]) || { url: 'https://picsum.photos/seed/placeholder/600/400', hint: 'placeholder image' };
  const safePrice = Number.isFinite(Number(property.price)) ? Number(property.price) : 0;
  const safeAmenities = Array.isArray(property.amenities) ? property.amenities : [];
  const availability = useMemo(() => getPropertyAvailability(property), [property]);
  const distanceLabel = useMemo(() => formatDistanceLabel(distanceKm), [distanceKm]);

  const availabilityBadgeClass = useMemo(() => {
    switch (availability.status) {
      case 'available':
        return 'border-emerald-500/40 bg-emerald-600/90 text-white';
      case 'limited':
        return 'border-amber-500/40 bg-amber-500/95 text-white';
      case 'booked':
        return 'border-rose-500/40 bg-rose-600/95 text-white';
      case 'upcoming':
        return 'border-cyan-500/50 bg-cyan-600/90 text-white';
    }
  }, [availability.status]);

  return (
    <>
    <Card
      className={cn(
        'group/card relative flex h-full flex-col overflow-hidden transition-all duration-300 ease-out hover:-translate-y-1 hover:border-primary/30 hover:shadow-xl',
        isOpeningQuickView && 'scale-[0.985] border-primary/50 shadow-2xl ring-2 ring-primary/35'
      )}
    >
      <Link href={`/listings/${property.id}`} className="absolute inset-0 z-0" aria-label={`View details for ${property.title}`} />
      <div className="relative z-10">
        <div className="aspect-video overflow-hidden relative">
          <Image
            src={mainImage.url}
            alt={property.title || 'Property'}
            data-ai-hint={mainImage.hint}
            width={600}
            height={400}
            unoptimized={mainImage.url.startsWith('data:')}
            className="w-full h-full object-cover transition-transform duration-500 ease-out group-hover/card:scale-[1.04]"
          />
           <div
              className={cn(
                'absolute inset-0 z-10 flex items-center justify-center bg-black/55 backdrop-blur-[2px] opacity-0 transition-all duration-300 group-hover/card:opacity-100',
                isOpeningQuickView && 'opacity-100 bg-black/40'
              )}
           >
              <div className="relative flex items-center justify-center">
                {isOpeningQuickView && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute h-12 w-32 rounded-full border-2 border-white/80 bg-white/25 animate-quickview-burst"
                  />
                )}
                <Button
                    variant="secondary"
                    data-testid="quick-view-trigger"
                    className={cn(
                      'z-20 rounded-full px-5 font-semibold shadow-xl transition-all duration-200 hover:scale-105 active:scale-95',
                      isOpeningQuickView && 'scale-95 bg-primary text-primary-foreground'
                    )}
                    onClick={handleOpenQuickView}
                >
                    <QuickViewIcon className="mr-2 h-4 w-4" />
                    Quick View
                </Button>
              </div>
          </div>
          {distanceLabel && (
            <div className="absolute bottom-2 left-2 z-20 inline-flex items-center gap-1 rounded-full bg-slate-950/80 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-sm shadow-sm">
              <Navigation className="h-3 w-3 text-emerald-400" />
              <span>{distanceLabel}</span>
            </div>
          )}
          <div className="absolute bottom-2 right-2 z-20 flex items-center gap-1.5">
            <Badge className={cn('text-[11px] font-semibold shadow-sm border', availabilityBadgeClass)}>
              {availability.status === 'upcoming' && <Clock className="mr-1 h-3 w-3" />}
              {availability.label}
            </Badge>
          </div>
        </div>
         <div className="absolute top-2 left-2 right-12 flex flex-wrap gap-1.5">
            <Badge>{property.type || 'Room'}</Badge>
            {isNewListing && (
              <Badge className="bg-indigo-600 text-white hover:bg-indigo-600">
                New
              </Badge>
            )}
            {property.isSponsored && (
                <Badge variant="sponsored"><Crown className="mr-1 h-3 w-3" />Sponsored</Badge>
            )}
            {property.isAppChoice && (
                <Badge variant="vip"><Award className="mr-1 h-3 w-3" />App&apos;s Choice</Badge>
            )}
            {isUserBooked && (
              <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">
                <CalendarCheck className="mr-1 h-3 w-3" />Booked by You
              </Badge>
            )}
            {!isUserBooked && isUserPreBooked && (
              <Badge className="bg-violet-600 text-white hover:bg-violet-600">
                <Clock className="mr-1 h-3 w-3" />Pre-Booked
              </Badge>
            )}
        </div>
        {isClient && (
            <div className="absolute right-2 top-2 z-20 flex flex-col gap-1.5">
              <Button
                size="icon"
                variant="secondary"
                className={cn(
                    'h-9 w-9 rounded-full transition-all duration-200 group-hover/card:bg-background/80',
                    isFavorite && 'text-red-500',
                    isAnimating && 'animate-heart-pop'
                )}
                onClick={handleFavoriteClick}
                aria-label="Add to wishlist"
              >
                <Heart className={cn('h-5 w-5', isFavorite && 'fill-current')} />
              </Button>
              {onToggleCompare && (
                <Button
                  size="icon"
                  variant="secondary"
                  className={cn(
                    'h-8 w-8 rounded-full transition-all duration-200',
                    isCompared
                      ? 'bg-amber-400 text-neutral-950 hover:bg-amber-300 shadow-md'
                      : 'bg-background/85 text-foreground hover:bg-background'
                  )}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onToggleCompare(property);
                  }}
                  aria-label={isCompared ? 'Remove from comparison' : 'Compare property'}
                  title={isCompared ? 'Selected for comparison' : 'Compare stay'}
                >
                  <Scale className="h-4 w-4" />
                </Button>
              )}
            </div>
        )}
      </div>

      <CardHeader className="relative z-10 flex-grow">
        <CardTitle className="font-logo text-lg animate-text-shimmer bg-gradient-to-r from-property-title-start to-property-title-end bg-[length:200%_auto] text-transparent bg-clip-text">{property.title}</CardTitle>
        <div className="flex items-center gap-2">
            {property.rating && property.rating > 0 && (
            <div className="flex items-center gap-0.5">
                {[...Array(5)].map((_, i) => (
                <Star
                    key={i}
                    className={cn(
                    "h-4 w-4",
                    i < property.rating!
                        ? "fill-yellow-400 text-yellow-400"
                        : "fill-muted stroke-muted-foreground"
                    )}
                />
                ))}
            </div>
            )}
            {property.verified && (
                <Badge variant="secondary" className="border-green-600/50 bg-green-500/20 text-green-600 font-medium">
                <ShieldCheck className="mr-1 h-3 w-3" />
                Verified
                </Badge>
            )}
        </div>
        <div className="flex items-center text-sm text-muted-foreground">
          <MapPin className="mr-1 h-4 w-4 shrink-0" />
          <span className="truncate">{property.location || 'Kolkata'}</span>
        </div>
      </CardHeader>
      <CardContent className="relative z-10 flex flex-col justify-end">
         <div className="flex justify-between items-end gap-2">
            <div>
              <div className="font-headline text-xl font-bold">
                {isClient ? `₹${safePrice.toLocaleString('en-IN')}` : <div className="h-6 w-16 bg-muted rounded animate-pulse" />}
              </div>
              <p className="text-sm text-muted-foreground">/month</p>
            </div>
            <div className="text-right">
              <p className="text-xs font-medium text-muted-foreground">{availability.detail}</p>
              {availability.preBookedCount > 0 && availability.status !== 'upcoming' && (
                <p className="text-[11px] font-medium text-violet-600 dark:text-violet-400">
                  {availability.preBookedCount} pre-booked
                </p>
              )}
            </div>
        </div>
      </CardContent>
    </Card>
      <Dialog open={isQuickViewOpen} onOpenChange={setIsQuickViewOpen}>
        <DialogContent
          data-testid="quick-view-dialog"
          className="max-w-2xl overflow-hidden p-0 gap-0 border-border/80"
        >
          {/* Cinematic Hero Image Banner */}
          <div className="relative h-48 sm:h-56 w-full overflow-hidden bg-muted">
            <Image
              src={mainImage.url}
              alt={property.title || 'Property preview'}
              width={800}
              height={420}
              unoptimized={mainImage.url.startsWith('data:')}
              className="h-full w-full object-cover animate-quickview-hero"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-background via-black/30 to-black/15" />
            <div className="absolute left-4 top-4 flex flex-wrap items-center gap-1.5 animate-quickview-stagger" style={{ animationDelay: '60ms' }}>
              <Badge>{property.type || 'Room'}</Badge>
              {property.verified && (
                <Badge className="bg-emerald-600/95 text-white border-0">
                  <ShieldCheck className="mr-1 h-3 w-3" />
                  Verified
                </Badge>
              )}
              <Badge className={cn('text-[11px] font-semibold shadow-sm border', availabilityBadgeClass)}>
                {availability.label}
              </Badge>
            </div>
            <div className="absolute bottom-3 left-5 right-5 animate-quickview-stagger" style={{ animationDelay: '90ms' }}>
              <DialogHeader className="text-left space-y-1">
                <DialogTitle className="font-logo text-2xl sm:text-3xl leading-tight text-foreground drop-shadow-sm">
                  {property.title}
                </DialogTitle>
                <DialogDescription asChild>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm text-muted-foreground">
                    <span className="inline-flex items-center">
                      <MapPin className="mr-1 h-3.5 w-3.5 text-primary" />
                      <span>{property.location}</span>
                    </span>
                    {distanceLabel && (
                      <span className="inline-flex items-center font-medium text-foreground/80">
                        <Navigation className="mr-1 h-3 w-3 text-emerald-500" />
                        {distanceLabel}
                      </span>
                    )}
                  </div>
                </DialogDescription>
              </DialogHeader>
            </div>
          </div>

          <ScrollArea className="max-h-[52vh] px-6">
            <div className="py-4 space-y-5">
              <p
                className="text-sm text-muted-foreground leading-relaxed animate-quickview-stagger"
                style={{ animationDelay: '130ms' }}
              >
                {property.description}
              </p>

              <div className="space-y-2 animate-quickview-stagger" style={{ animationDelay: '180ms' }}>
                <Separator />
                <h3 className="font-headline text-base font-semibold pt-2">Location</h3>
                <div className="aspect-video w-full overflow-hidden rounded-lg border relative bg-muted">
                  {!mapLoaded && <Skeleton className="absolute inset-0" />}
                  <iframe
                    width="100%"
                    height="100%"
                    loading="lazy"
                    allowFullScreen
                    src={mapUrl}
                    onLoad={() => setMapLoaded(true)}
                    className={cn('transition-opacity duration-500', mapLoaded ? 'opacity-100' : 'opacity-0')}
                  ></iframe>
                </div>
              </div>

              <div className="space-y-2.5 animate-quickview-stagger" style={{ animationDelay: '230ms' }}>
                <Separator />
                <h3 className="font-headline text-base font-semibold pt-2">Amenities</h3>
                <div className="flex flex-wrap gap-2">
                  {safeAmenities.map((amenity) => (
                    <div
                      key={amenity}
                      className="inline-flex items-center rounded-md border bg-muted/40 px-2.5 py-1 text-xs font-medium transition-colors hover:border-primary/40"
                    >
                      {amenityIcons[amenity] || <CheckCircle className="mr-1.5 h-4 w-4 text-primary" />}
                      <span>{amenity}</span>
                    </div>
                  ))}
                </div>
              </div>

              {property.rooms && property.rooms.length > 0 && (
                <div className="space-y-2.5 animate-quickview-stagger" style={{ animationDelay: '280ms' }}>
                  <Separator />
                  <h3 className="font-headline text-base font-semibold pt-2">Available Rooms</h3>
                  <div className="space-y-2">
                    {property.rooms.map((room) => (
                      <div key={room.id} className="flex justify-between items-center rounded-lg border bg-card/70 p-3">
                        <div>
                          <p className="font-semibold text-sm">{room.type} (ID: {room.id})</p>
                          <p className="text-xs text-muted-foreground">{Array.isArray(room.amenities) ? room.amenities.join(', ') : ''}</p>
                        </div>
                        <p className="font-semibold tabular-nums">₹{Number(room.price || 0).toLocaleString('en-IN')}/mo</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </ScrollArea>

          <DialogFooter
            className="flex-row !justify-between items-center border-t bg-muted/25 px-6 py-4 animate-quickview-stagger"
            style={{ animationDelay: '300ms' }}
          >
            <div>
              <p className="font-headline text-2xl font-bold tabular-nums leading-none">
                ₹{safePrice.toLocaleString('en-IN')}
                <span className="text-xs font-normal text-muted-foreground"> /month</span>
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">{availability.detail}</p>
            </div>
            <Button asChild className="transition-transform duration-200 hover:scale-[1.03] active:scale-95">
              <Link href={`/listings/${property.id}`}>View Full Details</Link>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
