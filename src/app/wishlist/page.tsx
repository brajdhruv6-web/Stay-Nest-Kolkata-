'use client';
import Link from 'next/link';
import { useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { Heart, SearchX } from 'lucide-react';
import { PropertyCard } from '@/components/property-card';
import { useUser, useFirestore, useCollection, useMemoFirebase } from '@/firebase';
import { collection, query, where, documentId } from 'firebase/firestore';
import type { Property } from '@/lib/types';
import { Skeleton } from '@/components/ui/skeleton';
import { mockProperties } from '@/lib/mock-data';

function WishlistPageContent() {
  const { user, loading: userLoading } = useUser();
  const firestore = useFirestore();

  const allWishlistedIds = user?.profile?.wishlist || [];

  const firestorePropertyIds = useMemo(() => allWishlistedIds.filter(id => !id.startsWith('mock-')), [allWishlistedIds]);
  const mockPropertyIds = useMemo(() => allWishlistedIds.filter(id => id.startsWith('mock-')), [allWishlistedIds]);

  const propertiesQuery = useMemoFirebase(() => {
    if (!firestore || !user || firestorePropertyIds.length === 0) {
      return null;
    }
    return query(collection(firestore, 'properties'), where(documentId(), 'in', firestorePropertyIds));
  }, [firestore, user, firestorePropertyIds]);

  const { data: firestoreProperties, loading: propertiesLoading } = useCollection<Property>(propertiesQuery);
  
  const mockWishlistedProperties = useMemo(() => {
    if (mockPropertyIds.length === 0) return [];
    return mockProperties.filter(p => mockPropertyIds.includes(p.id));
  }, [mockPropertyIds]);

  const wishlistedProperties = useMemo(() => {
    const properties = [...(firestoreProperties || [])];
    mockWishlistedProperties.forEach(mockProp => {
      if (!properties.some(p => p.id === mockProp.id)) {
        properties.push(mockProp);
      }
    });
    return properties;
  }, [firestoreProperties, mockWishlistedProperties]);
  
  const isLoading = userLoading || (firestorePropertyIds.length > 0 && propertiesLoading);

  if (isLoading) {
    return (
      <div className="container mx-auto min-h-[70vh] px-4 py-8">
        <header className="mb-8">
          <Skeleton className="h-10 w-64" />
          <Skeleton className="mt-2 h-6 w-96" />
        </header>
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="flex flex-col space-y-3">
              <Skeleton className="h-[266px] w-full rounded-lg" />
              <div className="space-y-2">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-4/5" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="container mx-auto flex min-h-[70vh] flex-col items-center justify-center text-center animate-in fade-in-0 duration-500">
        <Heart className="h-12 w-12 text-muted-foreground" />
        <h3 className="mt-4 font-headline text-2xl font-semibold">Please log in</h3>
        <p className="mt-2 text-muted-foreground">
          You need to be logged in to view your wishlist.
        </p>
        <Link href="/login" className="mt-6">
          <Button>Sign In</Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="container mx-auto min-h-[70vh] px-4 py-8 animate-in fade-in-0 duration-500">
      <header className="mb-8">
        <h1 className="font-headline text-4xl font-bold">Your Wishlist</h1>
        <p className="mt-2 text-lg text-muted-foreground">
          Your saved properties for future reference.
        </p>
      </header>

      {wishlistedProperties && wishlistedProperties.length > 0 ? (
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {wishlistedProperties.map(property => (
            <PropertyCard key={property.id} property={property} />
          ))}
        </div>
      ) : (
        <div className="flex h-64 flex-col items-center justify-center rounded-lg border-2 border-dashed bg-accent text-center">
          <SearchX className="h-12 w-12 text-muted-foreground" />
          <h3 className="mt-4 font-headline text-2xl font-semibold">Your Wishlist is Empty</h3>
          <p className="mt-2 text-muted-foreground">
            Click the heart icon on any listing to save it here.
          </p>
          <Link href="/" className="mt-6">
            <Button>Start Browsing</Button>
          </Link>
        </div>
      )}
    </div>
  );
}


export default function WishlistPage() {
  return <WishlistPageContent />;
}
