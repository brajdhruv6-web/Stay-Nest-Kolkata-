
'use client';

import { useRouter, useParams } from 'next/navigation';
import { useForm, useFieldArray } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { useState, useEffect, useRef, useMemo } from 'react';
import Image from 'next/image';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage, FormDescription } from '@/components/ui/form';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { useToast } from '@/hooks/use-toast';
import { useUser } from '@/firebase/auth/use-user';
import { useFirestore, useDoc, useMemoFirebase } from '@/firebase';
import { doc, updateDoc, Timestamp } from 'firebase/firestore';
import { cn, getImageUrl } from '@/lib/utils';
import { CalendarIcon, Loader2, X, Upload, Plus, Trash2, Camera, LocateFixed, ShieldAlert } from 'lucide-react';
import { format, startOfDay } from 'date-fns';
import { useUserLocation } from '@/components/user-location-provider';
import { matchLocalCoordinates } from '@/lib/geo';
import { errorEmitter } from '@/firebase/error-emitter';
import { FirestorePermissionError } from '@/firebase/errors';
import { Checkbox } from '@/components/ui/checkbox';
import type { Property } from '@/lib/types';
import { Skeleton } from '@/components/ui/skeleton';
import { mockProperties } from '@/lib/mock-data';
import { PlaceHolderImages } from '@/lib/placeholder-images';
import { Separator } from '@/components/ui/separator';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { useDebounce } from '@/hooks/use-debounce';
import { compressImageFile, estimateJsonSizeKB } from '@/lib/image-utils';
import { OyoPhotoStudioDialog } from '@/components/oyo-photo-studio-dialog';

const roomSchema = z.object({
  id: z.string().min(1, "Room ID/number is required."),
  type: z.string().min(1, "Room type is required (e.g., Single, Double)."),
  price: z.coerce.number().min(0, "Price must be a positive number."),
  amenities: z.string().optional(),
  image: z.string().optional(),
});

const formSchema = z.object({
  title: z.string().min(5, 'Title must be at least 5 characters.'),
  type: z.enum(['Room', 'Hotel', 'PG']),
  location: z.string().min(3, 'Location is required.'),
  price: z.coerce.number().min(0, 'Price must be a positive number.'),
  amenities: z.string().min(1, 'Please list at least one amenity.'),
  description: z.string().min(10, 'Description must be at least 10 characters.'),
  images: z.array(z.string()).min(1, 'Please select at least one image.'),
  availableFrom: z.date({
    required_error: "A date for availability is required.",
  }),
  verified: z.boolean().default(false),
  isAppChoice: z.boolean().default(false),
  isSponsored: z.boolean().default(false),
  landlordId: z.string().min(1, 'Landlord ID is required.'),
  landlordUsername: z.string().min(1, "Landlord's username is required."),
  rating: z.coerce.number().min(0).max(5).optional().default(0),
  gender: z.enum(['Boys', 'Girls', 'Co-ed']).optional(),
  availabilityStatus: z.enum(['available', 'limited', 'booked']).default('available'),
  rooms: z.array(roomSchema).optional(),
});

type FormValues = z.infer<typeof formSchema>;

