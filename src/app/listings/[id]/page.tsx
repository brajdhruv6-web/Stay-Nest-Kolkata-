
'use client';

import { notFound, useRouter, useParams } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import { useState, useEffect, useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardFooter, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious } from '@/components/ui/carousel';
import { Separator } from '@/components/ui/separator';
import {
  Calendar as CalendarIcon, CheckCircle, Mail, MapPin, Phone, User, Home, Hotel, Bed, ShieldCheck, Trash2, Edit, Loader2,
  Wifi, Tv, Wind, UtensilsCrossed, Shield, Bath, Dumbbell, Car, ParkingCircle, Sun, Coffee, Video, WashingMachine, Bookmark, Award,
  Crown, Users, Lock, Copy, Star, Clock, Zap, CalendarCheck, Navigation
} from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter
} from "@/components/ui/dialog";
import type { Property, AgentVisitRequest, Room, PropertyBooking } from '@/lib/types';
import { Skeleton } from '@/components/ui/skeleton';
import { useUser, UserProfile } from '@/firebase/auth/use-user';
import { useFirestore, useDoc, useCollection, useMemoFirebase } from '@/firebase';
import { doc, getDoc, deleteDoc, type Timestamp, addDoc, collection, serverTimestamp, updateDoc, increment, arrayUnion, query, where } from 'firebase/firestore';
import { useToast } from '@/hooks/use-toast';
import { mockProperties, mockLandlords } from '@/lib/mock-data';
import { getImageUrl, cn } from '@/lib/utils';
import { errorEmitter } from '@/firebase/error-emitter';
import { FirestorePermissionError } from '@/firebase/errors';
import { useUserLocation } from '@/components/user-location-provider';
import { calculateDistanceKm, formatDistanceLabel, getPropertyAvailability, KOLKATA_CENTER, parseSafeDate, resolvePropertyCoordinates } from '@/lib/geo';
import { format } from 'date-fns';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';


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


