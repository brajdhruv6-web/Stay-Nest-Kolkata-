
'use client';

import Link from 'next/link';
import { useUser } from '@/firebase/auth/use-user';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useMemo } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useFirestore, useCollection, useMemoFirebase } from '@/firebase';
import { collection, query, where, doc, updateDoc } from 'firebase/firestore';
import type { Property, PropertyAvailabilityStatus, PropertyBooking } from '@/lib/types';
import {
  Home, UserCircle, Briefcase, Fingerprint, Award, Copy, Phone, Clock,
  CalendarCheck, Edit, ExternalLink, CheckCircle2, Mail, ShieldCheck
} from 'lucide-react';
import { PropertyCard } from '@/components/property-card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import SubscriptionCountdown from '@/components/subscription-countdown';
import { useToast } from '@/hooks/use-toast';
import { getPropertyAvailability } from '@/lib/geo';

function MyPropertiesSkeleton() {
  return (
    <div className="container mx-auto py-12 space-y-8 px-4">
      <div className="flex justify-between items-center">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-10 w-32" />
      </div>
      <Skeleton className="h-40 w-full" />
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        {[...Array(2)].map((_, i) => <Skeleton key={i} className="h-96 w-full" />)}
      </div>
    </div>
  );
}

export default function MyPropertiesPage() {
  const { user, loading: userLoading } = useUser();
  const router = useRouter();
  const firestore = useFirestore();
  const { toast } = useToast();
  const [isClient, setIsClient] = useState(false);
  const [updatingPropertyId, setUpdatingPropertyId] = useState<string | null>(null);
  const [updatingBookingId, setUpdatingBookingId] = useState<string | null>(null);

  useEffect(() => {
    setIsClient(true);
  }, []);

  const copyToClipboard = (text: string, label: string) => {
    if (text) {
      navigator.clipboard.writeText(text);
      toast({ title: `${label} copied to clipboard!` });
    }
  };

  useEffect(() => {
    if (!userLoading) {
      if (!user || user.profile?.role !== 'landlord') {
        router.push('/login');
      }
    }
  }, [user, userLoading, router]);

  const propertiesQuery = useMemoFirebase(() => {
    if (!firestore || !user?.uid) return null;
    return query(collection(firestore, 'properties'), where('landlordId', '==', user.uid));
  }, [firestore, user?.uid]);

  const { data: properties, isLoading: propertiesLoading } = useCollection<Property>(propertiesQuery);

  const landlordBookingsQuery = useMemoFirebase(() => {
    if (!firestore || !user?.uid) return null;
    return query(collection(firestore, 'bookings'), where('landlordId', '==', user.uid));
  }, [firestore, user?.uid]);

  const { data: landlordBookings } = useCollection<PropertyBooking>(landlordBookingsQuery);

  // Strict client-side ownership isolation: only group bookings belonging to properties this landlord owns
  const { bookingsByPropertyId, stats } = useMemo(() => {
    const ownedIds = new Set((properties || []).map((p) => p.id));
    const grouped = new Map<string, PropertyBooking[]>();
    let totalConfirmed = 0;
    let totalPreBooked = 0;

    (landlordBookings || []).forEach((booking) => {
      if (booking.landlordId !== user?.uid || !ownedIds.has(booking.propertyId)) return;
      const list = grouped.get(booking.propertyId) || [];
      list.push(booking);
      grouped.set(booking.propertyId, list);
      if (booking.status !== 'cancelled') {
        if (booking.bookingType === 'pre_book' || booking.status === 'pre_booked') {
          totalPreBooked += 1;
        } else {
          totalConfirmed += 1;
        }
      }
    });

    const availableCount = (properties || []).filter((p) => getPropertyAvailability(p).isAvailable).length;

    return {
      bookingsByPropertyId: grouped,
      stats: {
        totalProperties: properties?.length || 0,
        availableCount,
        totalConfirmed,
        totalPreBooked,
      },
    };
  }, [properties, landlordBookings, user?.uid]);

  const handleAvailabilityChange = async (propertyId: string, newStatus: PropertyAvailabilityStatus) => {
    if (!firestore || !user?.uid) return;
    setUpdatingPropertyId(propertyId);
    try {
      await updateDoc(doc(firestore, 'properties', propertyId), {
        availabilityStatus: newStatus,
      });
      toast({
        title: 'Availability updated',
        description: `Property status changed to ${newStatus}.`,
      });
    } catch (err: any) {
      console.error('Failed to update availability:', err);
      toast({
        variant: 'destructive',
        title: 'Update failed',
        description: err?.message || 'Could not update availability status.',
      });
    } finally {
      setUpdatingPropertyId(null);
    }
  };

  const handleBookingStatusChange = async (
    booking: PropertyBooking,
    newStatus: 'confirmed' | 'cancelled'
  ) => {
    if (!firestore || !user?.uid || booking.landlordId !== user.uid) return;
    setUpdatingBookingId(booking.id);
    try {
      await updateDoc(doc(firestore, 'bookings', booking.id), {
        status: newStatus,
      });

      // Recompute live counts for this owned property
      const siblings = (bookingsByPropertyId.get(booking.propertyId) || []).map((b) =>
        b.id === booking.id ? { ...b, status: newStatus } : b
      );
      const activeBookings = siblings.filter(
        (b) => b.status !== 'cancelled' && b.bookingType !== 'pre_book' && b.status !== 'pre_booked'
      ).length;
      const activePreBookings = siblings.filter(
        (b) => b.status !== 'cancelled' && (b.bookingType === 'pre_book' || b.status === 'pre_booked')
      ).length;

      await updateDoc(doc(firestore, 'properties', booking.propertyId), {
        bookedCount: activeBookings,
        preBookedCount: activePreBookings,
      }).catch(() => {});

      toast({
        title: newStatus === 'confirmed' ? 'Booking Confirmed' : 'Booking Cancelled',
        description: `Updated booking for ${booking.userName}.`,
      });
    } catch (err: any) {
      console.error('Failed to update booking:', err);
      toast({
        variant: 'destructive',
        title: 'Update failed',
        description: err?.message || 'Could not update booking status.',
      });
    } finally {
      setUpdatingBookingId(null);
    }
  };

  const isTrusted = user?.profile?.isTrusted && user.profile.trustedExpires && user.profile.trustedExpires.toDate() > new Date();
  const isLoading = userLoading || propertiesLoading;

  if (!isClient || isLoading || !user?.profile) {
    return <MyPropertiesSkeleton />;
  }

  return (
    <div className="container mx-auto py-8 sm:py-12 px-4 animate-in fade-in-0 duration-500 space-y-8">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="space-y-1">
          <h1 className="font-headline text-3xl sm:text-4xl font-bold flex items-center gap-2">
            <Briefcase className="h-7 w-7 sm:h-8 sm:w-8" /> Landlord Dashboard
          </h1>
          <p className="text-base text-muted-foreground">
            Only you can view bookings, manage availability, and edit details for the properties you added.
          </p>
        </div>
        <Button asChild>
          <Link href="/admin/properties/new">Add New Property</Link>
        </Button>
      </div>

      {/* KPI Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="pt-6">
            <p className="text-xs font-medium text-muted-foreground">My Properties</p>
            <p className="text-2xl font-bold mt-1">{stats.totalProperties}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <p className="text-xs font-medium text-muted-foreground">Available Now</p>
            <p className="text-2xl font-bold mt-1 text-emerald-600">{stats.availableCount}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <p className="text-xs font-medium text-muted-foreground">Active Bookings</p>
            <p className="text-2xl font-bold mt-1 text-primary">{stats.totalConfirmed}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <p className="text-xs font-medium text-muted-foreground">Pre-Bookings</p>
            <p className="text-2xl font-bold mt-1 text-violet-600">{stats.totalPreBooked}</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="font-headline text-2xl flex items-center gap-2">
            <UserCircle className="h-6 w-6" />
            Account Details
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="flex items-center justify-between rounded-md border p-3">
            <div className="flex items-center gap-3 truncate">
              <Briefcase className="h-5 w-5 text-muted-foreground flex-shrink-0" />
              <div className="truncate">
                <p className="text-sm text-muted-foreground">Name</p>
                <p className="text-sm font-mono truncate">{user.profile.name}</p>
              </div>
            </div>
            <Button variant="ghost" size="icon" onClick={() => copyToClipboard(user.profile?.name || '', 'Name')}>
              <Copy className="h-4 w-4" />
            </Button>
          </div>
          <div className="flex items-center justify-between rounded-md border p-3">
            <div className="flex items-center gap-3 truncate">
              <Fingerprint className="h-5 w-5 text-muted-foreground flex-shrink-0" />
              <div className="truncate">
                <p className="text-sm text-muted-foreground">Account ID</p>
                <p className="text-sm font-mono truncate">{user.uid}</p>
              </div>
            </div>
            <Button variant="ghost" size="icon" onClick={() => copyToClipboard(user.uid, 'Account ID')}>
              <Copy className="h-4 w-4" />
            </Button>
          </div>
          {user.profile.phoneNumber && (
            <div className="flex items-center justify-between rounded-md border p-3">
              <div className="flex items-center gap-3 truncate">
                <Phone className="h-5 w-5 text-muted-foreground flex-shrink-0" />
                <div className="truncate">
                  <p className="text-sm text-muted-foreground">Phone Number</p>
                  <p className="text-sm font-mono truncate">{user.profile.phoneNumber}</p>
                </div>
              </div>
              <Button variant="ghost" size="icon" onClick={() => copyToClipboard(user.profile?.phoneNumber || '', 'Phone Number')}>
                <Copy className="h-4 w-4" />
              </Button>
            </div>
          )}
          <div className="flex items-center gap-3 rounded-md border p-3 sm:col-span-2">
            <Award className="h-5 w-5 text-muted-foreground" />
            <span className="text-sm font-medium">Status:</span>
            {isTrusted ? (
              <div className="flex items-center gap-2">
                <Badge variant="secondary" className="border-yellow-400 text-yellow-500">Trusted Landlord</Badge>
                <span className="text-xs text-muted-foreground">
                  (Expires in: <SubscriptionCountdown expiryTimestamp={user.profile!.trustedExpires!} />)
                </span>
              </div>
            ) : (
              <Badge variant="outline">Standard</Badge>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="font-headline text-2xl flex items-center gap-2">
                <Home className="h-6 w-6" />
                My Properties &amp; Per-Property Bookings
              </CardTitle>
              <CardDescription className="flex items-center gap-1.5 mt-1">
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                Private to your landlord account — other landlords cannot view your bookings or edit your listings.
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {properties && properties.length > 0 ? (
            <div className="space-y-8">
              {properties.map((property) => {
                const propBookings = bookingsByPropertyId.get(property.id) || [];
                const currentStatus = property.availabilityStatus || 'available';

                return (
                  <div key={property.id} className="grid grid-cols-1 lg:grid-cols-12 gap-5 rounded-xl border p-4 bg-muted/20">
                    <div className="lg:col-span-5">
                      <PropertyCard property={property} />
                    </div>

                    <div className="lg:col-span-7 flex flex-col justify-between gap-4">
                      <div className="space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Availability:</span>
                            <Select
                              value={currentStatus}
                              disabled={updatingPropertyId === property.id}
                              onValueChange={(val) => handleAvailabilityChange(property.id, val as PropertyAvailabilityStatus)}
                            >
                              <SelectTrigger className="h-8 w-[160px] text-xs">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="available">Available Now</SelectItem>
                                <SelectItem value="limited">Limited Rooms Left</SelectItem>
                                <SelectItem value="booked">Currently Booked</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>

                          <div className="flex items-center gap-2">
                            <Button asChild size="sm" variant="default">
                              <Link href={`/admin/properties/${property.id}/edit`}>
                                <Edit className="mr-1.5 h-3.5 w-3.5" />
                                Edit Details
                              </Link>
                            </Button>
                            <Button asChild size="sm" variant="outline">
                              <Link href={`/listings/${property.id}`}>
                                <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                                View
                              </Link>
                            </Button>
                          </div>
                        </div>

                        <div>
                          <div className="flex items-center justify-between mb-2.5">
                            <h3 className="font-semibold text-sm flex items-center gap-1.5">
                              <CalendarCheck className="h-4 w-4 text-emerald-600" />
                              Bookings &amp; Pre-Bookings ({propBookings.length})
                            </h3>
                          </div>

                          {propBookings.length > 0 ? (
                            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                              {propBookings.map((booking) => {
                                const isPreBook = booking.bookingType === 'pre_book' || booking.status === 'pre_booked';
                                return (
                                  <div key={booking.id} className="rounded-lg border bg-background p-3 space-y-2">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="font-semibold text-sm">{booking.userName}</span>
                                        <Badge variant={isPreBook ? 'secondary' : 'booknow'} className="text-[10px]">
                                          {isPreBook ? <><Clock className="mr-1 h-3 w-3" />Pre-Book</> : <><CheckCircle2 className="mr-1 h-3 w-3" />Book Now</>}
                                        </Badge>
                                        <Badge variant="outline" className="text-[10px] capitalize">{booking.status}</Badge>
                                      </div>
                                      <span className="text-xs font-semibold tabular-nums">
                                        ₹{Number(booking.propertyPrice || 0).toLocaleString('en-IN')}/mo
                                      </span>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                                      <span className="inline-flex items-center gap-1">
                                        <Mail className="h-3 w-3" /> {booking.userEmail || 'N/A'}
                                      </span>
                                      {booking.userPhoneNumber && (
                                        <span className="inline-flex items-center gap-1">
                                          <Phone className="h-3 w-3" /> {booking.userPhoneNumber}
                                        </span>
                                      )}
                                      <span>Check-in: <strong className="text-foreground">{booking.checkInDate}</strong></span>
                                      {booking.selectedRoom && (
                                        <span>Room {booking.selectedRoom.id} ({booking.selectedRoom.type})</span>
                                      )}
                                    </div>
                                    {booking.notes && (
                                      <p className="text-xs text-muted-foreground italic">&ldquo;{booking.notes}&rdquo;</p>
                                    )}
                                    {booking.status !== 'cancelled' && (
                                      <div className="flex items-center gap-2 pt-1">
                                        {booking.status !== 'confirmed' && (
                                          <Button
                                            size="sm"
                                            variant="bookNow"
                                            className="h-7 text-xs"
                                            disabled={updatingBookingId === booking.id}
                                            onClick={() => handleBookingStatusChange(booking, 'confirmed')}
                                          >
                                            Confirm Booking
                                          </Button>
                                        )}
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          className="h-7 text-xs"
                                          disabled={updatingBookingId === booking.id}
                                          onClick={() => handleBookingStatusChange(booking, 'cancelled')}
                                        >
                                          Cancel
                                        </Button>
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <div className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
                              No bookings or pre-bookings yet for this property.
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="text-center py-12">
              <p className="text-muted-foreground">You haven&apos;t added any properties yet.</p>
              <Button asChild className="mt-4">
                <Link href="/admin/properties/new">Add Your First Property</Link>
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

