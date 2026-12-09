'use client';

import { useUser } from '@/firebase/auth/use-user';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { useFirestore, useCollection, useMemoFirebase } from '@/firebase';
import { addDoc, collection, serverTimestamp, query, orderBy } from 'firebase/firestore';
import { Loader2, Send, Megaphone, CheckCircle } from 'lucide-react';
import type { Announcement } from '@/lib/types';
import { useToast } from '@/hooks/use-toast';
import { formatDistanceToNow } from 'date-fns';

const formSchema = z.object({
  title: z.string().min(5, 'Title must be at least 5 characters.'),
  message: z.string().min(10, 'Message must be at least 10 characters.'),
});

type FormValues = z.infer<typeof formSchema>;

export default function AnnouncementsPage() {
  const { user, loading: userLoading } = useUser();
  const router = useRouter();
  const firestore = useFirestore();
  const { toast } = useToast();
  const [isSending, setIsSending] = useState(false);

  useEffect(() => {
    if (!userLoading && (!user || user.profile?.role !== 'developer')) {
      router.push('/login');
    }
  }, [user, userLoading, router]);

  const announcementsQuery = useMemoFirebase(() => {
    if (!firestore) return null;
    return query(collection(firestore, 'announcements'), orderBy('createdAt', 'desc'));
  }, [firestore]);

  const { data: announcements, loading: announcementsLoading } = useCollection<Announcement>(announcementsQuery);

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      title: '',
      message: '',
    },
  });

  async function onSubmit(values: FormValues) {
    if (!firestore) return;
    setIsSending(true);

    try {
      const announcementsCollection = collection(firestore, 'announcements');
      await addDoc(announcementsCollection, {
        ...values,
        createdAt: serverTimestamp(),
      });
      toast({
        title: 'Announcement Sent!',
        description: 'Your message has been broadcast to all users.',
      });
      form.reset();
    } catch (error: any) {
      console.error('Failed to send announcement:', error);
      toast({
        variant: 'destructive',
        title: 'Send Failed',
        description: error.message || 'Could not send the announcement.',
      });
    } finally {
      setIsSending(false);
    }
  }

  const isLoading = userLoading || announcementsLoading;

  if (isLoading || !user || user.profile?.role !== 'developer') {
    return (
      <div className="container mx-auto py-12">
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  return (
    <div className="container mx-auto py-12 animate-in fade-in-0 duration-500">
      <div className="mx-auto max-w-2xl space-y-8">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Megaphone className="h-6 w-6" />
              <CardTitle className="font-headline text-2xl">Send Announcement</CardTitle>
            </div>
            <CardDescription>Broadcast a message to all users of the app.</CardDescription>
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
                        <Input placeholder="e.g., App Maintenance Notice" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="message"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Message</FormLabel>
                      <FormControl>
                        <Textarea placeholder="Enter your announcement details here..." {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <Button type="submit" className="w-full" disabled={isSending}>
                  {isSending ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="mr-2 h-4 w-4" />
                  )}
                  Send to All Users
                </Button>
              </form>
            </Form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Sent Announcements</CardTitle>
            <CardDescription>A log of previously sent messages.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {announcements && announcements.length > 0 ? (
                announcements.map((announcement) => (
                  <div key={announcement.id} className="rounded-md border p-4">
                    <div className="flex items-start justify-between">
                      <h3 className="font-semibold">{announcement.title}</h3>
                      {announcement.createdAt && (
                         <p className="text-xs text-muted-foreground whitespace-nowrap pl-4">
                           {formatDistanceToNow(announcement.createdAt.toDate(), { addSuffix: true })}
                         </p>
                      )}
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">{announcement.message}</p>
                  </div>
                ))
              ) : (
                <div className="text-center text-sm text-muted-foreground p-8">
                  No announcements sent yet.
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
