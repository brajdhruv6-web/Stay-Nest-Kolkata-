'use client';

import Link from 'next/link';
import { useUser } from '@/firebase/auth/use-user';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useFirestore, useCollection, useMemoFirebase } from '@/firebase';
import { collection, query, where } from 'firebase/firestore';
import type { Property } from '@/lib/types';
import { Award, SearchX } from 'lucide-react';
import { PropertyCard } from '@/components/property-card';
import { Button } from '@/components/ui/button';

function AppChoicePropertiesSkeleton() {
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

export default function AppChoicePropertiesPage() {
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
        return query(collection(firestore, 'properties'), where('isAppChoice', '==', true));
    }, [firestore]);
    
    const { data: properties, loading: propertiesLoading } = useCollection<Property>(propertiesQuery);
    
    const isLoading = userLoading || propertiesLoading;

    if (isLoading || !user || user.profile?.role !== 'developer') {
        return <AppChoicePropertiesSkeleton />;
    }
    
    return (
        <div className="container mx-auto py-12 animate-in fade-in-0 duration-500 space-y-8">
             <div>
                <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                    <div className='space-y-1'>
                        <h1 className="font-headline text-4xl font-bold flex items-center gap-2"><Award className='h-8 w-8 text-primary'/> App's Choice Properties</h1>
                        <p className="text-lg text-muted-foreground">A curated list of top-tier properties.</p>
                    </div>
                </div>
            </div>
            
            <Card>
                <CardHeader>
                    <CardTitle className="font-headline text-2xl flex items-center gap-2">
                        <Award className="h-6 w-6"/>
                        Featured Listings
                    </CardTitle>
                    <CardDescription>These properties are specially recommended by the Stay Nest team.</CardDescription>
                </CardHeader>
                <CardContent>
                    {properties && properties.length > 0 ? (
                         <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
                            {properties.map(property => (
                                <PropertyCard key={property.id} property={property} />
                            ))}
                        </div>
                    ) : (
                        <div className="text-center py-12">
                             <div className="flex min-h-[200px] flex-col items-center justify-center rounded-lg border-2 border-dashed bg-accent text-center">
                                <div className="mb-4 rounded-full bg-primary/10 p-4">
                                    <SearchX className="h-12 w-12 text-primary" />
                                </div>
                                <h3 className="font-headline text-2xl font-semibold">No App's Choice Properties</h3>
                                <p className="mt-2 text-muted-foreground">Mark some properties as "App's Choice" to see them here.</p>
                            </div>
                        </div>
                    )}
                </CardContent>
            </Card>
        </div>
    )
}
