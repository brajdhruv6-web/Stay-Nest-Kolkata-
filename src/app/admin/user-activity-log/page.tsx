'use client';
import { useUser } from '@/firebase/auth/use-user';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useFirestore, useCollection, useMemoFirebase } from '@/firebase';
import { collection, query, orderBy } from 'firebase/firestore';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Skeleton } from '@/components/ui/skeleton';
import { History, UserCircle } from 'lucide-react';
import { format } from 'date-fns';
import type { UserActivityLog } from '@/lib/types';


export default function UserActivityLogPage() {
    const { user, loading: userLoading } = useUser();
    const router = useRouter();
    const firestore = useFirestore();

    const activityLogQuery = useMemoFirebase(() => {
        if (!firestore) return null;
        return query(collection(firestore, 'user_activity_logs'), orderBy('timestamp', 'desc'));
    }, [firestore]);

    const { data: activityLogs, loading: logsLoading } = useCollection<UserActivityLog>(activityLogQuery);

    useEffect(() => {
        if (!userLoading && (!user || user.profile?.role !== 'developer')) {
            router.push('/login');
        }
    }, [user, userLoading, router]);

    const isLoading = userLoading || logsLoading;

    if (isLoading || !user || user.profile?.role !== 'developer') {
        return (
            <div className="container mx-auto py-12">
                <Card>
                    <CardHeader>
                        <Skeleton className="h-8 w-48" />
                        <Skeleton className="h-4 w-72" />
                    </CardHeader>
                    <CardContent>
                        <div className="space-y-4">
                            <Skeleton className="h-10 w-full" />
                            <Skeleton className="h-10 w-full" />
                            <Skeleton className="h-10 w-full" />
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
                        <History className="h-6 w-6" />
                        <CardTitle className="font-headline text-2xl">User Login Activity</CardTitle>
                    </div>
                    <CardDescription>A log of all successful user sign-in events.</CardDescription>
                </CardHeader>
                <CardContent>
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>User</TableHead>
                                <TableHead>Email</TableHead>
                                <TableHead>Timestamp</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {activityLogs && activityLogs.length > 0 ? (
                                activityLogs.map((log) => (
                                    <TableRow key={log.id}>
                                        <TableCell className="font-medium flex items-center">
                                            <UserCircle className="mr-2 h-4 w-4 text-muted-foreground"/>
                                            {log.userName}
                                        </TableCell>
                                        <TableCell>{log.userEmail}</TableCell>
                                        <TableCell>{log.timestamp ? format(log.timestamp.toDate(), "PPP p") : 'N/A'}</TableCell>
                                    </TableRow>
                                ))
                            ) : (
                                <TableRow>
                                    <TableCell colSpan={3} className="h-24 text-center">
                                        No activity recorded yet.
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

    