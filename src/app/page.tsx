
'use client';

import { Suspense, useState, useCallback, useMemo, useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import { PropertyCard } from '@/components/property-card';
import { SearchFilters, type AvailabilityFilterValue } from '@/components/search-filters';
import { useUserLocation } from '@/components/user-location-provider';
import type { PropertyType, Property, PropertyBooking } from '@/lib/types';
import { Skeleton } from '@/components/ui/skeleton';
import { useFirestore, useCollection, useMemoFirebase, useUser } from '@/firebase';
import { collection, query, where } from 'firebase/firestore';
import { SearchX, SlidersHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { mockProperties } from '@/lib/mock-data';
import { calculateDistanceKm, getPropertyAvailability, KOLKATA_CENTER, parseSafeDate, resolvePropertyCoordinates } from '@/lib/geo';
import { StayCompareDock } from '@/components/stay-compare-dock';
import { useToast } from '@/hooks/use-toast';

const defaultMaxPrice = 100000;

function Listings() {
  const searchParams = useSearchParams();
  const initialLocation = searchParams.get('location') || '';
  const { coords: userCoords } = useUserLocation();
  const { user } = useUser();
  const { toast } = useToast();

  const [comparedIds, setComparedIds] = useState<string[]>([]);

  const [filters, setFilters] = useState({
    location: initialLocation,
    priceRange: [0, defaultMaxPrice] as [number, number],
    types: [] as PropertyType[],
    amenities: [] as string[],
    rating: 0,
    gender: 'Couple',
    availability: 'all' as AvailabilityFilterValue,
  });

  useEffect(() => {
    setFilters((prev) => ({ ...prev, location: initialLocation }));
  }, [initialLocation]);

  const firestore = useFirestore();

  const propertiesCollection = useMemoFirebase(() => {
    if (!firestore) return null;
    return collection(firestore, 'properties');
  }, [firestore]);

  const { data: propertiesFromFirestore, isLoading: propertiesLoading } = useCollection<Property>(propertiesCollection);

  const userBookingsQuery = useMemoFirebase(() => {
    if (!firestore || !user?.uid) return null;
    return query(collection(firestore, 'bookings'), where('userId', '==', user.uid));
  }, [firestore, user?.uid]);

  const { data: userBookings } = useCollection<PropertyBooking>(userBookingsQuery);

  const isLoading = !firestore || propertiesLoading;

  const handleFilterChange = useCallback((newFilters: typeof filters) => {
    setFilters(newFilters);
  }, []);

  const firestorePropertyIds = useMemo(() => {
    return new Set((propertiesFromFirestore || []).map((p) => p.id));
  }, [propertiesFromFirestore]);

  const { bookedPropertyIds, preBookedPropertyIds } = useMemo(() => {
    const booked = new Set<string>();
    const preBooked = new Set<string>();
    (userBookings || []).forEach((b) => {
      if (b.status === 'cancelled') return;
      if (b.bookingType === 'pre_book' || b.status === 'pre_booked') {
        preBooked.add(b.propertyId);
      } else {
        booked.add(b.propertyId);
      }
    });
    return { bookedPropertyIds: booked, preBookedPropertyIds: preBooked };
  }, [userBookings]);

  const allProperties = useMemo(() => {
    const firestoreProps = propertiesFromFirestore || [];
    const mockProps = mockProperties.filter(
      (mockProp) => !firestoreProps.some((fp) => fp.id === mockProp.id)
    );
    return [...firestoreProps, ...mockProps];
  }, [propertiesFromFirestore]);

  const maxPriceLimit = useMemo(() => {
    const highest = allProperties.reduce((max, p) => {
      const price = Number(p.price || 0);
      return Number.isFinite(price) && price > max ? price : max;
    }, defaultMaxPrice);
    return Math.max(defaultMaxPrice, Math.ceil(highest / 5000) * 5000);
  }, [allProperties]);

  const effectiveCoords = userCoords || KOLKATA_CENTER;

  const enrichedProperties = useMemo(() => {
    const nowMs = Date.now();
    const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;

    return allProperties.map((property) => {
      const coords = resolvePropertyCoordinates(property);
      const distanceKm = coords
        ? calculateDistanceKm(effectiveCoords.lat, effectiveCoords.lng, coords.lat, coords.lng)
        : null;
      const availability = getPropertyAvailability(property);
      const createdDate = parseSafeDate(property.createdAt);
      const isFromFirestore = firestorePropertyIds.has(property.id);
      const isNewListing =
        isFromFirestore &&
        (!createdDate || nowMs - createdDate.getTime() <= thirtyDaysMs);
      const isUserBooked = bookedPropertyIds.has(property.id);
      const isUserPreBooked = preBookedPropertyIds.has(property.id);

      return {
        property,
        distanceKm,
        availability,
        createdAtMs: createdDate ? createdDate.getTime() : isFromFirestore ? nowMs - 1000 : 0,
        isNewListing,
        isUserBooked,
        isUserPreBooked,
      };
    });
  }, [allProperties, effectiveCoords.lat, effectiveCoords.lng, firestorePropertyIds, bookedPropertyIds, preBookedPropertyIds]);

  const filteredProperties = useMemo(() => {
    let result = enrichedProperties;

    if (filters.location) {
      const q = filters.location.toLowerCase();
      result = result.filter(
        (item) =>
          (item.property.location || '').toLowerCase().includes(q) ||
          (item.property.title || '').toLowerCase().includes(q)
      );
    }

    const upperCeilingApplied = filters.priceRange[1] < maxPriceLimit;
    result = result.filter((item) => {
      const price = Number(item.property.price ?? 0);
      if (!Number.isFinite(price)) return true;
      if (price < filters.priceRange[0]) return false;
      if (upperCeilingApplied && price > filters.priceRange[1]) return false;
      return true;
    });

    if (filters.types.length > 0) {
      result = result.filter((item) => filters.types.includes(item.property.type));
    }

    if (filters.amenities.length > 0) {
      result = result.filter((item) => {
        const list = Array.isArray(item.property.amenities) ? item.property.amenities : [];
        return filters.amenities.every((a) => list.includes(a));
      });
    }

    if (filters.rating > 0) {
      result = result.filter((item) => Number(item.property.rating || 0) >= filters.rating);
    }

    if (filters.gender !== 'Couple') {
      result = result.filter((item) => {
        const g = item.property.gender;
        return g === filters.gender || g === 'Co-ed' || !g;
      });
    }

    if (filters.availability === 'available') {
      result = result.filter((item) => item.availability.isAvailable);
    } else if (filters.availability === 'booked') {
      result = result.filter(
        (item) =>
          item.availability.isBooked ||
          item.availability.isPreBooked ||
          item.availability.isUpcoming ||
          item.isUserBooked ||
          item.isUserPreBooked
      );
    }

    const sorted = [...result];
    sorted.sort((a, b) => {
      const distA = a.distanceKm ?? Number.POSITIVE_INFINITY;
      const distB = b.distanceKm ?? Number.POSITIVE_INFINITY;
      if (Math.abs(distA - distB) > 0.05) {
        return distA - distB;
      }
      return b.createdAtMs - a.createdAtMs;
    });

    return sorted;
  }, [enrichedProperties, filters, maxPriceLimit]);

  const handleToggleCompare = useCallback(
    (property: Property) => {
      setComparedIds((prev) => {
        if (prev.includes(property.id)) {
          return prev.filter((id) => id !== property.id);
        }
        if (prev.length >= 3) {
          toast({
            title: 'Comparison Limit Reached',
            description: 'You can compare up to 3 stays side-by-side at once.',
          });
          return prev;
        }
        return [...prev, property.id];
      });
    },
    [toast]
  );

  const comparedItems = useMemo(() => {
    const byId = new Map(enrichedProperties.map((e) => [e.property.id, e]));
    return comparedIds
      .map((id) => byId.get(id))
      .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))
      .map((entry) => ({ property: entry.property, distanceKm: entry.distanceKm }));
  }, [comparedIds, enrichedProperties]);

  return (
    <div className="relative isolate overflow-hidden">
      <div
        className="absolute inset-x-0 -top-40 -z-10 transform-gpu overflow-hidden blur-3xl sm:-top-80"
        aria-hidden="true"
      >
        <div
          className="relative left-[calc(50%-11rem)] aspect-[1155/678] w-[36.125rem] -translate-x-1/2 rotate-[30deg] bg-gradient-to-tr from-primary to-primary-gradient-end opacity-20 sm:left-[calc(50%-30rem)] sm:w-[72.1875rem]"
          style={{
            clipPath:
              'polygon(74.1% 44.1%, 100% 61.6%, 97.5% 26.9%, 85.5% 0.1%, 80.7% 2%, 72.5% 32.5%, 60.2% 62.4%, 52.4% 68.1%, 47.5% 58.3%, 45.2% 34.5%, 27.5% 76.7%, 0.1% 64.9%, 17.9% 100%, 27.6% 76.8%, 76.1% 97.7%, 74.1% 44.1%)',
          }}
        />
      </div>
      <div className="container mx-auto px-4 py-6 sm:py-8">
        <header className="mb-8 text-center animate-in fade-in-0 duration-500">
          <h1 className="font-headline text-3xl sm:text-4xl font-bold">Find Your Perfect Rental</h1>
          <p className="mt-2 text-base sm:text-lg text-muted-foreground max-w-2xl mx-auto">
            Browse through our curated listings sorted closest to your location, or use the filters to narrow down your ideal stay.
          </p>
        </header>

        <div className="flex flex-col md:flex-row gap-8">
          <aside className="hidden md:block w-full md:w-1/3 lg:w-1/4 flex-shrink-0 animate-in slide-in-from-left-8 duration-500">
            <SearchFilters
              onFilterChange={handleFilterChange}
              initialLocation={initialLocation}
              maxPriceLimit={maxPriceLimit}
            />
          </aside>
          <main className="w-full md:w-2/3 lg:w-3/4 flex-grow animate-in fade-in duration-500 delay-100">
            <div className="md:hidden mb-4">
              <Sheet>
                <SheetTrigger asChild>
                  <Button variant="outline" className="w-full">
                    <SlidersHorizontal className="mr-2 h-4 w-4" />
                    Filters
                  </Button>
                </SheetTrigger>
                <SheetContent side="left" className="p-0">
                  <SheetHeader>
                    <SheetTitle className="sr-only">Filters</SheetTitle>
                    <SheetDescription className="sr-only">
                      Filter properties by location, price, type, amenities, availability, and more.
                    </SheetDescription>
                  </SheetHeader>
                  <SearchFilters
                    onFilterChange={handleFilterChange}
                    initialLocation={initialLocation}
                    maxPriceLimit={maxPriceLimit}
                  />
                </SheetContent>
              </Sheet>
            </div>
            {isLoading ? (
              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-3">
                {[...Array(9)].map((_, i) => <PropertyCardSkeleton key={i} />)}
              </div>
            ) : filteredProperties.length > 0 ? (
              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-3">
                {filteredProperties.map(({ property, distanceKm, isUserBooked, isUserPreBooked, isNewListing }) => (
                  <PropertyCard
                    key={property.id}
                    property={property}
                    distanceKm={distanceKm}
                    isUserBooked={isUserBooked}
                    isUserPreBooked={isUserPreBooked}
                    isNewListing={isNewListing}
                    isCompared={comparedIds.includes(property.id)}
                    onToggleCompare={handleToggleCompare}
                  />
                ))}
              </div>
            ) : (
              <div className="flex min-h-[400px] flex-col items-center justify-center rounded-lg border-2 border-dashed bg-accent text-center p-6">
                <div className="mb-4 rounded-full bg-primary/10 p-4">
                  <SearchX className="h-12 w-12 text-primary" />
                </div>
                <h3 className="font-headline text-2xl font-semibold">No Properties Found</h3>
                <p className="mt-2 text-muted-foreground">
                  Try adjusting your search filters to find more stays.
                </p>
              </div>
            )}
          </main>
        </div>
      </div>

      <StayCompareDock
        items={comparedItems}
        onRemove={(id) => setComparedIds((prev) => prev.filter((item) => item !== id))}
        onClear={() => setComparedIds([])}
      />
    </div>
  );
}

