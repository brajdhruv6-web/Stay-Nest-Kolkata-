
'use client';

import { useUser } from '@/firebase/auth/use-user';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { User as UserIcon, Mail, Fingerprint, Phone, Search, Loader2, CheckCircle, XCircle, Clock, Crown, Copy, CalendarCheck, MapPin, ShieldQuestion, Eye, EyeOff, KeyRound, CheckCircle2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useAuth, useFirestore, useCollection, useMemoFirebase } from '@/firebase';
import { doc, getDoc, enableNetwork, collection, query, where } from 'firebase/firestore';
import type { AgentVisitRequest, PropertyBooking } from '@/lib/types';
import { format } from 'date-fns';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { useToast } from '@/hooks/use-toast';
import Link from 'next/link';
import { PremiumPlanBadge } from '@/components/premium-badge';
import {
  CUSTOM_SECURITY_QUESTION_VALUE,
  PRESET_SECURITY_QUESTIONS,
} from '@/lib/security-questions';
import {
  fetchUserSecurityQuestion,
  saveUserSecurityQuestion,
  sendUserPasswordResetEmail,
} from '@/lib/firebase/auth';

function MyAccountSkeleton() {
    return (
        <div className="container mx-auto py-12 space-y-8">
            <Card>
                <CardHeader>
                    <Skeleton className="h-8 w-48" />
                    <Skeleton className="h-4 w-64" />
                </CardHeader>
                <CardContent className="space-y-4">
                    <Skeleton className="h-10 w-full" />
                    <Skeleton className="h-10 w-full" />
                </CardContent>
            </Card>
             <Card>
                <CardHeader>
                    <Skeleton className="h-8 w-56" />
                </CardHeader>
                 <CardContent>
                     <Skeleton className="h-10 w-full" />
                 </CardContent>
            </Card>
        </div>
    );
}

const statusInfo: Record<string, { icon: React.ElementType, color: string, text: string }> = {
    pending: { icon: Clock, color: 'text-yellow-600', text: 'Pending' },
    contacted: { icon: Phone, color: 'text-blue-600', text: 'Contacted' },
    completed: { icon: CheckCircle, color: 'text-green-600', text: 'Completed' },
    cancelled: { icon: XCircle, color: 'text-red-600', text: 'Cancelled' },
};


