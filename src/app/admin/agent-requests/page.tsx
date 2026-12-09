'use client';
import { useUser } from '@/firebase/auth/use-user';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useFirestore, useCollection, useMemoFirebase } from '@/firebase';
import { collection, query, orderBy, doc, updateDoc } from 'firebase/firestore';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { ClipboardList, Mail, Phone, User, Search, Copy } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { format } from 'date-fns';
import { useToast } from '@/hooks/use-toast';
import { errorEmitter } from '@/firebase/error-emitter';
import { FirestorePermissionError } from '@/firebase/errors';
import type { AgentVisitRequest } from '@/lib/types';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';


type Status = 'pending' | 'contacted' | 'completed' | 'cancelled';

const statusColors: Record<Status, string> = {
    pending: 'bg-yellow-500/20 text-yellow-700 border-yellow-500/30',
    contacted: 'bg-blue-500/20 text-blue-700 border-blue-500/30',
    completed: 'bg-green-500/20 text-green-700 border-green-500/30',
    cancelled: 'bg-red-500/20 text-red-700 border-red-500/30',
};


export default function AgentRequestsPage() {
    const { user, loading: userLoading } = useUser();
    const router = useRouter();
    const firestore = useFirestore();
    const { toast } = useToast();
    const [searchTerm, setSearchTerm] = useState('');

    const requestsQuery = useMemoFirebase(() => {
        if (!firestore) return null;
        return query(collection(firestore, 'agent_visit_requests'), orderBy('requestTimestamp', 'desc'));
    }, [firestore]);

    const { data: requests, loading: requestsLoading } = useCollection<AgentVisitRequest>(requestsQuery);

    const filteredRequests = requests?.filter(req =>
        (req.landlordId || '').toLowerCase().includes(searchTerm.toLowerCase())
    );

    useEffect(() => {
        if (!userLoading && (!user || user.profile?.role !== 'developer')) {
            router.push('/login');
        }
    }, [user, userLoading, router]);

    const handleStatusChange = async (requestId: string, newStatus: Status) => {
        if (!firestore) return;

        const requestDocRef = doc(firestore, 'agent_visit_requests', requestId);
        try {
            await updateDoc(requestDocRef, { status: newStatus });
            toast({
                title: 'Status Updated',
                description: `Request status changed to ${newStatus}.`,
            });
        } catch (error: any) {
            toast({
                variant: 'destructive',
                title: 'Update Failed',
                description: 'Could not update request status.',
            });
            console.error('Failed to update status:', error);
        }
    };

    const copyToClipboard = (text: string, label: string) => {
        if (text) {
            navigator.clipboard.writeText(text);
            toast({ title: `${label} copied to clipboard!` });
        }
    };


    const isLoading = userLoading || requestsLoading;

    if (isLoading || !user || user.profile?.role !== 'developer') {
        return (
            <div className="container mx-auto py-12">
                <Card>
                    <CardHeader>
                        <Skeleton className="h-8 w-64" />
                        <Skeleton className="h-4 w-96" />
                    </CardHeader>
                    <CardContent>
                        <div className="space-y-4">
                            {[...Array(3)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
                        </div>
                    </CardContent>
                </Card>
            </div>
        );
    }

    return (
        <div className="container mx-auto py-12 animate-in fade-in-0 duration-500">
            <Card>
                <CardHeader>
                    <div className="flex items-center gap-2">
                        <ClipboardList className="h-6 w-6" />
                        <CardTitle className="font-headline text-2xl">Agent Visit Requests</CardTitle>
                    </div>
                    <CardDescription>A log of all premium user requests for an agent-guided property visit.</CardDescription>
                </CardHeader>
                <CardContent>
                    <div className="mb-4 relative">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
                        <Input
                            placeholder="Search by Landlord ID..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="pl-10"
                        />
                    </div>
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Property / Room</TableHead>
                                <TableHead>User Details</TableHead>
                                <TableHead>Requested At</TableHead>
                                <TableHead>Status</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {filteredRequests && filteredRequests.length > 0 ? (
                                filteredRequests.map((req) => (
                                    <TableRow key={req.id}>
                                        <TableCell className="font-medium">
                                            <Link href={`/listings/${req.propertyId}`} className="hover:underline text-primary">
                                                {req.propertyTitle}
                                            </Link>
                                            {req.selectedRoom && (
                                                <p className="text-xs font-mono text-blue-500">
                                                    Room: {req.selectedRoom.type} ({req.selectedRoom.id})
                                                </p>
                                            )}
                                            <p className="text-xs text-muted-foreground">{req.propertyLocation}</p>
                                            <div className="flex items-center gap-1 mt-1">
                                                <User className="h-3 w-3 text-muted-foreground" />
                                                <p className="text-xs text-muted-foreground font-mono">Landlord: {req.landlordId || 'N/A'}</p>
                                                {req.landlordId && (
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        className="h-6 w-6"
                                                        onClick={() => copyToClipboard(req.landlordId!, 'Landlord ID')}
                                                    >
                                                        <Copy className="h-3 w-3" />
                                                    </Button>
                                                )}
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            <p className="font-medium">{req.userName}</p>
                                            <div className='flex items-center gap-2 text-xs text-muted-foreground'>
                                                <Mail className="h-3 w-3" /> {req.userEmail}
                                            </div>
                                             <div className='flex items-center gap-2 text-xs text-muted-foreground'>
                                                <Phone className="h-3 w-3" /> {req.userPhoneNumber || 'N/A'}
                                            </div>
                                        </TableCell>
                                        <TableCell>{format(req.requestTimestamp.toDate(), "PPP p")}</TableCell>
                                        <TableCell>
                                            <Select
                                                defaultValue={req.status}
                                                onValueChange={(value) => handleStatusChange(req.id, value as Status)}
                                            >
                                                <SelectTrigger className={`w-[120px] ${statusColors[req.status]}`}>
                                                    <SelectValue placeholder="Set status" />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="pending">Pending</SelectItem>
                                                    <SelectItem value="contacted">Contacted</SelectItem>
                                                    <SelectItem value="completed">Completed</SelectItem>
                                                    <SelectItem value="cancelled">Cancelled</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </TableCell>
                                    </TableRow>
                                ))
                            ) : (
                                <TableRow>
                                    <TableCell colSpan={4} className="h-24 text-center">
                                        {requests && requests.length > 0 ? 'No requests match your search.' : 'No agent visit requests yet.'}
                                    </TableCell>
                                </TableRow>
                            )}
                        </TableBody>
                    </Table>
                </CardContent>
            </Card>
        </div>
    );
}