export default function EditPropertyPage() {
  const router = useRouter();
  const params = useParams();
  const propertyId = params.id as string;
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const { user, loading: userLoading } = useUser();
  const { coords: userCoords, locationName: userLocationName, refreshLocation } = useUserLocation();
  const firestore = useFirestore();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const aiEnhanceFileInputRef = useRef<HTMLInputElement>(null);
  const roomFileInputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const [selectedCoords, setSelectedCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [studioOpen, setStudioOpen] = useState(false);
  const [studioSourceImage, setStudioSourceImage] = useState<string | null>(null);
  const [studioTarget, setStudioTarget] = useState<
    | { kind: 'append-property' }
    | { kind: 'replace-property'; index: number }
    | { kind: 'room'; index: number }
  >({ kind: 'append-property' });

  const propertyRef = useMemoFirebase(() => {
    if (!firestore || !propertyId) return null;
    return doc(firestore, 'properties', propertyId);
  }, [firestore, propertyId]);
  
  const { data: propertyFromFirestore, isLoading: propertyLoading } = useDoc<Property>(propertyRef);
  const property = propertyFromFirestore || mockProperties.find(p => p.id === propertyId);

  const isDeveloper = user?.profile?.role === 'developer';
  const isLandlordOwner = Boolean(
    user?.profile?.role === 'landlord' &&
    propertyFromFirestore &&
    propertyFromFirestore.landlordId === user.uid
  );
  const canEditProperty = isDeveloper || isLandlordOwner;

  useEffect(() => {
    if (!userLoading && (!user || (user.profile?.role !== 'developer' && user.profile?.role !== 'landlord'))) {
      router.push('/login');
    }
  }, [user, userLoading, router]);

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      title: '',
      type: 'Room',
      location: '',
      price: 0,
      amenities: '',
      description: '',
      images: [],
      availableFrom: startOfDay(new Date()),
      verified: false,
      isAppChoice: false,
      isSponsored: false,
      landlordId: '',
      landlordUsername: '',
      rating: 0,
      gender: 'Co-ed',
      availabilityStatus: 'available',
      rooms: [],
    },
  });
  
  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "rooms"
  });

  const propertyType = form.watch('type');
  const watchedLocation = form.watch('location');
  const debouncedLocation = useDebounce(watchedLocation, 500);

  const mapUrl = useMemo(() => {
    if (!debouncedLocation) return '';
    return `https://maps.google.com/maps?q=${encodeURIComponent(debouncedLocation)}&t=k&z=13&ie=UTF8&iwloc=&output=embed`;
  }, [debouncedLocation]);

  useEffect(() => {
    if (property) {
      const parsedDate = (property.availableFrom as Timestamp)?.toDate
        ? (property.availableFrom as Timestamp).toDate()
        : property.availableFrom
          ? new Date(property.availableFrom as string)
          : startOfDay(new Date());
      form.reset({
        title: property.title || '',
        type: property.type || 'Room',
        location: property.location || '',
        price: Number(property.price || 0),
        amenities: Array.isArray(property.amenities) ? property.amenities.join(', ') : '',
        description: property.description || '',
        images: Array.isArray(property.images) ? property.images : [],
        availableFrom: Number.isNaN(parsedDate.getTime()) ? startOfDay(new Date()) : parsedDate,
        verified: property.verified ?? false,
        isAppChoice: property.isAppChoice ?? false,
        isSponsored: property.isSponsored ?? false,
        landlordId: property.landlordId || '',
        landlordUsername: property.landlordUsername || '',
        rating: property.rating ?? 0,
        gender: property.gender || 'Co-ed',
        availabilityStatus: property.availabilityStatus || 'available',
        rooms: property.rooms?.map(room => ({
          ...room,
          amenities: Array.isArray(room.amenities) ? room.amenities.join(', ') : '',
        })) || []
      });
      if (typeof property.lat === 'number' && typeof property.lng === 'number') {
        setSelectedCoords({ lat: property.lat, lng: property.lng });
      }
    }
  }, [property, form]);


  async function onSubmit(values: FormValues) {
    if (!user || !propertyRef) {
      toast({ variant: 'destructive', title: 'You must be logged in.' });
      return;
    }

    if (!propertyFromFirestore) {
      toast({
        variant: 'destructive',
        title: 'Cannot Update Mock Property',
        description: 'This is a demo property and cannot be saved to the database.',
      });
      return;
    }

    if (!canEditProperty) {
      toast({
        variant: 'destructive',
        title: 'Access Denied',
        description: 'Only the landlord who added this property can edit its details.',
      });
      return;
    }

    setLoading(true);
    try {
      let resolvedCoords = selectedCoords || matchLocalCoordinates(values.location);
      if (!resolvedCoords && values.location.trim()) {
        try {
          const geoRes = await fetch(`/api/location/geocode?address=${encodeURIComponent(values.location.trim())}`);
          if (geoRes.ok) {
            const geoJson = await geoRes.json();
            if (typeof geoJson.lat === 'number' && typeof geoJson.lng === 'number') {
              resolvedCoords = { lat: geoJson.lat, lng: geoJson.lng };
            }
          }
        } catch {
          // ignore geocode fallback failure
        }
      }

      const sanitizedRooms = (values.rooms || []).map((room) => {
        const cleanRoom: Record<string, unknown> = {
          id: room.id.trim(),
          type: room.type.trim(),
          price: Number(room.price) || 0,
          amenities: room.amenities
            ? room.amenities.split(',').map((s) => s.trim()).filter(Boolean)
            : [],
        };
        if (room.image && room.image.trim()) {
          cleanRoom.image = room.image.trim();
        }
        return cleanRoom;
      });

      const updatedPropertyData: Record<string, any> = {
        title: values.title.trim(),
        type: values.type,
        location: values.location.trim(),
        price: Number(values.price) || 0,
        amenities: values.amenities.split(',').map((s) => s.trim()).filter(Boolean),
        description: values.description.trim(),
        images: values.images,
        availableFrom: values.availableFrom || startOfDay(new Date()),
        verified: isDeveloper ? Boolean(values.verified) : Boolean(propertyFromFirestore.verified ?? values.verified),
        isAppChoice: isDeveloper ? Boolean(values.isAppChoice) : Boolean(propertyFromFirestore.isAppChoice ?? false),
        isSponsored: isDeveloper ? Boolean(values.isSponsored) : Boolean(propertyFromFirestore.isSponsored ?? false),
        landlordId: isDeveloper ? values.landlordId.trim() : propertyFromFirestore.landlordId,
        landlordUsername: isDeveloper
          ? values.landlordUsername.trim()
          : propertyFromFirestore.landlordUsername || user.profile?.name || user.email || 'Landlord',
        rating: Number(values.rating) || 0,
        gender: values.gender || 'Co-ed',
        availabilityStatus: values.availabilityStatus || 'available',
        rooms: sanitizedRooms,
      };

      if (resolvedCoords) {
        updatedPropertyData.lat = resolvedCoords.lat;
        updatedPropertyData.lng = resolvedCoords.lng;
      }

      const approxKB = estimateJsonSizeKB(updatedPropertyData);
      if (approxKB > 900) {
        toast({
          variant: 'destructive',
          title: 'Too many high-resolution images',
          description: `Total photo size is ~${Math.round(approxKB)}KB (max 900KB). Please remove 1-2 photos and try again.`,
        });
        setLoading(false);
        return;
      }

      await updateDoc(propertyRef, updatedPropertyData).catch((serverError) => {
        const permissionError = new FirestorePermissionError({
            path: propertyRef.path,
            operation: 'update',
            requestResourceData: updatedPropertyData,
        });
        errorEmitter.emit('permission-error', permissionError);
        throw serverError;
      });

      toast({ title: 'Property updated successfully!' });
      router.push(`/listings/${propertyId}`);
    } catch (error: any) {
      console.error('Failed to update property:', error);
      toast({
        variant: 'destructive',
        title: 'Failed to update property',
        description: error.message || 'An unexpected error occurred.',
      });
    } finally {
      setLoading(false);
    }
  }
  
  const handleFileSelect = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;

    const currentImages = form.getValues('images') || [];
    if (files.length + currentImages.length > 6) {
      toast({
        variant: 'destructive',
        title: 'Image limit reached',
        description: 'You can attach up to 6 images per property.',
      });
      event.target.value = '';
      return;
    }

    setIsProcessingImage(true);
    try {
      const compressedList: string[] = [];
      for (const file of Array.from(files)) {
        const compressed = await compressImageFile(file, 900, 0.72);
        if (!currentImages.includes(compressed)) {
          compressedList.push(compressed);
        }
      }
      if (compressedList.length > 0) {
        form.setValue('images', [...currentImages, ...compressedList], { shouldValidate: true });
        toast({
          title: 'Photo uploaded!',
          description: 'Click "AI OYO" on any uploaded photo to turn it into a premium hotel image.',
        });
      }
    } catch (err: any) {
      console.error('Error processing uploaded image:', err);
      toast({
        variant: 'destructive',
        title: 'Upload failed',
        description: err?.message || 'Could not process the selected image.',
      });
    } finally {
      setIsProcessingImage(false);
      event.target.value = '';
    }
  };

  const handleUploadAndEnhanceSelect = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setIsProcessingImage(true);
    try {
      const compressed = await compressImageFile(file, 960, 0.78);
      setStudioSourceImage(compressed);
      setStudioTarget({ kind: 'append-property' });
      setStudioOpen(true);
    } catch (err: any) {
      console.error('Error loading image for AI OYO enhancement:', err);
      toast({
        variant: 'destructive',
        title: 'Could not open image',
        description: err?.message || 'Please choose a valid JPG, PNG, or WebP photo.',
      });
    } finally {
      setIsProcessingImage(false);
      event.target.value = '';
    }
  };

  const handleStudioApply = (enhancedDataUrl: string) => {
    if (studioTarget.kind === 'append-property') {
      const currentImages = form.getValues('images') || [];
      form.setValue('images', [...currentImages, enhancedDataUrl], { shouldValidate: true });
      toast({ title: 'AI OYO Enhanced Photo Added!' });
    } else if (studioTarget.kind === 'replace-property') {
      const currentImages = [...(form.getValues('images') || [])];
      currentImages[studioTarget.index] = enhancedDataUrl;
      form.setValue('images', currentImages, { shouldValidate: true });
      toast({ title: 'Photo Upgraded with AI OYO Studio!' });
    } else if (studioTarget.kind === 'room') {
      form.setValue(`rooms.${studioTarget.index}.image`, enhancedDataUrl, { shouldValidate: true });
      toast({ title: 'Room Photo Upgraded with AI OYO Studio!' });
    }
  };

  const isLoading = propertyLoading || userLoading;

  if (isLoading || !user || (user.profile?.role !== 'developer' && user.profile?.role !== 'landlord')) {
    return (
        <div className="container mx-auto py-12">
            <Card className="mx-auto max-w-3xl">
                <CardHeader>
                    <Skeleton className="h-8 w-48" />
                    <Skeleton className="h-4 w-72" />
                </CardHeader>
                <CardContent className="space-y-6">
                    <Skeleton className="h-10 w-full" />
                    <Skeleton className="h-10 w-full" />
                    <Skeleton className="h-24 w-full" />
                    <Skeleton className="h-10 w-full" />
                </CardContent>
            </Card>
        </div>
    );
  }

  if (!canEditProperty) {
    return (
      <div className="container mx-auto py-16 px-4">
        <Card className="mx-auto max-w-lg border-destructive/40">
          <CardHeader className="text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
              <ShieldAlert className="h-6 w-6" />
            </div>
            <CardTitle className="font-headline text-2xl">Access Restricted</CardTitle>
            <CardDescription>
              Only the landlord who added this property can view its private bookings or edit its details.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex justify-center gap-3">
            <Button onClick={() => router.push('/my-properties')}>Go to My Properties</Button>
            <Button variant="outline" onClick={() => router.push('/')}>Back to Listings</Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="container mx-auto py-12 animate-in fade-in-0 duration-500">
       <Card className="mx-auto max-w-3xl">
        <CardHeader>
          <CardTitle className="font-headline text-2xl">Edit Property</CardTitle>
          <CardDescription>Update the details of your property listing.</CardDescription>
        </CardHeader>
        <CardContent>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
              <FormField
                control={form.control}
                name="title"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Title</FormLabel>
                    <FormControl>
                      <Input placeholder="e.g., Cozy Room near Jadavpur" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {isDeveloper && (
                <>
                  <FormField
                    control={form.control}
                    name="landlordUsername"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Landlord Username</FormLabel>
                        <FormControl>
                          <Input placeholder="Registered landlord username" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="landlordId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Landlord ID</FormLabel>
                        <FormControl>
                          <Input placeholder="Enter landlord's user ID" {...field} />
                        </FormControl>
                        <FormDescription>Owner UID for this listing.</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </>
              )}
              
              <FormField
                control={form.control}
                name="rating"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Star Rating</FormLabel>
                    <Select onValueChange={(value) => field.onChange(Number(value))} value={String(field.value)}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Select a rating" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="0">No Rating</SelectItem>
                        <SelectItem value="1">1 Star</SelectItem>
                        <SelectItem value="2">2 Stars</SelectItem>
                        <SelectItem value="3">3 Stars</SelectItem>
                        <SelectItem value="4">4 Stars</SelectItem>
                        <SelectItem value="5">5 Stars</SelectItem>
                      </SelectContent>
                    </Select>
                     <FormDescription>Select a star rating for this property.</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                <FormField
                  control={form.control}
                  name="type"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Property Type</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select property type" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="Room">Room</SelectItem>
                          <SelectItem value="Hotel">Hotel</SelectItem>
                          <SelectItem value="PG">PG</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                 <FormField
                  control={form.control}
                  name="price"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Price (per month)</FormLabel>
                      <FormControl>
                        <Input type="number" placeholder="e.g., 5000" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

               <FormField
                control={form.control}
                name="location"
                render={({ field }) => (
                  <FormItem>
                    <div className="flex items-center justify-between gap-2">
                      <FormLabel>Location</FormLabel>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={() => {
                          refreshLocation();
                          const resolvedName =
                            userLocationName && userLocationName !== 'Detecting location...'
                              ? userLocationName
                              : 'Kolkata';
                          form.setValue('location', resolvedName, { shouldValidate: true });
                          if (userCoords) {
                            setSelectedCoords({ lat: userCoords.lat, lng: userCoords.lng });
                          }
                          toast({
                            title: 'Location filled from GPS',
                            description: `Pinned to ${resolvedName}.`,
                          });
                        }}
                      >
                        <LocateFixed className="mr-1.5 h-3.5 w-3.5 text-emerald-600" />
                        Use Current Location
                      </Button>
                    </div>
                    <FormControl>
                      <Input
                        placeholder="e.g., Jadavpur, Kolkata"
                        {...field}
                        onChange={(e) => {
                          setSelectedCoords(null);
                          field.onChange(e);
                        }}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

                {watchedLocation && (
                <div className="mt-4">
                    <Label>Map Preview</Label>
                    <div className="aspect-video w-full overflow-hidden rounded-md border mt-2">
                        {mapUrl && <iframe
                            width="100%"
                            height="100%"
                            loading="lazy"
                            allowFullScreen
                            src={mapUrl}
                        ></iframe>}
                    </div>
                </div>
                )}

              <FormField
                control={form.control}
                name="gender"
                render={({ field }) => (
                <FormItem className="space-y-3">
                    <FormLabel>Gender Specificity</FormLabel>
                    <FormControl>
                    <RadioGroup
                        onValueChange={field.onChange}
                        value={field.value}
                        className="flex space-x-4"
                    >
                        <FormItem className="flex items-center space-x-3 space-y-0">
                        <FormControl>
                            <RadioGroupItem value="Co-ed" />
                        </FormControl>
                        <FormLabel className="font-normal">
                            Couple / Co-ed
                        </FormLabel>
                        </FormItem>
                        <FormItem className="flex items-center space-x-3 space-y-0">
                        <FormControl>
                            <RadioGroupItem value="Boys" />
                        </FormControl>
                        <FormLabel className="font-normal">
                            Boys Only
                        </FormLabel>
                        </FormItem>
                        <FormItem className="flex items-center space-x-3 space-y-0">
                        <FormControl>
                            <RadioGroupItem value="Girls" />
                        </FormControl>
                        <FormLabel className="font-normal">
                            Girls Only
                        </FormLabel>
                        </FormItem>
                    </RadioGroup>
                    </FormControl>
                    <FormDescription>
                        Specify if the property is for a specific gender (mainly for PGs).
                    </FormDescription>
                    <FormMessage />
                </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="description"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Description</FormLabel>
                    <FormControl>
                      <Textarea placeholder="Describe the property..." {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              
              <FormField
                control={form.control}
                name="amenities"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Amenities (comma-separated)</FormLabel>
                    <FormControl>
                      <Textarea placeholder="e.g., Wi-Fi, AC, Furnished" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {['Hotel', 'PG'].includes(propertyType) && (
                <Card>
                  <CardHeader>
                    <CardTitle>Manage Rooms</CardTitle>
                    <CardDescription>Add available rooms for this property. This is optional.</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-4">
                      {fields.map((field, index) => (
                        <div key={field.id} className="flex gap-2 items-start border p-4 rounded-md relative bg-muted/50">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 flex-1">
                            <FormField
                              control={form.control}
                              name={`rooms.${index}.id`}
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>Room ID / No.</FormLabel>
                                  <FormControl><Input placeholder="e.g., 101, A-2" {...field} /></FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />
                            <FormField
                              control={form.control}
                              name={`rooms.${index}.type`}
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>Room Type</FormLabel>
                                  <FormControl><Input placeholder="e.g., Single, Double AC" {...field} /></FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />
                            <FormField
                              control={form.control}
                              name={`rooms.${index}.price`}
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>Room Price/month</FormLabel>
                                  <FormControl><Input type="number" placeholder="e.g., 6000" {...field} /></FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />
                            <FormField
                              control={form.control}
                              name={`rooms.${index}.amenities`}
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>Room Amenities</FormLabel>
                                  <FormControl><Input placeholder="e.g., TV, Private Balcony" {...field} /></FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />
                            <div className="col-span-full space-y-2">
                                <Label>Room Image</Label>
                                <div className="flex items-center gap-4">
                                    <div className="w-24 h-16 rounded-md border bg-muted flex-shrink-0 relative overflow-hidden">
                                        {form.watch(`rooms.${index}.image`) && (
                                            <Image
                                                src={getImageUrl(form.getValues(`rooms.${index}.image`) || '')?.url || 'https://placehold.co/96x64'}
                                                alt="Room image"
                                                fill
                                                unoptimized={Boolean(form.watch(`rooms.${index}.image`)?.startsWith('data:'))}
                                                className="object-cover"
                                            />
                                        )}
                                    </div>
                                    <FormField
                                        control={form.control}
                                        name={`rooms.${index}.image`}
                                        render={({ field: roomField }) => (
                                            <FormItem className='flex-1'>
                                                <input
                                                    type="file"
                                                    ref={el => { roomFileInputRefs.current[index] = el; }}
                                                    hidden
                                                    accept="image/*"
                                                    onChange={async (e) => {
                                                        const file = e.target.files?.[0];
                                                        if (!file) return;
                                                        try {
                                                            const compressed = await compressImageFile(file, 800, 0.72);
                                                            roomField.onChange(compressed);
                                                        } catch (err) {
                                                            console.error('Room image compression failed:', err);
                                                            toast({ variant: 'destructive', title: 'Upload failed', description: 'Could not process room image.' });
                                                        }
                                                        if (e.target) e.target.value = '';
                                                    }}
                                                />
                                                <div className="flex flex-wrap gap-2">
                                                    <Button type="button" variant="outline" size="sm" onClick={() => roomFileInputRefs.current[index]?.click()}>
                                                        <Upload className="mr-1.5 h-3.5 w-3.5" /> Upload
                                                    </Button>
                                                    {roomField.value?.startsWith('data:image') && (
                                                        <Button
                                                            type="button"
                                                            variant="goldShine"
                                                            size="sm"
                                                            onClick={() => {
                                                                setStudioSourceImage(roomField.value || null);
                                                                setStudioTarget({ kind: 'room', index });
                                                                setStudioOpen(true);
                                                            }}
                                                        >
                                                            <Camera className="mr-1.5 h-3.5 w-3.5" /> AI OYO
                                                        </Button>
                                                    )}
                                                    <Popover>
                                                        <PopoverTrigger asChild>
                                                          <Button type="button" variant="outline" size="sm">Select</Button>
                                                        </PopoverTrigger>
                                                        <PopoverContent className="w-auto p-2">
                                                            <div className="grid grid-cols-3 gap-2">
                                                                {PlaceHolderImages.filter(img => img.id.startsWith('property-')).slice(0, 9).map((image) => (
                                                                <button
                                                                    type="button"
                                                                    key={image.id}
                                                                    className={cn(
                                                                        "block cursor-pointer rounded-md border-2 p-1 transition-colors",
                                                                        roomField.value === image.id ? "border-primary" : "border-transparent hover:border-accent-foreground"
                                                                    )}
                                                                    onClick={() => roomField.onChange(image.id)}
                                                                >
                                                                    <Image src={image.imageUrl} alt={image.description} width={80} height={60} className="aspect-video w-full object-cover rounded-sm" />
                                                                </button>
                                                                ))}
                                                            </div>
                                                        </PopoverContent>
                                                    </Popover>
                                                </div>
                                                <FormMessage />
                                            </FormItem>
                                        )}
                                    />
                                </div>
                            </div>
                          </div>
                          <Button type="button" variant="destructive" size="icon" onClick={() => remove(index)}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      ))}
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      className="mt-4"
                      onClick={() => append({ id: '', type: '', price: 0, amenities: '', image: '' })}
                    >
                      <Plus className="mr-2 h-4 w-4" /> Add Room
                    </Button>
                  </CardContent>
                </Card>
              )}

              <FormField
                control={form.control}
                name="images"
                render={({ field }) => (
                  <FormItem>
                    <div className="mb-4">
                      <FormLabel>Images</FormLabel>
                      <FormDescription>
                        Select from the gallery or upload from your device. The first image will be the main display image.
                      </FormDescription>
                    </div>
                    
                    <input
                        type="file"
                        ref={fileInputRef}
                        hidden
                        multiple
                        accept="image/*"
                        onChange={handleFileSelect}
                    />
                    <input
                        type="file"
                        ref={aiEnhanceFileInputRef}
                        hidden
                        accept="image/*"
                        onChange={handleUploadAndEnhanceSelect}
                    />

                    <Separator />
                    
                    {field.value && field.value.length > 0 && (
                        <div className="py-4 space-y-4">
                            <Label>Selected Images ({field.value.length})</Label>
                            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                                {field.value.map((imgSrc, imgIdx) => {
                                    const isDataUrl = imgSrc.startsWith('data:image');
                                    const imageInfo = isDataUrl ? { url: imgSrc } : getImageUrl(imgSrc);

                                    return (
                                        <div key={`${imgIdx}-${imgSrc.slice(0, 32)}`} className="relative group rounded-md overflow-hidden border">
                                            <Image
                                                src={imageInfo?.url || 'https://placehold.co/150x100'}
                                                alt="Selected property image"
                                                width={200}
                                                height={130}
                                                unoptimized={isDataUrl}
                                                className="aspect-video w-full object-cover"
                                            />
                                            {isDataUrl && (
                                                <Button
                                                    type="button"
                                                    size="sm"
                                                    variant="goldShine"
                                                    className="absolute bottom-1.5 left-1.5 h-6 px-2 text-[11px]"
                                                    onClick={() => {
                                                        setStudioSourceImage(imgSrc);
                                                        setStudioTarget({ kind: 'replace-property', index: imgIdx });
                                                        setStudioOpen(true);
                                                    }}
                                                >
                                                    <Camera className="mr-1 h-3 w-3" />
                                                    AI OYO
                                                </Button>
                                            )}
                                            <Button
                                                type="button"
                                                variant="destructive"
                                                size="icon"
                                                className="absolute top-1.5 right-1.5 h-6 w-6 opacity-90 group-hover:opacity-100 transition-opacity"
                                                onClick={() => field.onChange(field.value.filter((_, i) => i !== imgIdx))}
                                            >
                                                <X className="h-3.5 w-3.5" />
                                            </Button>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                    
                    <Separator />

                    <div className="py-4 space-y-4">
                      <Label>Add Real Photos or Enhance with AI OYO Studio</Label>
                       <div className='flex flex-wrap gap-3 items-center'>
                          <Button
                            type="button"
                            variant="goldShine"
                            disabled={isProcessingImage}
                            onClick={() => aiEnhanceFileInputRef.current?.click()}
                          >
                              {isProcessingImage ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Camera className="mr-2 h-4 w-4" />}
                              Upload &amp; AI OYO Enhance
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={isProcessingImage}
                            onClick={() => fileInputRef.current?.click()}
                          >
                              <Upload className="mr-2 h-4 w-4" />
                              Upload from Device
                          </Button>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Upload real room photos from your device — AI OYO Studio upgrades lighting, warmth, and hotel clarity automatically and saves without errors.
                      </p>
                      <p className="text-sm text-muted-foreground pt-1">Or select from the gallery:</p>
                      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                        {PlaceHolderImages.filter(img => img.id.startsWith('property-')).map((image) => (
                          <div key={image.id} className="relative">
                            <label
                              htmlFor={`${image.id}-edit`}
                              className={cn(
                                "block cursor-pointer rounded-md border-2 p-2 transition-colors",
                                field.value?.includes(image.id)
                                  ? "border-primary"
                                  : "border-muted hover:border-accent-foreground"
                              )}
                            >
                              <Image
                                src={image.imageUrl}
                                alt={image.description}
                                width={150}
                                height={100}
                                className="aspect-video w-full object-cover rounded-sm"
                              />
                            </label>
                            <Checkbox
                              id={`${image.id}-edit`}
                              className="absolute right-3 top-3 h-5 w-5 bg-background/50"
                              checked={field.value?.includes(image.id)}
                              onCheckedChange={(checked) => {
                                const newValue = checked
                                  ? [...(field.value || []), image.id]
                                  : field.value?.filter((id) => id !== image.id);
                                field.onChange(newValue);
                              }}
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                <FormField
                  control={form.control}
                  name="availableFrom"
                  render={({ field }) => (
                    <FormItem className="flex flex-col">
                      <FormLabel>Available From</FormLabel>
                      <Popover>
                        <PopoverTrigger asChild>
                          <FormControl>
                            <Button
                              variant={"outline"}
                              className={cn(
                                "w-full sm:w-[240px] pl-3 text-left font-normal",
                                !field.value && "text-muted-foreground"
                              )}
                            >
                              {field.value ? (
                                format(field.value, "PPP")
                              ) : (
                                <span>Pick a date</span>
                              )}
                              <CalendarIcon className="ml-auto h-4 w-4 opacity-50" />
                            </Button>
                          </FormControl>
                        </PopoverTrigger>
                        <PopoverContent className="w-auto p-0" align="start">
                          <Calendar
                            mode="single"
                            selected={field.value}
                            onSelect={field.onChange}
                            disabled={(date) => date < startOfDay(new Date())}
                            initialFocus
                          />
                        </PopoverContent>
                      </Popover>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="availabilityStatus"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Availability Status</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select availability" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="available">Available Now</SelectItem>
                          <SelectItem value="limited">Limited Rooms Left</SelectItem>
                          <SelectItem value="booked">Currently Booked</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

               <FormField
                control={form.control}
                name="verified"
                render={({ field }) => (
                  <FormItem className="flex flex-row items-start space-x-3 space-y-0 rounded-md border p-4">
                    <FormControl>
                      <Checkbox
                        checked={field.value}
                        onCheckedChange={field.onChange}
                      />
                    </FormControl>
                    <div className="space-y-1 leading-none">
                      <FormLabel>
                        Mark as Verified
                      </FormLabel>
                      <FormDescription>
                        Verified properties are trusted by users.
                      </FormDescription>
                    </div>
                  </FormItem>
                )}
              />

              {user.profile?.role === 'developer' && (
                  <>
                  <FormField
                    control={form.control}
                    name="isAppChoice"
                    render={({ field }) => (
                      <FormItem className="flex flex-row items-start space-x-3 space-y-0 rounded-md border p-4">
                        <FormControl>
                          <Checkbox
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        </FormControl>
                        <div className="space-y-1 leading-none">
                          <FormLabel>
                            Mark as App's Choice
                          </FormLabel>
                          <FormDescription>
                            App's Choice properties are highlighted to users with a special badge.
                          </FormDescription>
                        </div>
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="isSponsored"
                    render={({ field }) => (
                      <FormItem className="flex flex-row items-start space-x-3 space-y-0 rounded-md border p-4">
                        <FormControl>
                          <Checkbox
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        </FormControl>
                        <div className="space-y-1 leading-none">
                          <FormLabel>
                            Mark as Sponsored
                          </FormLabel>
                          <FormDescription>
                           Sponsored properties get premium visibility and a special badge.
                          </FormDescription>
                        </div>
                      </FormItem>
                    )}
                  />
                  </>
              )}

              <Button type="submit" className="w-full" disabled={loading}>
                 {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Save Changes
              </Button>
            </form>
          </Form>
        </CardContent>
      </Card>
      <OyoPhotoStudioDialog
        open={studioOpen}
        onOpenChange={setStudioOpen}
        sourceImage={studioSourceImage}
        onApply={handleStudioApply}
      />
    </div>
  );
}
    

    






    
