'use client';

import { useUser, useFirestore, useCollection, useMemoFirebase } from '@/firebase';
import { collection, query, orderBy, doc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { MessageSquare, CheckCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator, DropdownMenuLabel } from '@/components/ui/dropdown-menu';
import { Badge } from '@/components/ui/badge';
import type { Announcement } from '@/lib/types';
import { formatDistanceToNow } from 'date-fns';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useToast } from '@/hooks/use-toast';
import { useState, useEffect, useMemo } from 'react';
import { cn } from '@/lib/utils';

export function Announcements() {
    const { user } = useUser();
    const firestore = useFirestore();
    const { toast } = useToast();
    const [isClient, setIsClient] = useState(false);
    const [isPanelOpen, setIsPanelOpen] = useState(false);

    useEffect(() => {
        setIsClient(true);
    }, []);

    const announcementsQuery = useMemoFirebase(() => {
        if (!firestore) return null;
        return query(collection(firestore, 'announcements'), orderBy('createdAt', 'desc'));
    }, [firestore]);

    const { data: announcements } = useCollection<Announcement>(announcementsQuery);

    const lastChecked = user?.profile?.lastCheckedMessages;

    const unreadCount = useMemo(() => {
        if (!announcements || !lastChecked) return announcements?.length || 0;
        return announcements.filter(a => a.createdAt && a.createdAt.toDate() > lastChecked.toDate()).length;
    }, [announcements, lastChecked]);

    useEffect(() => {
        if (isPanelOpen && unreadCount > 0 && user && firestore) {
            const userRef = doc(firestore, 'users', user.uid);
            updateDoc(userRef, { lastCheckedMessages: serverTimestamp() }).catch(error => {
                console.error("Failed to update lastCheckedMessages:", error);
            });
        }
    }, [isPanelOpen, unreadCount, user, firestore]);

    if (!isClient || !user) {
        return null;
    }
    
    return (
        <DropdownMenu open={isPanelOpen} onOpenChange={setIsPanelOpen}>
            <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="relative">
                    <MessageSquare className="h-5 w-5" />
                    {unreadCount > 0 && (
                        <div className="absolute top-1 right-1 h-3 w-3 rounded-full bg-destructive border-2 border-background animate-pulse" />
                    )}
                    <span className="sr-only">Announcements</span>
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-80 sm:w-96">
                <DropdownMenuLabel className="flex justify-between items-center p-2">
                    <span className="font-semibold">Announcements</span>
                    {unreadCount > 0 && <Badge>{unreadCount} New</Badge>}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                
                <ScrollArea className="h-auto max-h-96">
                    <div className="p-1">
                        {announcements && announcements.length > 0 ? (
                            announcements.map(announcement => {
                                const isUnread = lastChecked && announcement.createdAt && announcement.createdAt.toDate() > lastChecked.toDate();
                                return (
                                    <DropdownMenuItem key={announcement.id} className="p-0 focus:bg-transparent flex items-start gap-3" onSelect={(e) => e.preventDefault()}>
                                        <div className={cn("mt-2 h-2 w-2 rounded-full flex-shrink-0", isUnread ? "bg-primary" : "bg-transparent")}></div>
                                        <div className="flex-1 space-y-1 py-1">
                                            <p className="font-semibold text-sm">{announcement.title}</p>
                                            <p className="text-xs text-muted-foreground">{announcement.message}</p>
                                            {announcement.createdAt && (
                                                <p className="text-xs text-muted-foreground">{formatDistanceToNow(announcement.createdAt.toDate(), { addSuffix: true })}</p>
                                            )}
                                        </div>
                                    </DropdownMenuItem>
                                )
                            })
                        ) : (
                            <p className="p-4 text-center text-sm text-muted-foreground">No announcements yet.</p>
                        )}
                    </div>
                </ScrollArea>
                 {announcements && announcements.length > 0 && (
                    <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem disabled>
                            <CheckCircle className="mr-2 h-4 w-4" /> All caught up!
                        </DropdownMenuItem>
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
