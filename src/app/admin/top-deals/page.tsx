
'use client';

import Link from 'next/link';
import { useUser } from '@/firebase/auth/use-user';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo } from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useFirestore, useCollection, useMemoFirebase } from '@/firebase';
import { collection, query } from 'firebase/firestore';
import type { Property } from '@/lib/types';
import { Star, SearchX } from 'lucide-react';
import { PropertyCard } from '@/components/property-card';
import { Button } from '@/components/ui/button';

function TopDealsSkeleton() {
    return (
        <div className="container mx-auto py-12 space-y-8">
            <div className="flex justify-between items-center">
                 <Skeleton className="h-10 w-64" />
            </div>
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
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

export default function TopDealsPage() {
    const { user, loading: userLoading } = useUser();
    const router = useRouter();
    const firestore = useFirestore();

    useEffect(() => {
        if (!userLoading && (!user || user.profile?.role !== 'developer')) {
            router.push('/login');
        }
    }, [user, userLoading, router]);

    const propertiesQuery = useMemoFirebase(() => {
        if (!firestore) return null;
        return query(collection(firestore, 'properties'));
    }, [firestore]);
    
    const { data: allProperties, loading: propertiesLoading } = useCollection<Property>(propertiesQuery);
    
    const topDeals = useMemo(() => {
        if (!allProperties) return [];
        return allProperties.filter(p => p.isSponsored || p.isAppChoice || (p.rating && p.rating >= 4));
    }, [allProperties]);

    const isLoading = userLoading || propertiesLoading;

    if (isLoading || !user || user.profile?.role !== 'developer') {
        return <TopDealsSkeleton />;
    }
    
    return (
        <div className="container mx-auto py-12 animate-in fade-in-0 duration-500 space-y-8">
             <div>
                <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                    <div className='space-y-1'>
                        <h1 className="font-headline text-4xl font-bold flex items-center gap-2"><Star className='h-8 w-8 text-primary'/> Top Deals</h1>
                        <p className="text-lg text-muted-foreground">A list of sponsored, app's choice, and highly-rated properties.</p>
                    </div>
                </div>
            </div>
            
            <Card>
                <CardHeader>
                    <CardTitle className="font-headline text-2xl flex items-center gap-2">
                        <Star className="h-6 w-6"/>
                        Top Deal Listings
                    </CardTitle>
                    <CardDescription>These are the best properties currently on the platform.</CardDescription>
                </CardHeader>
                <CardContent>
                    {topDeals && topDeals.length > 0 ? (
                         <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
                            {topDeals.map(property => (
                                <PropertyCard key={property.id} property={property} />
                            ))}
                        </div>
                    ) : (
                        <div className="text-center py-12">
                             <div className="flex min-h-[200px] flex-col items-center justify-center rounded-lg border-2 border-dashed bg-accent text-center">
                                <div className="mb-4 rounded-full bg-primary/10 p-4">
                                    <SearchX className="h-12 w-12 text-primary" />
                                </div>
                                <h3 className="font-headline text-2xl font-semibold">No Top Deals Found</h3>
                                <p className="mt-2 text-muted-foreground">Mark some properties as "Sponsored", "App's Choice" or give them a high rating to see them here.</p>
                            </div>
                        </div>
                    )}
                </CardContent>
            </Card>
        </div>
    )
}