function PropertyCardSkeleton() {
  return (
    <div className="flex flex-col space-y-3">
      <Skeleton className="h-[266px] w-full rounded-lg" />
      <div className="space-y-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-4/5" />
      </div>
    </div>
  );
}

function HomePageSkeleton() {
  return (
    <div className="container mx-auto px-4 py-8">
      <header className="mb-8 text-center animate-in fade-in-0 duration-500">
        <h1 className="font-headline text-4xl font-bold">Find Your Perfect Rental</h1>
        <p className="mt-2 text-lg text-muted-foreground max-w-2xl mx-auto">
          Browse through our curated listings or use the filters to narrow down your search for the ideal student accommodation.
        </p>
      </header>
      <div className="flex flex-col md:flex-row gap-8">
        <aside className="w-full md:w-1/3 lg:w-1/4 flex-shrink-0 animate-in slide-in-from-left-8 duration-500">
          <Skeleton className="h-96 w-full rounded-lg" />
        </aside>
        <main className="w-full md:w-2/3 lg:w-3/4 flex-grow animate-in fade-in duration-500 delay-100">
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-3">
            {[...Array(9)].map((_, i) => <PropertyCardSkeleton key={i} />)}
          </div>
        </main>
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<HomePageSkeleton />}>
      <Listings />
    </Suspense>
  );
}