export default function MyAccountPage() {
    const { user, loading: userLoading } = useUser();
    const router = useRouter();
    const auth = useAuth();
    const firestore = useFirestore();
    const { toast } = useToast();
    
    const [trackingId, setTrackingId] = useState('');
    const [isTracking, setIsTracking] = useState(false);
    const [trackedRequest, setTrackedRequest] = useState<AgentVisitRequest | null>(null);
    const [trackingError, setTrackingError] = useState<string | null>(null);

    // Editable Security Question state (for future Forgot Password recovery)
    const [currentSecurityQuestion, setCurrentSecurityQuestion] = useState<string | null>(null);
    const [loadingSecurityQuestion, setLoadingSecurityQuestion] = useState(true);
    const [isEditingQuestion, setIsEditingQuestion] = useState(false);
    const [selectedQuestionPreset, setSelectedQuestionPreset] = useState<string>(
        PRESET_SECURITY_QUESTIONS[0]
    );
    const [customQuestionInput, setCustomQuestionInput] = useState('');
    const [securityAnswerInput, setSecurityAnswerInput] = useState('');
    const [showSecurityAnswer, setShowSecurityAnswer] = useState(false);
    const [savingQuestion, setSavingQuestion] = useState(false);
    const [sendingResetEmail, setSendingResetEmail] = useState(false);

    const bookingsQuery = useMemoFirebase(() => {
        if (!firestore || !user?.uid) return null;
        return query(collection(firestore, 'bookings'), where('userId', '==', user.uid));
    }, [firestore, user?.uid]);
    const { data: myBookings } = useCollection<PropertyBooking>(bookingsQuery);

    useEffect(() => {
        if (!userLoading && !user) {
            router.push('/login');
        }
    }, [user, userLoading, router]);

    useEffect(() => {
        let cancelled = false;
        async function loadQuestion() {
            if (!firestore || !user) return;
            setLoadingSecurityQuestion(true);
            try {
                const q = await fetchUserSecurityQuestion(
                    firestore,
                    user,
                    user.profile?.securityQuestion
                );
                if (!cancelled) {
                    setCurrentSecurityQuestion(q);
                    if (q) {
                        const isPreset = (PRESET_SECURITY_QUESTIONS as readonly string[]).includes(q);
                        if (isPreset) {
                            setSelectedQuestionPreset(q);
                            setCustomQuestionInput('');
                        } else {
                            setSelectedQuestionPreset(CUSTOM_SECURITY_QUESTION_VALUE);
                            setCustomQuestionInput(q);
                        }
                    }
                }
            } finally {
                if (!cancelled) setLoadingSecurityQuestion(false);
            }
        }
        void loadQuestion();
        return () => {
            cancelled = true;
        };
    }, [firestore, user]);

    const handleSaveSecurityQuestion = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!firestore || !user) return;

        const resolvedQuestion =
            selectedQuestionPreset === CUSTOM_SECURITY_QUESTION_VALUE
                ? customQuestionInput.trim()
                : selectedQuestionPreset.trim();

        setSavingQuestion(true);
        try {
            const res = await saveUserSecurityQuestion(firestore, user, {
                question: resolvedQuestion,
                answer: securityAnswerInput,
            });
            if (!res.ok) {
                toast({
                    variant: 'destructive',
                    title: 'Could Not Update Security Question',
                    description: res.error || 'Please check your question and answer.',
                });
                return;
            }
            setCurrentSecurityQuestion(res.question || resolvedQuestion);
            setSecurityAnswerInput('');
            setShowSecurityAnswer(false);
            setIsEditingQuestion(false);
            toast({
                title: 'Security Question Updated!',
                description: 'Your new security question and answer are saved for password recovery.',
            });
        } finally {
            setSavingQuestion(false);
        }
    };

    const handleSendPasswordResetFromProfile = async () => {
        if (!auth || !user?.profile?.email) return;
        setSendingResetEmail(true);
        try {
            const res = await sendUserPasswordResetEmail(auth, user.profile.email);
            if (!res.ok) {
                toast({
                    variant: 'destructive',
                    title: 'Reset Email Failed',
                    description: res.error || 'Could not send password reset email.',
                });
                return;
            }
            toast({
                title: 'Password Reset Email Sent!',
                description: `Check ${user.profile.email} (including Spam) for your reset link.`,
            });
        } finally {
            setSendingResetEmail(false);
        }
    };

    const copyToClipboard = (text: string | undefined, label: string) => {
        if (text) {
            navigator.clipboard.writeText(text);
            toast({ title: `${label} copied to clipboard!` });
        }
    };
    
    const handleTrackRequest = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!firestore || !user || !trackingId) {
            setTrackingError('Please enter a valid Request Status ID.');
            return;
        }

        setIsTracking(true);
        setTrackedRequest(null);
        setTrackingError(null);

        try {
            await enableNetwork(firestore);
            const requestDocRef = doc(firestore, 'agent_visit_requests', trackingId.trim());
            const requestDocSnap = await getDoc(requestDocRef);

            if (!requestDocSnap.exists()) {
                setTrackingError('No request found with this ID. Please check the ID and try again.');
            } else {
                const requestData = { id: requestDocSnap.id, ...requestDocSnap.data() } as AgentVisitRequest;
                if (requestData.userId !== user.uid) {
                    setTrackingError('You do not have permission to view this request.');
                } else {
                    setTrackedRequest(requestData);
                }
            }
        } catch (error) {
            console.error("Error tracking request:", error);
            setTrackingError('An error occurred while tracking the request. Please try again.');
        } finally {
            setIsTracking(false);
        }
    };


    if (userLoading || !user?.profile) {
        return <MyAccountSkeleton />;
    }
    
    const { profile } = user;
    const StatusIcon = trackedRequest ? statusInfo[trackedRequest.status]?.icon : null;
    const now = new Date();
    const hasActiveSub = Boolean(profile.subscriptionPlan && profile.subscriptionExpires && profile.subscriptionExpires.toDate() > now);
    const hasActiveBookNow = Boolean(profile.bookNowExpires && profile.bookNowExpires.toDate() > now);

    return (
        <div className="container mx-auto py-12 animate-in fade-in-0 duration-500 space-y-8">
            <Card>
                <CardHeader>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                             <UserIcon className="h-8 w-8 text-primary" />
                            <div>
                                <CardTitle className="font-headline text-3xl">{profile.name}</CardTitle>
                                <div className="mt-1 flex flex-wrap items-center gap-2">
                                    <Badge variant={profile.role === 'developer' ? 'vip' : profile.role === 'landlord' ? 'secondary' : 'outline'}>
                                        {profile.role === 'developer' && <Crown className="mr-1 h-3 w-3" />}
                                        {profile.role}
                                    </Badge>
                                    {hasActiveSub && <PremiumPlanBadge planName={profile.subscriptionPlan} />}
                                    {hasActiveBookNow && profile.subscriptionPlan !== 'Book Now Pass' && (
                                        <PremiumPlanBadge planName="Book Now Pass" />
                                    )}
                                </div>
                            </div>
                        </div>
                        <Button asChild variant="outline" size="sm">
                            <Link href="/pricing">Manage Plans</Link>
                        </Button>
                    </div>
                </CardHeader>
                <CardContent className="grid gap-3 sm:grid-cols-2">
                    <div className="flex items-center justify-between rounded-md border p-3">
                        <div className="flex items-center gap-3 min-w-0">
                            <Mail className="h-5 w-5 text-muted-foreground flex-shrink-0" />
                            <div className="min-w-0">
                                <p className="text-xs text-muted-foreground">Email</p>
                                <p className="text-sm font-medium truncate">{profile.email}</p>
                            </div>
                        </div>
                        <Button variant="ghost" size="icon" onClick={() => copyToClipboard(profile.email, 'Email')} className="flex-shrink-0">
                            <Copy className="h-4 w-4" />
                        </Button>
                    </div>
                     <div className="flex items-center justify-between rounded-md border p-3">
                         <div className="flex items-center gap-3 min-w-0">
                            <Fingerprint className="h-5 w-5 text-muted-foreground flex-shrink-0" />
                             <div className="min-w-0">
                                <p className="text-xs text-muted-foreground">Account ID</p>
                                <p className="text-sm font-mono break-all">{profile.uid}</p>
                             </div>
                        </div>
                         <Button variant="ghost" size="icon" onClick={() => copyToClipboard(profile.uid, 'Account ID')} className="flex-shrink-0">
                            <Copy className="h-4 w-4" />
                        </Button>
                    </div>
                    {profile.phoneNumber && (
                        <div className="flex items-center justify-between rounded-md border p-3">
                            <div className="flex items-center gap-3 min-w-0">
                                <Phone className="h-5 w-5 text-muted-foreground flex-shrink-0" />
                                <div className="min-w-0">
                                    <p className="text-xs text-muted-foreground">Phone</p>
                                    <p className="text-sm font-medium truncate">{profile.phoneNumber}</p>
                                </div>
                            </div>
                            <Button variant="ghost" size="icon" onClick={() => copyToClipboard(profile.phoneNumber, 'Phone Number')} className="flex-shrink-0">
                                <Copy className="h-4 w-4" />
                            </Button>
                        </div>
                    )}
                </CardContent>
            </Card>

            {/* Account Security & Editable Security Question for Forgot Password */}
            <Card>
                <CardHeader>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <CardTitle className="font-headline text-2xl flex items-center gap-2">
                                <ShieldQuestion className="h-6 w-6 text-primary" />
                                Security Question &amp; Password Recovery
                            </CardTitle>
                            <CardDescription>
                                Used to verify your identity if you ever use Forgot Password. You can change your question and answer anytime.
                            </CardDescription>
                        </div>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={handleSendPasswordResetFromProfile}
                            disabled={sendingResetEmail}
                        >
                            {sendingResetEmail ? (
                                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                            ) : (
                                <KeyRound className="mr-1.5 h-3.5 w-3.5" />
                            )}
                            Send Password Reset Email
                        </Button>
                    </div>
                </CardHeader>
                <CardContent className="space-y-4">
                    {loadingSecurityQuestion ? (
                        <Skeleton className="h-14 w-full" />
                    ) : !isEditingQuestion ? (
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border bg-muted/30 p-4">
                            <div className="space-y-1">
                                <div className="flex items-center gap-2">
                                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                                        Active Security Question
                                    </p>
                                    {currentSecurityQuestion ? (
                                        <Badge variant="outline" className="border-emerald-500/40 text-emerald-600 text-[10px]">
                                            <CheckCircle2 className="mr-1 h-3 w-3" />
                                            Protected
                                        </Badge>
                                    ) : (
                                        <Badge variant="secondary" className="text-[10px]">
                                            Not Set Yet
                                        </Badge>
                                    )}
                                </div>
                                <p className="text-sm font-semibold text-foreground">
                                    {currentSecurityQuestion || 'No security question configured yet. Set one now to protect password recovery.'}
                                </p>
                            </div>
                            <Button
                                type="button"
                                variant={currentSecurityQuestion ? 'outline' : 'default'}
                                size="sm"
                                onClick={() => setIsEditingQuestion(true)}
                            >
                                {currentSecurityQuestion ? 'Change Security Question' : 'Set Security Question'}
                            </Button>
                        </div>
                    ) : (
                        <form onSubmit={handleSaveSecurityQuestion} className="space-y-4 rounded-lg border p-4 bg-muted/20">
                            <div className="space-y-1.5">
                                <Label htmlFor="profile-sq-select">Choose Security Question</Label>
                                <Select
                                    value={selectedQuestionPreset}
                                    onValueChange={setSelectedQuestionPreset}
                                >
                                    <SelectTrigger id="profile-sq-select">
                                        <SelectValue placeholder="Choose a security question" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {PRESET_SECURITY_QUESTIONS.map((q) => (
                                            <SelectItem key={q} value={q}>
                                                {q}
                                            </SelectItem>
                                        ))}
                                        <SelectItem value={CUSTOM_SECURITY_QUESTION_VALUE}>
                                            Write my own custom question...
                                        </SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>

                            {selectedQuestionPreset === CUSTOM_SECURITY_QUESTION_VALUE && (
                                <div className="space-y-1.5">
                                    <Label htmlFor="profile-sq-custom">Your Custom Security Question</Label>
                                    <Input
                                        id="profile-sq-custom"
                                        type="text"
                                        value={customQuestionInput}
                                        onChange={(e) => setCustomQuestionInput(e.target.value)}
                                        placeholder="e.g. What was my favorite school teacher's name?"
                                        maxLength={180}
                                        required
                                    />
                                </div>
                            )}

                            <div className="space-y-1.5">
                                <Label htmlFor="profile-sq-answer">New Security Answer</Label>
                                <div className="relative">
                                    <Input
                                        id="profile-sq-answer"
                                        type={showSecurityAnswer ? 'text' : 'password'}
                                        value={securityAnswerInput}
                                        onChange={(e) => setSecurityAnswerInput(e.target.value)}
                                        placeholder="Enter your new answer (stored securely hashed)"
                                        maxLength={120}
                                        className="pr-10"
                                        required
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowSecurityAnswer((v) => !v)}
                                        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground hover:text-foreground"
                                        aria-label={showSecurityAnswer ? 'Hide answer' : 'Show answer'}
                                    >
                                        {showSecurityAnswer ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                    </button>
                                </div>
                                <p className="text-xs text-muted-foreground">
                                    Answers are encrypted on the server and matched case-insensitively during Forgot Password.
                                </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                                <Button type="submit" disabled={savingQuestion}>
                                    {savingQuestion && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                    Save Security Question
                                </Button>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    onClick={() => {
                                        setIsEditingQuestion(false);
                                        setSecurityAnswerInput('');
                                    }}
                                    disabled={savingQuestion}
                                >
                                    Cancel
                                </Button>
                            </div>
                        </form>
                    )}
                </CardContent>
            </Card>

            {profile.role === 'student' && (
                <>
                    <Card>
                        <CardHeader>
                            <CardTitle className="font-headline text-2xl flex items-center gap-2">
                                <CalendarCheck className="h-6 w-6 text-emerald-500" />
                                My Bookings &amp; Pre-Bookings
                            </CardTitle>
                            <CardDescription>
                                Properties you have reserved via Book Now or Pre-Booked for upcoming availability.
                            </CardDescription>
                        </CardHeader>
                        <CardContent>
                            {myBookings && myBookings.length > 0 ? (
                                <div className="space-y-3">
                                    {myBookings.map((booking) => {
                                        const isPreBook = booking.bookingType === 'pre_book' || booking.status === 'pre_booked';
                                        return (
                                            <div key={booking.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border p-4">
                                                <div className="space-y-1">
                                                    <div className="flex items-center gap-2 flex-wrap">
                                                        <Link href={`/listings/${booking.propertyId}`} className="font-semibold hover:underline">
                                                            {booking.propertyTitle}
                                                        </Link>
                                                        <Badge variant={isPreBook ? 'secondary' : 'booknow'}>
                                                            {isPreBook ? 'Pre-Booked' : 'Book Now'}
                                                        </Badge>
                                                        <Badge variant="outline" className="capitalize">{booking.status.replace('_', ' ')}</Badge>
                                                    </div>
                                                    <p className="text-xs text-muted-foreground flex items-center gap-1">
                                                        <MapPin className="h-3.5 w-3.5" />
                                                        {booking.propertyLocation}
                                                        {booking.selectedRoom && ` • Room ${booking.selectedRoom.id} (${booking.selectedRoom.type})`}
                                                    </p>
                                                    <p className="text-xs text-muted-foreground">
                                                        Move-in Date: <strong className="text-foreground">{booking.checkInDate}</strong> • Booking ID: <span className="font-mono">{booking.id}</span>
                                                    </p>
                                                </div>
                                                <div className="text-left sm:text-right">
                                                    <p className="font-headline text-lg font-bold tabular-nums">₹{Number(booking.propertyPrice || 0).toLocaleString('en-IN')}/mo</p>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            ) : (
                                <p className="text-sm text-muted-foreground">
                                    You haven&apos;t made any bookings or pre-bookings yet. Browse listings and use Book Now or Pre-Book on any property.
                                </p>
                            )}
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader>
                            <CardTitle className="font-headline text-2xl flex items-center gap-2">
                                <Search className="h-6 w-6 text-primary" />
                                Track Agent Visit Status
                            </CardTitle>
                            <CardDescription>
                                Enter the Request Status ID you received after requesting a visit.
                            </CardDescription>
                        </CardHeader>
                        <CardContent>
                            <form onSubmit={handleTrackRequest} className="flex flex-col sm:flex-row items-start gap-2">
                                <Input 
                                    placeholder="Paste your Request Status ID here"
                                    value={trackingId}
                                    onChange={(e) => setTrackingId(e.target.value)}
                                    className="flex-grow"
                                />
                                <Button type="submit" disabled={isTracking || !trackingId} className="w-full sm:w-auto">
                                    {isTracking && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                    Track Status
                                </Button>
                            </form>
                            
                            {trackingError && (
                                 <Alert variant="destructive" className="mt-4">
                                    <XCircle className="h-4 w-4" />
                                    <AlertTitle>Error</AlertTitle>
                                    <AlertDescription>{trackingError}</AlertDescription>
                                </Alert>
                            )}
                            
                            {trackedRequest && (
                                <div className="mt-6 rounded-lg border p-4">
                                    <h3 className="font-semibold mb-1">Request Details</h3>
                                    <p className="text-sm text-muted-foreground mb-4">Status for ID: <span className="font-mono text-xs">{trackedRequest.id}</span></p>
                                    <div className="space-y-3">
                                        <div className="flex justify-between items-center">
                                            <span className="text-sm font-medium">Property:</span>
                                            <span className="text-sm">{trackedRequest.propertyTitle}</span>
                                        </div>
                                        <div className="flex justify-between items-center">
                                            <span className="text-sm font-medium">Requested On:</span>
                                            <span className="text-sm">{format(trackedRequest.requestTimestamp.toDate(), "PPP")}</span>
                                        </div>
                                        <div className="flex justify-between items-center">
                                            <span className="text-sm font-medium">Current Status:</span>
                                             {StatusIcon && (
                                                <span className={`flex items-center text-sm font-semibold ${statusInfo[trackedRequest.status].color}`}>
                                                    <StatusIcon className="mr-1.5 h-4 w-4" />
                                                    {statusInfo[trackedRequest.status].text}
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            )}
                        </CardContent>
                    </Card>
                </>
            )}

        </div>
    )
}