export default function PropertyDetailPage() {
  const firestore = useFirestore();
  const router = useRouter();
  const params = useParams();
  const { toast } = useToast();
  const { user, loading: userLoading } = useUser();
  const { coords: userCoords } = useUserLocation();
  const [isDeleting, setIsDeleting] = useState(false);
  const [isClient, setIsClient] = useState(false);
  const [show404, setShow404] = useState(false);
  const [isSubmittingRequest, setIsSubmittingRequest] = useState(false);
  const [isAgentDialogOpen, setIsAgentDialogOpen] = useState(false);
  const [isLandlordDialogOpen, setIsLandlordDialogOpen] = useState(false);
  const [requestStatusId, setRequestStatusId] = useState<string | null>(null);
  const [mapLoaded, setMapLoaded] = useState(false);
  const [selectedRoom, setSelectedRoom] = useState<Room | null>(null);

  const [isPreBooking, setIsPreBooking] = useState(false);
  const [isPreBookDialogOpen, setIsPreBookDialogOpen] = useState(false);
  const [selectedPreBookRoom, setSelectedPreBookRoom] = useState<Room | null>(null);
  const [isAlreadyPreBooked, setIsAlreadyPreBooked] = useState(false);

  const [isBookNowDialogOpen, setIsBookNowDialogOpen] = useState(false);
  const [selectedBookNowRoom, setSelectedBookNowRoom] = useState<Room | null>(null);
  const [bookNowCheckIn, setBookNowCheckIn] = useState(() => format(new Date(), 'yyyy-MM-dd'));
  const [bookNowNotes, setBookNowNotes] = useState('');
  const [isSubmittingBooking, setIsSubmittingBooking] = useState(false);
  const [confirmedBookingId, setConfirmedBookingId] = useState<string | null>(null);
  const [updatingBookingId, setUpdatingBookingId] = useState<string | null>(null);

  const propertyId = params.id as string;

  useEffect(() => {
    setIsClient(true);
    try {
      const preBooked = sessionStorage.getItem('preBookedProperties');
      const preBookedIds = preBooked ? JSON.parse(preBooked) : [];
      if (preBookedIds.includes(propertyId)) {
        setIsAlreadyPreBooked(true);
      }
    } catch {
      // ignore storage errors
    }
  }, [propertyId]);

  const propertyRef = useMemoFirebase(() => {
    if (!firestore || !propertyId) return null;
    return doc(firestore, 'properties', propertyId);
  }, [firestore, propertyId]);
  const { data: propertyFromFirestore, isLoading: propertyLoading } = useDoc<Property>(propertyRef);

  // Combine Firestore data with mock data as a fallback
  const property = propertyFromFirestore || mockProperties.find(p => p.id === propertyId);

  const [landlordContact, setLandlordContact] = useState<{ email?: string; phoneNumber?: string } | null>(null);
  const [landlordContactLoading, setLandlordContactLoading] = useState(false);

  // Lazily fetch landlord contact details only when the Contact Landlord dialog is opened,
  // avoiding permission-denied crashes when a listing is owned by a developer or deleted account.
  useEffect(() => {
    if (!isLandlordDialogOpen || !property) return;

    // 1. Prefer public contact fields already stored on the property document
    if (property.landlordEmail || property.landlordPhone) {
      setLandlordContact({
        email: property.landlordEmail,
        phoneNumber: property.landlordPhone,
      });
      return;
    }

    // 2. Use signed-in user's own profile if they own this listing
    if (user?.uid && property.landlordId === user.uid) {
      setLandlordContact({
        email: user.profile?.email || user.email || undefined,
        phoneNumber: user.profile?.phoneNumber || undefined,
      });
      return;
    }

    // 3. Use bundled demo landlord contact for mock properties
    if (property.landlordId && mockLandlords[property.landlordId]) {
      setLandlordContact({
        email: mockLandlords[property.landlordId].email,
        phoneNumber: mockLandlords[property.landlordId].phoneNumber,
      });
      return;
    }

    if (!firestore || !propertyFromFirestore?.landlordId) return;

    let cancelled = false;
    setLandlordContactLoading(true);
    getDoc(doc(firestore, 'users', propertyFromFirestore.landlordId))
      .then((snap) => {
        if (cancelled) return;
        if (snap.exists()) {
          const data = snap.data() as UserProfile;
          setLandlordContact({
            email: data.email,
            phoneNumber: data.phoneNumber,
          });
        } else {
          setLandlordContact(null);
        }
      })
      .catch(() => {
        // Non-landlord (e.g. developer-managed) user profiles are intentionally private;
        // fall back cleanly to Stay Nest support contact without raising a global error.
        if (!cancelled) {
          setLandlordContact(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLandlordContactLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isLandlordDialogOpen, property, propertyFromFirestore?.landlordId, firestore, user?.uid, user?.email, user?.profile?.email, user?.profile?.phoneNumber]);

  const landlord = landlordContact || (property?.landlordId ? mockLandlords[property.landlordId] : undefined);

  const isDeveloper = user?.profile?.role === 'developer';
  const isOwnerLandlord = Boolean(
    user?.profile?.role === 'landlord' &&
    propertyFromFirestore &&
    propertyFromFirestore.landlordId === user.uid
  );
  const isOwnerOrAdmin = Boolean(isDeveloper || isOwnerLandlord);

  // Check if current user already pre-booked this property in Firestore
  const myPropertyBookingsQuery = useMemoFirebase(() => {
    if (!firestore || !user?.uid || !propertyId) return null;
    return query(
      collection(firestore, 'bookings'),
      where('userId', '==', user.uid),
      where('propertyId', '==', propertyId)
    );
  }, [firestore, user?.uid, propertyId]);
  const { data: myPropertyBookings } = useCollection<PropertyBooking>(myPropertyBookingsQuery);

  useEffect(() => {
    if (myPropertyBookings?.some((b) => b.status !== 'cancelled' && (b.bookingType === 'pre_book' || b.status === 'pre_booked'))) {
      setIsAlreadyPreBooked(true);
    }
  }, [myPropertyBookings]);

  // Strict landlord-only per-property bookings query (only runs for owning landlord or developer)
  const ownerPropertyBookingsQuery = useMemoFirebase(() => {
    if (!firestore || !propertyId || !user?.uid || !isOwnerOrAdmin) return null;
    if (isDeveloper) {
      return query(collection(firestore, 'bookings'), where('propertyId', '==', propertyId));
    }
    return query(
      collection(firestore, 'bookings'),
      where('propertyId', '==', propertyId),
      where('landlordId', '==', user.uid)
    );
  }, [firestore, propertyId, user?.uid, isOwnerOrAdmin, isDeveloper]);
  const { data: ownerPropertyBookings } = useCollection<PropertyBooking>(ownerPropertyBookingsQuery);

  const distanceLabel = useMemo(() => {
    if (!property) return null;
    const coords = resolvePropertyCoordinates(property);
    if (!coords) return null;
    const origin = userCoords || KOLKATA_CENTER;
    const km = calculateDistanceKm(origin.lat, origin.lng, coords.lat, coords.lng);
    return formatDistanceLabel(km);
  }, [property, userCoords]);

  const mapUrl = useMemo(() => {
    if (!property?.location) return '';
    return `https://maps.google.com/maps?q=${encodeURIComponent(property.location)}&t=k&z=13&ie=UTF8&iwloc=&output=embed`;
  }, [property?.location]);
  
  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (!propertyLoading && !property) {
      timer = setTimeout(() => {
        if (!propertyFromFirestore && !mockProperties.find(p => p.id === propertyId)) {
             setShow404(true);
        }
      }, 2500); 
    }
    return () => clearTimeout(timer);
  }, [propertyLoading, property, propertyFromFirestore, propertyId]);


  const handleDelete = async () => {
    if (!propertyRef || !propertyFromFirestore) return;
    setIsDeleting(true);
    try {
      await deleteDoc(propertyRef);
      toast({ title: 'Success', description: 'Property deleted successfully.' });
      router.push('/');
    } catch (error) {
      console.error("Failed to delete property:", error);
      toast({ variant: 'destructive', title: 'Error', description: 'Failed to delete property.' });
      setIsDeleting(false);
    }
  };

  const handleAgentRequestClick = (room: Room | null) => {
    if (!user) {
        toast({ variant: 'destructive', title: 'Please sign in', description: 'You must be signed in to request an agent visit.' });
        router.push(`/login?redirect=/listings/${property?.id}`);
        return;
    }
    setSelectedRoom(room);
    setIsAgentDialogOpen(true);
  };

  const now = new Date();
  const isNotFrozen = user?.profile?.status !== 'frozen';
  const hasFullSubscription = Boolean(
    user?.profile?.subscriptionPlan &&
    ['Daily Pass', '3 Days', '1 Week Plan'].includes(user.profile.subscriptionPlan) &&
    user?.profile?.subscriptionExpires &&
    user.profile.subscriptionExpires.toDate() > now
  );
  const hasBookNowPass = Boolean(
    (user?.profile?.bookNowExpires && user.profile.bookNowExpires.toDate() > now) ||
    (user?.profile?.subscriptionPlan === 'Book Now Pass' &&
      user?.profile?.subscriptionExpires &&
      user.profile.subscriptionExpires.toDate() > now)
  );
  const isTester = Boolean(
    user?.profile?.isTester &&
    user.profile.testerAccessExpires &&
    user.profile.testerAccessExpires.toDate() > now
  );
  const hasPremiumAccess = (hasFullSubscription || isTester) && isNotFrozen;
  const hasBookNowAccess = (hasFullSubscription || hasBookNowPass || isTester) && isNotFrozen;

  const isLandlord = user?.profile?.role === 'landlord';

  const handleBookNowClick = (room: Room | null) => {
    if (!user) {
      toast({
        variant: 'destructive',
        title: 'Please sign in',
        description: 'Sign in with a Premium plan or ₹19 Book Now Pass to book this property.',
      });
      router.push(`/login?redirect=/listings/${property?.id}`);
      return;
    }
    setSelectedBookNowRoom(room);
    setBookNowNotes('');
    setIsBookNowDialogOpen(true);
  };

  const handleConfirmBookNow = async () => {
    if (!user?.profile || !property || !firestore) {
      toast({ variant: 'destructive', title: 'Error', description: 'You must be signed in to book.' });
      return;
    }
    if (!bookNowCheckIn) {
      toast({ variant: 'destructive', title: 'Select Check-in Date', description: 'Please choose your move-in date.' });
      return;
    }

    setIsSubmittingBooking(true);
    try {
      const bookingsCollection = collection(firestore, 'bookings');
      const newBookingData = {
        userId: user.uid,
        userName: user.profile.name || user.email || 'Student',
        userEmail: user.profile.email || user.email || '',
        userPhoneNumber: user.profile.phoneNumber || '',
        propertyId: property.id,
        propertyTitle: property.title,
        propertyLocation: property.location,
        propertyPrice: selectedBookNowRoom ? selectedBookNowRoom.price : property.price,
        landlordId: property.landlordId,
        checkInDate: bookNowCheckIn,
        notes: bookNowNotes.trim(),
        ...(selectedBookNowRoom && {
          selectedRoom: {
            id: selectedBookNowRoom.id,
            type: selectedBookNowRoom.type,
            price: selectedBookNowRoom.price,
          },
        }),
        bookingType: 'book_now' as const,
        status: 'confirmed' as const,
        createdAt: serverTimestamp(),
      };

      const docRef = await addDoc(bookingsCollection, newBookingData);

      // Update live booking counter on real Firestore property docs so all users see live availability
      if (propertyFromFirestore && propertyRef) {
        const counterUpdate: Record<string, any> = {
          bookedCount: increment(1),
        };
        if (selectedBookNowRoom?.id) {
          counterUpdate.bookedRoomIds = arrayUnion(selectedBookNowRoom.id);
        }
        await updateDoc(propertyRef, counterUpdate).catch(() => {
          // Non-fatal if counter update is blocked
        });
      }

      await addDoc(collection(firestore, 'users', user.uid, 'notifications'), {
        userId: user.uid,
        title: `Booking Confirmed: ${property.title}`,
        message: `Your stay at ${property.title} (${property.location}) for check-in on ${bookNowCheckIn} is confirmed.`,
        type: 'booking_confirmed',
        actionUrl: '/my-account',
        read: false,
        createdAt: serverTimestamp(),
      }).catch(() => {
        // Non-fatal
      });

      setConfirmedBookingId(docRef.id);
      setIsBookNowDialogOpen(false);
      toast({
        title: 'Booking Confirmed!',
        description: `Your reservation for ${property.title} has been submitted.`,
      });
    } catch (error: any) {
      console.error('Failed to submit booking:', error);
      toast({
        variant: 'destructive',
        title: 'Booking Failed',
        description: error?.message || 'Could not complete your booking. Please try again.',
      });
      if (error?.code && String(error.code).includes('permission-denied')) {
        errorEmitter.emit(
          'permission-error',
          new FirestorePermissionError({
            path: 'bookings',
            operation: 'create',
            requestResourceData: { userId: user.uid, propertyId: property.id },
          })
        );
      }
    } finally {
      setIsSubmittingBooking(false);
    }
  };

  const handleAgentVisitRequest = async () => {
    if (!user?.profile || !property || !firestore) {
        toast({ variant: 'destructive', title: 'Error', description: 'You must be logged in to make a request.' });
        return;
    }
    setIsSubmittingRequest(true);

    try {
        const requestsCollection = collection(firestore, 'agent_visit_requests');
        const newRequestData: Omit<AgentVisitRequest, 'id' | 'requestTimestamp'> & { requestTimestamp: any } = {
            userId: user.uid,
            userName: user.profile.name,
            userEmail: user.profile.email,
            userPhoneNumber: user.profile.phoneNumber || '',
            propertyId: property.id,
            propertyTitle: property.title,
            propertyLocation: property.location,
            landlordId: property.landlordId,
            requestTimestamp: serverTimestamp(),
            status: 'pending',
            ...(selectedRoom && { selectedRoom: { id: selectedRoom.id, type: selectedRoom.type }})
        };
        const docRef = await addDoc(requestsCollection, newRequestData);
        setRequestStatusId(docRef.id);
        setIsAgentDialogOpen(false);
        
        toast({
            title: "Request Submitted!",
            description: "Your request has been sent. Our agent will contact you shortly."
        });

    } catch (error: any) {
        console.error("Failed to send agent visit request:", error);
        toast({ variant: 'destructive', title: 'Error', description: 'Failed to send your request. Please try again.' });
        
        if (error.code && error.code.includes('permission-denied')) {
            const requestsCollection = collection(firestore, 'agent_visit_requests');
            const permissionError = new FirestorePermissionError({
                path: requestsCollection.path,
                operation: 'create',
                requestResourceData: { userId: user.uid, propertyId: property.id },
            });
            errorEmitter.emit('permission-error', permissionError);
        }
    } finally {
        setIsSubmittingRequest(false);
        setSelectedRoom(null);
    }
  };

  const handlePreBookClick = (room: Room | null) => {
    if (!user) {
        toast({ variant: 'destructive', title: 'Please sign in', description: 'You must be signed in to pre-book.' });
        router.push(`/login?redirect=/listings/${property?.id}`);
        return;
    }
    setSelectedPreBookRoom(room);
    setIsPreBookDialogOpen(true);
  };

  const handlePreBookRequest = async () => {
    if (!user?.profile || !property || !firestore) {
      toast({ variant: 'destructive', title: 'Error', description: 'You must be logged in to pre-book.' });
      return;
    }
    setIsPreBooking(true);

    try {
      const parsedAvail = parseSafeDate(property.availableFrom);
      const checkInStr = parsedAvail ? format(parsedAvail, 'yyyy-MM-dd') : format(new Date(), 'yyyy-MM-dd');

      const bookingsCollection = collection(firestore, 'bookings');
      const preBookingPayload = {
        userId: user.uid,
        userName: user.profile.name || user.email || 'Student',
        userEmail: user.profile.email || user.email || '',
        userPhoneNumber: user.profile.phoneNumber || '',
        propertyId: property.id,
        propertyTitle: property.title,
        propertyLocation: property.location,
        propertyPrice: selectedPreBookRoom ? selectedPreBookRoom.price : property.price,
        landlordId: property.landlordId,
        checkInDate: checkInStr,
        notes: 'Pre-booking waitlist request',
        ...(selectedPreBookRoom && {
          selectedRoom: {
            id: selectedPreBookRoom.id,
            type: selectedPreBookRoom.type,
            price: selectedPreBookRoom.price,
          },
        }),
        bookingType: 'pre_book' as const,
        status: 'pre_booked' as const,
        createdAt: serverTimestamp(),
      };

      await addDoc(bookingsCollection, preBookingPayload);

      if (propertyFromFirestore && propertyRef) {
        await updateDoc(propertyRef, {
          preBookedCount: increment(1),
        }).catch(() => {
          // Non-fatal
        });
      }

      try {
        const preBooked = sessionStorage.getItem('preBookedProperties');
        const preBookedIds = preBooked ? JSON.parse(preBooked) : [];
        if (!preBookedIds.includes(propertyId)) {
          sessionStorage.setItem('preBookedProperties', JSON.stringify([...preBookedIds, propertyId]));
        }
      } catch {
        // ignore storage errors
      }

      await addDoc(collection(firestore, 'users', user.uid, 'notifications'), {
        userId: user.uid,
        title: `Pre-Booking Requested: ${property.title}`,
        message: `Your pre-booking request for ${property.title} (${property.location}) on ${checkInStr} has been saved.`,
        type: 'booking_confirmed',
        actionUrl: '/my-account',
        read: false,
        createdAt: serverTimestamp(),
      }).catch(() => {
        // Non-fatal
      });

      setIsAlreadyPreBooked(true);
      setIsPreBookDialogOpen(false);
      toast({
        title: "Pre-booking confirmed!",
        description: "Your pre-booking is saved to your account and sent to the property landlord.",
      });
    } catch (error: any) {
      console.error("Failed to save pre-booking:", error);
      toast({
        variant: 'destructive',
        title: 'Pre-booking failed',
        description: error?.message || 'Could not save your pre-booking. Please try again.',
      });
    } finally {
      setIsPreBooking(false);
      setSelectedPreBookRoom(null);
    }
  };

  const handleOwnerBookingStatusUpdate = async (
    bookingId: string,
    newStatus: 'confirmed' | 'cancelled'
  ) => {
    if (!firestore || !isOwnerOrAdmin) return;
    setUpdatingBookingId(bookingId);
    try {
      await updateDoc(doc(firestore, 'bookings', bookingId), { status: newStatus });
      toast({
        title: newStatus === 'confirmed' ? 'Booking Confirmed' : 'Booking Cancelled',
        description: `Booking ${bookingId.slice(0, 8)} marked as ${newStatus}.`,
      });
    } catch (err: any) {
      console.error('Failed to update booking status:', err);
      toast({
        variant: 'destructive',
        title: 'Update failed',
        description: err?.message || 'Could not update booking status.',
      });
    } finally {
      setUpdatingBookingId(null);
    }
  };


  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    toast({ title: 'Copied to clipboard!' });
  };
  
  if (show404) {
    notFound();
  }

  if (userLoading || propertyLoading || (!property && !show404)) {
    return <PropertyDetailSkeleton />;
  }
  
  if (!property) {
    notFound();
  }
  
  const propertyImages = property.images.map(idOrUrl => getImageUrl(idOrUrl)).filter((item): item is NonNullable<typeof item> => !!item);
  
  const typeIcon =
    property.type === 'Room' ? (
      <Bed className="mr-2 h-5 w-5" />
    ) : property.type === 'Hotel' ? (
      <Hotel className="mr-2 h-5 w-5" />
    ) : (
      <Home className="mr-2 h-5 w-5" />
    );

  const availableDate = parseSafeDate(property.availableFrom) || new Date();
  const availability = getPropertyAvailability(property);
  const isUpcoming = availability.isUpcoming;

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
      <div className="container mx-auto px-4 py-8 animate-in fade-in-0 duration-500">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <Carousel className="w-full">
              <CarouselContent>
                {propertyImages.length > 0 ? propertyImages.map((imgInfo, index) => (
                  <CarouselItem key={index}>
                    {imgInfo && (
                      <Image
                        src={imgInfo.url}
                        alt={`${property.title} - Image ${index + 1}`}
                        data-ai-hint={imgInfo.hint}
                        width={1200}
                        height={800}
                        unoptimized={imgInfo.url.startsWith('data:')}
                        className="aspect-[16/9] w-full rounded-lg object-cover"
                        priority={index === 0}
                      />
                    )}
                  </CarouselItem>
                )) : (
                  <CarouselItem>
                    <Image
                        src="https://picsum.photos/seed/placeholder/1200/800"
                        alt="Placeholder image"
                        data-ai-hint="placeholder image"
                        width={1200}
                        height={800}
                        className="aspect-[16/9] w-full rounded-lg object-cover"
                      />
                  </CarouselItem>
                )}
              </CarouselContent>
              <CarouselPrevious className="left-4" />
              <CarouselNext className="right-4" />
            </Carousel>

            <Card className="mt-8">
              <CardHeader>
                <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                        <Badge>{property.type}</Badge>
                        <Badge
                          className={cn(
                            'border text-white',
                            availability.status === 'available' && 'bg-emerald-600 border-emerald-500',
                            availability.status === 'limited' && 'bg-amber-500 border-amber-400',
                            availability.status === 'booked' && 'bg-rose-600 border-rose-500',
                            availability.status === 'upcoming' && 'bg-cyan-600 border-cyan-500'
                          )}
                        >
                          {availability.label}
                        </Badge>
                        {distanceLabel && (
                          <Badge variant="outline" className="border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                            <Navigation className="mr-1 h-3 w-3" />
                            {distanceLabel}
                          </Badge>
                        )}
                        {property.isSponsored && (
                            <Badge variant="sponsored"><Crown className="mr-1 h-3 w-3" />Sponsored</Badge>
                        )}
                        {property.isAppChoice && (
                            <Badge variant="vip">
                                <Award className="mr-1 h-3 w-3" />
                                App&apos;s Choice
                            </Badge>
                        )}
                    </div>
                    <CardTitle className="mt-2 font-logo text-3xl animate-text-shimmer bg-gradient-to-r from-property-title-start to-property-title-end bg-[length:200%_auto] text-transparent bg-clip-text">{property.title}</CardTitle>
                    <div className="flex items-center gap-4 mt-2">
                        {property.rating && property.rating > 0 && (
                        <div className="flex items-center gap-1">
                            {[...Array(5)].map((_, i) => (
                            <Star
                                key={i}
                                className={cn(
                                "h-5 w-5",
                                i < property.rating!
                                    ? "fill-yellow-400 text-yellow-400 animate-spin-slow"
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
                    <div className="mt-2 flex items-center text-muted-foreground">
                      <MapPin className="mr-2 h-5 w-5 shrink-0" />
                      <span>{property.location}</span>
                    </div>
                  </div>
                  <div className="text-left sm:text-right">
                    <div className="font-headline text-3xl font-bold">
                      {isClient ? `₹${property.price.toLocaleString()}` : <Skeleton className="h-9 w-24" />}
                    </div>
                    <p className="text-sm text-muted-foreground">/month</p>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                {isOwnerOrAdmin && (
                  <div className="mb-6 space-y-4 border-b pb-6">
                    <div className="flex flex-wrap gap-2">
                        <Button asChild>
                            <Link href={`/admin/properties/${propertyId}/edit`}>
                                <Edit className="mr-2 h-4 w-4" />
                                Edit Property
                            </Link>
                        </Button>
                        <AlertDialog>
                            <AlertDialogTrigger asChild>
                                <Button variant="destructive" disabled={isDeleting}>
                                    {isDeleting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />}
                                    Delete Property
                                </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                                <AlertDialogHeader>
                                    <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
                                    <AlertDialogDescription>
                                        This action cannot be undone. This will permanently delete this property.
                                    </AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                                    <AlertDialogAction onClick={handleDelete} disabled={isDeleting}>
                                        {isDeleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                        Delete
                                    </AlertDialogAction>
                                </AlertDialogFooter>
                            </AlertDialogContent>
                        </AlertDialog>
                    </div>

                    <div className="rounded-xl border bg-muted/35 p-4">
                      <div className="flex items-center justify-between gap-2 mb-3">
                        <h3 className="font-headline text-base font-semibold flex items-center gap-2">
                          <CalendarCheck className="h-4 w-4 text-emerald-600" />
                          Property Bookings &amp; Pre-Bookings ({ownerPropertyBookings?.length || 0})
                        </h3>
                        <Badge variant="outline" className="text-[11px]">Owner Only</Badge>
                      </div>
                      {ownerPropertyBookings && ownerPropertyBookings.length > 0 ? (
                        <div className="space-y-2.5">
                          {ownerPropertyBookings.map((booking) => (
                            <div key={booking.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border bg-background p-3 text-sm">
                              <div className="space-y-0.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-semibold">{booking.userName}</span>
                                  <Badge variant={booking.bookingType === 'pre_book' || booking.status === 'pre_booked' ? 'secondary' : 'booknow'} className="text-[10px]">
                                    {booking.bookingType === 'pre_book' || booking.status === 'pre_booked' ? 'Pre-Booked' : 'Book Now'}
                                  </Badge>
                                  <Badge variant="outline" className="text-[10px] capitalize">{booking.status}</Badge>
                                </div>
                                <p className="text-xs text-muted-foreground">
                                  {booking.userEmail}{booking.userPhoneNumber ? ` • ${booking.userPhoneNumber}` : ''}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                  Check-in: <strong className="text-foreground">{booking.checkInDate}</strong>
                                  {booking.selectedRoom && ` • Room ${booking.selectedRoom.id} (${booking.selectedRoom.type})`}
                                </p>
                              </div>
                              {booking.status !== 'cancelled' && (
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {booking.status !== 'confirmed' && (
                                    <Button
                                      size="sm"
                                      variant="bookNow"
                                      disabled={updatingBookingId === booking.id}
                                      onClick={() => handleOwnerBookingStatusUpdate(booking.id, 'confirmed')}
                                    >
                                      Confirm
                                    </Button>
                                  )}
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={updatingBookingId === booking.id}
                                    onClick={() => handleOwnerBookingStatusUpdate(booking.id, 'cancelled')}
                                  >
                                    Cancel
                                  </Button>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          No bookings or pre-bookings received for this property yet. Only you (the property owner) can view this section.
                        </p>
                      )}
                    </div>
                  </div>
                )}
                <h3 className="font-headline text-xl font-semibold">Description</h3>
                <p className="mt-2 text-muted-foreground">{property.description}</p>
                
                <Separator className="my-6" />

                <h3 className="font-headline text-xl font-semibold">Location</h3>
                <div className="mt-4 aspect-video w-full overflow-hidden rounded-lg border relative bg-muted">
                    {!mapLoaded && <Skeleton className="absolute inset-0" />}
                    <iframe
                        width="100%"
                        height="100%"
                        loading="lazy"
                        allowFullScreen
                        src={mapUrl}
                        onLoad={() => setMapLoaded(true)}
                        className={cn("transition-opacity duration-300", mapLoaded ? "opacity-100" : "opacity-0")}
                    ></iframe>
                </div>

                <Separator className="my-6" />
                
                <h3 className="font-headline text-xl font-semibold">Amenities</h3>
                <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
                  {property.amenities.map(amenity => (
                    <div key={amenity} className="flex items-center">
                      {amenityIcons[amenity] || <CheckCircle className="mr-2 h-5 w-5 text-primary" />}
                      <span>{amenity}</span>
                    </div>
                  ))}
                </div>

                {(property.type === 'Hotel' || property.type === 'PG') && property.rooms && property.rooms.length > 0 && (
                  <>
                    <Separator className="my-6" />
                    <h3 className="font-headline text-xl font-semibold">Available Rooms</h3>
                    <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                      {property.rooms.map((room) => (
                         <Card key={room.id} className="overflow-hidden">
                            <div className="aspect-video relative bg-muted">
                                {room.image ? (
                                    <Image 
                                        src={getImageUrl(room.image)?.url || 'https://placehold.co/400x300'}
                                        alt={`Image of room ${room.id}`}
                                        fill
                                        unoptimized={Boolean(getImageUrl(room.image)?.url?.startsWith('data:'))}
                                        className="object-cover"
                                    />
                                ) : (
                                    <div className="flex items-center justify-center h-full">
                                        <Home className="h-10 w-10 text-muted-foreground" />
                                    </div>
                                )}
                            </div>
                            <CardHeader>
                                <div className="flex justify-between items-start">
                                    <div>
                                        <CardTitle className="text-lg">Room {room.id} - {room.type}</CardTitle>
                                    </div>
                                    <div className="text-lg font-bold text-right">
                                        ₹{room.price.toLocaleString()}<span className="text-sm font-normal text-muted-foreground">/month</span>
                                    </div>
                                </div>
                            </CardHeader>
                            {room.amenities && room.amenities.length > 0 && (
                                <CardContent>
                                    <h4 className="text-sm font-semibold mb-2">Room-specific Amenities:</h4>
                                    <div className="flex flex-wrap gap-2">
                                        {room.amenities.map(amenity => (
                                        <Badge key={amenity} variant="outline" className="text-xs">
                                            {amenityIcons[amenity] || <CheckCircle className="mr-1 h-3 w-3" />}
                                            {amenity}
                                        </Badge>
                                        ))}
                                    </div>
                                </CardContent>
                            )}
                            <CardFooter className="flex flex-col gap-2">
                                {isUpcoming ? (
                                    isAlreadyPreBooked ? (
                                        <Button className="w-full" disabled variant="outline">
                                            <CheckCircle className="mr-2 h-4 w-4" /> Pre-booked
                                        </Button>
                                    ) : (
                                        <Button className="w-full" variant="secondary" onClick={() => handlePreBookClick(room)}>
                                            <Clock className="mr-2 h-4 w-4" /> Pre-book Room
                                        </Button>
                                    )
                                ) : (
                                    <>
                                        {!isLandlord && (
                                            <Button className="w-full" variant="bookNow" onClick={() => handleBookNowClick(room)}>
                                                {hasBookNowAccess ? <CalendarCheck className="mr-2 h-4 w-4" /> : <Lock className="mr-2 h-4 w-4" />}
                                                Book Now
                                            </Button>
                                        )}
                                        <div className="flex w-full flex-col sm:flex-row gap-2">
                                            <Button className="w-full" variant="outline" onClick={() => setIsLandlordDialogOpen(true)}><Mail className="mr-2 h-4 w-4" />Contact Landlord</Button>
                                            {!isLandlord && <Button className="w-full" variant="gradient" onClick={() => handleAgentRequestClick(room)}><Crown className="mr-2 h-4 w-4" />Agent Visit</Button>}
                                        </div>
                                    </>
                                )}
                            </CardFooter>
                        </Card>
                      ))}
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="lg:col-span-1">
            <Card className="sticky top-20">
                <CardHeader>
                    <CardTitle className="font-headline text-2xl">Interested?</CardTitle>
                    <CardDescription>
                        {isUpcoming 
                            ? `Available from ${format(availableDate, "PPP")}. Pre-book to get notified.`
                            : "Book instantly with Premium or ₹19 Book Now Pass, contact the landlord, or request a guided visit."
                        }
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                    {isUpcoming ? (
                        isAlreadyPreBooked ? (
                            <Button className="w-full" size="lg" disabled variant="outline">
                                <CheckCircle className="mr-2 h-4 w-4" /> Pre-booked
                            </Button>
                        ) : (
                            <Button className="w-full" size="lg" variant="secondary" onClick={() => handlePreBookClick(null)}>
                                <Clock className="mr-2 h-4 w-4" /> Pre-book &amp; Get Notified
                            </Button>
                        )
                    ) : (
                        <>
                            {!isLandlord && (
                                <Button className="w-full" size="lg" variant="bookNow" onClick={() => handleBookNowClick(null)}>
                                    {hasBookNowAccess ? <CalendarCheck className="mr-2 h-5 w-5" /> : <Lock className="mr-2 h-4 w-4" />}
                                    Book Now
                                </Button>
                            )}
                            <Button className="w-full" size="lg" onClick={() => setIsLandlordDialogOpen(true)}>
                                <Phone className="mr-2 h-4 w-4" /> Contact Landlord
                            </Button>
                            {!isLandlord && (
                                <Button className="w-full" size="lg" variant="gradient" onClick={() => handleAgentRequestClick(null)}>
                                    <Crown className="mr-2 h-4 w-4" /> Request Agent Visit
                                </Button>
                            )}
                        </>
                    )}
                </CardContent>
                {!isUpcoming && (
                    <CardFooter className="flex-col items-start gap-1">
                        <p className="text-xs text-muted-foreground">
                            <strong>Book Now</strong> is exclusive to Premium users &amp; ₹19 Book Now Pass (3 Days) holders.
                        </p>
                        <p className="text-xs text-muted-foreground">
                            Agent visits require a full Premium plan (Daily, 3 Days, or 1 Week).
                        </p>
                    </CardFooter>
                )}
            </Card>
          </div>
        </div>
        <Dialog open={isLandlordDialogOpen} onOpenChange={setIsLandlordDialogOpen}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Contact Landlord</DialogTitle>
                    <DialogDescription>
                    You can reach out to the landlord using the details below.
                    </DialogDescription>
                </DialogHeader>
                <div className="space-y-4 py-4">
                    {landlordContactLoading ? (
                      <div className="flex items-center justify-center gap-2 py-4 text-sm text-muted-foreground">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Loading contact details...</span>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-4 rounded-md border p-3">
                          <Mail className="h-5 w-5 text-muted-foreground shrink-0" />
                          {landlord?.email ? (
                            <a href={`mailto:${landlord.email}`} className="text-primary hover:underline truncate">
                              {landlord.email}
                            </a>
                          ) : (
                            <a href="mailto:staynestkolkata.support@gmail.com" className="text-primary hover:underline truncate">
                              staynestkolkata.support@gmail.com
                            </a>
                          )}
                        </div>
                        <div className="flex items-center gap-4 rounded-md border p-3">
                          <Phone className="h-5 w-5 text-muted-foreground shrink-0" />
                          <span>{landlord?.phoneNumber || 'Contact via Stay Nest Agent Visit or Book Now'}</span>
                        </div>
                      </>
                    )}
                </div>
            </DialogContent>
        </Dialog>
        <Dialog open={isAgentDialogOpen} onOpenChange={setIsAgentDialogOpen}>
            <DialogContent>
              {!user ? (
                  <DialogHeader>
                      <DialogTitle className="font-headline text-2xl">Sign In to Contact Agent</DialogTitle>
                      <DialogDescription>
                          Please sign in to use the agent visit feature. Premium plans include guided visits.
                      </DialogDescription>
                      <div className="pt-4 flex gap-2">
                          <Button asChild className="w-full"><Link href={`/login?redirect=/listings/${property?.id}`}>Sign In</Link></Button>
                          <Button asChild variant="outline" className="w-full"><Link href="/pricing">View Plans</Link></Button>
                      </div>
                  </DialogHeader>
              ) : hasPremiumAccess ? (
                  <>
                  <DialogHeader>
                      <DialogTitle className="font-headline text-2xl flex items-center gap-2">
                        <Crown className="h-6 w-6 text-golden" />Request an Agent Visit
                      </DialogTitle>
                      <DialogDescription>
                          Confirm your request for a guided visit to <strong className="font-logo">{property.title}</strong>.
                          {selectedRoom && <span> for <strong>Room {selectedRoom.id} ({selectedRoom.type})</strong></span>}.
                          Our agent will contact you using your registered details to schedule the visit.
                      </DialogDescription>
                  </DialogHeader>
                  <DialogFooter>
                      <Button variant="outline" onClick={() => setIsAgentDialogOpen(false)}>Cancel</Button>
                      <Button onClick={handleAgentVisitRequest} disabled={isSubmittingRequest}>
                          {isSubmittingRequest && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                          Confirm Request
                      </Button>
                  </DialogFooter>
                  </>
              ) : (
                  <DialogHeader>
                      <DialogTitle className="font-headline text-2xl flex items-center gap-2">
                        <Crown className="h-6 w-6 text-golden" />Upgrade for Guided Visits
                      </DialogTitle>
                      <DialogDescription>
                          Contacting an agent for a guided visit is an exclusive feature for our premium members. Please upgrade your plan for instant access.
                      </DialogDescription>
                      <div className="py-4 space-y-6">
                          <div className="p-4 rounded-lg bg-primary/10 text-center">
                              <h4 className="font-semibold text-lg text-primary">Upgrade to Premium</h4>
                              <p className="text-sm text-muted-foreground mt-1">Get agent-assisted visits, advanced AI insights, and more.</p>
                              <Button asChild size="sm" className="mt-3">
                                  <Link href="/pricing">View Subscription Plans</Link>
                              </Button>
                          </div>
                      </div>
                  </DialogHeader>
              )}
            </DialogContent>
        </Dialog>
        <Dialog open={!!requestStatusId} onOpenChange={(isOpen) => !isOpen && setRequestStatusId(null)}>
              <DialogContent>
                  <DialogHeader>
                      <DialogTitle className="font-headline text-2xl flex items-center gap-2">
                          <CheckCircle className="h-6 w-6 text-green-500" />
                          Request Submitted!
                      </DialogTitle>
                      <DialogDescription>
                          Please save this ID to track the status of your visit request from your account page.
                      </DialogDescription>
                  </DialogHeader>
                  <div className="py-4 space-y-2">
                      <p className="text-sm text-muted-foreground">Your Request Status ID:</p>
                      <div className="flex items-center gap-2 rounded-md border border-dashed bg-muted p-3">
                          <p className="font-mono text-lg font-bold text-primary break-all">{requestStatusId}</p>
                          <Button size="icon" variant="ghost" onClick={() => requestStatusId && copyToClipboard(requestStatusId)}>
                              <Copy className="h-5 w-5" />
                          </Button>
                      </div>
                  </div>
                  <DialogFooter>
                      <Button onClick={() => setRequestStatusId(null)}>Done</Button>
                  </DialogFooter>
              </DialogContent>
        </Dialog>
        <Dialog open={isPreBookDialogOpen} onOpenChange={setIsPreBookDialogOpen}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle className="font-headline text-2xl flex items-center gap-2">
                        <Clock className="h-6 w-6 text-primary" />Pre-book this Property
                    </DialogTitle>
                    <DialogDescription>
                        This property will be available from <strong>{format(availableDate, "PPP")}</strong>.
                        {selectedPreBookRoom && <span> You are pre-booking <strong>Room {selectedPreBookRoom.id} ({selectedPreBookRoom.type})</strong>.</span>}
                        Confirm your pre-booking, and we will notify you as soon as it's ready.
                    </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                    <Button variant="outline" onClick={() => setIsPreBookDialogOpen(false)}>Cancel</Button>
                    <Button onClick={handlePreBookRequest} disabled={isPreBooking}>
                        {isPreBooking && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        Confirm Pre-booking
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>

        {/* Book Now Dialog (Premium & ₹19 Book Now Pass Exclusive) */}
        <Dialog open={isBookNowDialogOpen} onOpenChange={setIsBookNowDialogOpen}>
          <DialogContent>
            {hasBookNowAccess ? (
              <>
                <DialogHeader>
                  <DialogTitle className="font-headline text-2xl flex items-center gap-2">
                    <CalendarCheck className="h-6 w-6 text-emerald-500" />
                    Book Now
                  </DialogTitle>
                  <DialogDescription>
                    Confirm your reservation for <strong className="font-logo text-foreground">{property.title}</strong>
                    {selectedBookNowRoom && (
                      <span> — Room <strong>{selectedBookNowRoom.id} ({selectedBookNowRoom.type})</strong></span>
                    )}.
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-4 py-2">
                  <div className="rounded-lg border bg-muted/40 p-3 flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Monthly Rent</span>
                    <span className="font-headline text-lg font-bold tabular-nums">
                      ₹{(selectedBookNowRoom ? selectedBookNowRoom.price : property.price).toLocaleString()}/month
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="book-now-checkin">Preferred Move-in / Check-in Date</Label>
                    <Input
                      id="book-now-checkin"
                      type="date"
                      value={bookNowCheckIn}
                      min={format(new Date(), 'yyyy-MM-dd')}
                      onChange={(e) => setBookNowCheckIn(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="book-now-notes">Notes for Landlord (Optional)</Label>
                    <Textarea
                      id="book-now-notes"
                      placeholder="e.g., Moving in for semester, need Wi-Fi & study table..."
                      value={bookNowNotes}
                      onChange={(e) => setBookNowNotes(e.target.value)}
                      rows={3}
                    />
                  </div>
                </div>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setIsBookNowDialogOpen(false)}>Cancel</Button>
                  <Button variant="bookNow" onClick={handleConfirmBookNow} disabled={isSubmittingBooking}>
                    {isSubmittingBooking ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CalendarCheck className="mr-2 h-4 w-4" />}
                    Confirm Booking
                  </Button>
                </DialogFooter>
              </>
            ) : (
              <DialogHeader>
                <DialogTitle className="font-headline text-2xl flex items-center gap-2">
                  <Lock className="h-5 w-5 text-amber-500" />
                  Book Now is for Premium Members
                </DialogTitle>
                <DialogDescription>
                  Unlock instant property booking with any Premium plan, or grab the budget-friendly ₹19 Book Now Pass for 3 days!
                </DialogDescription>
                <div className="pt-4 space-y-3">
                  <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-4 text-left space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                        <Zap className="h-4 w-4 fill-amber-400 text-amber-400" />
                        Book Now Pass — ₹19
                      </span>
                      <Badge variant="booknow">3 Days</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Unlocks the Book Now button on every property for 3 full days.
                    </p>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2 pt-1">
                    <Button asChild variant="bookNow" className="w-full">
                      <Link href="/pricing">Get ₹19 Book Now Pass</Link>
                    </Button>
                    <Button asChild variant="goldShine" className="w-full">
                      <Link href="/pricing">View All Premium Plans</Link>
                    </Button>
                  </div>
                </div>
              </DialogHeader>
            )}
          </DialogContent>
        </Dialog>

        {/* Booking Confirmation Receipt Dialog */}
        <Dialog open={!!confirmedBookingId} onOpenChange={(isOpen) => !isOpen && setConfirmedBookingId(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle className="font-headline text-2xl flex items-center gap-2">
                <CheckCircle className="h-6 w-6 text-emerald-500" />
                Booking Confirmed!
              </DialogTitle>
              <DialogDescription>
                Your reservation has been recorded. Save your Booking ID or view it anytime in Account &amp; Bookings.
              </DialogDescription>
            </DialogHeader>
            <div className="py-4 space-y-2">
              <p className="text-sm text-muted-foreground">Your Booking ID:</p>
              <div className="flex items-center justify-between gap-2 rounded-md border border-dashed bg-muted p-3">
                <p className="font-mono text-base font-bold text-primary break-all">{confirmedBookingId}</p>
                <Button size="icon" variant="ghost" onClick={() => confirmedBookingId && copyToClipboard(confirmedBookingId)}>
                  <Copy className="h-5 w-5" />
                </Button>
              </div>
            </div>
            <DialogFooter className="gap-2 sm:gap-0">
              <Button asChild variant="outline">
                <Link href="/my-account">View My Bookings</Link>
              </Button>
              <Button onClick={() => setConfirmedBookingId(null)}>Done</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
}

function PropertyDetailSkeleton() {
  return (
    <div className="container mx-auto px-4 py-8">
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Skeleton className="aspect-[16/9] w-full rounded-lg" />
          <Card className="mt-8">
            <CardHeader>
              <Skeleton className="h-8 w-1/4" />
              <Skeleton className="mt-2 h-10 w-3/4" />
              <Skeleton className="mt-2 h-6 w-1/2" />
            </CardHeader>
            <CardContent>
              <Separator className="my-4" />
              <Skeleton className="h-6 w-1/4 mb-4" />
              <Skeleton className="h-4 w-full mb-2" />
              <Skeleton className="h-4 w-full mb-2" />
              <Skeleton className="h-4 w-5/6" />
            </CardContent>
          </Card>
        </div>
        <div className="lg:col-span-1">
          <Card>
            <CardHeader>
              <Skeleton className="h-8 w-1/2" />
            </CardHeader>
            <CardContent className="space-y-4">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
