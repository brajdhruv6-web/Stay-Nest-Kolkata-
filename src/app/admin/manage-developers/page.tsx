'use client';

import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { useToast } from '@/hooks/use-toast';
import { useUser } from '@/firebase/auth/use-user';
import { useFirestore, useCollection, useMemoFirebase } from '@/firebase';
import { addDoc, collection, deleteDoc, doc } from 'firebase/firestore';
import { Loader2, Users, UserPlus, Trash2 } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import type { Developer } from '@/lib/types';


const formSchema = z.object({
  username: z.string().email('Please enter a valid email address.'),
});

type FormValues = z.infer<typeof formSchema>;

export default function ManageDevelopersPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const { user, loading: userLoading } = useUser();
  const firestore = useFirestore();

  const developersQuery = useMemoFirebase(() => {
    if (!firestore) return null;
    return collection(firestore, 'developers');
  }, [firestore]);

  const { data: developers, loading: developersLoading, error } = useCollection<Developer>(developersQuery);

  useEffect(() => {
    if (!userLoading && (!user || user.profile?.role !== 'developer')) {
      router.push('/login');
    }
  }, [user, userLoading, router]);

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      username: '',
    },
  });

  async function onSubmit(values: FormValues) {
    setLoading(true);
    try {
      if (developers?.some(dev => dev.username === values.username)) {
         toast({
            variant: 'destructive',
            title: 'Email exists',
            description: 'This developer email is already registered.',
        });
        return;
      }

      if (!firestore) return;
      const developersCollection = collection(firestore, 'developers');
      await addDoc(developersCollection, { username: values.username });

      toast({ title: 'Developer registered successfully!' });
      form.reset();
    } catch (error: any) {
      console.error(error);
      toast({
        variant: 'destructive',
        title: 'Failed to register developer',
        description: error.message || 'An unexpected error occurred.',
      });
    } finally {
      setLoading(false);
    }
  }

  async function deleteDeveloper(developerId: string) {
    if (!firestore) return;
    try {
        const devDocRef = doc(firestore, 'developers', developerId);
        await deleteDoc(devDocRef);
        toast({ title: 'Developer removed successfully.' });
    } catch (error: any) {
         console.error('Failed to remove developer:', error);
         toast({
            variant: 'destructive',
            title: 'Failed to remove developer',
            description: error.message || 'An unexpected error occurred.',
        });
    }
  }
  
  const isLoading = userLoading || developersLoading;

  if (isLoading || !user || user.profile?.role !== 'developer') {
    return <div className="container mx-auto flex min-h-[80vh] items-center justify-center">Loading...</div>;
  }

  return (
    <div className="container mx-auto py-12 animate-in fade-in-0 duration-500">
       <div className="mx-auto max-w-2xl space-y-8">
            <Card>
                <CardHeader>
                <div className="flex items-center gap-2">
                    <UserPlus className="h-6 w-6" />
                    <CardTitle className="font-headline text-2xl">Register New Developer</CardTitle>
                </div>
                <CardDescription>Add a new email to the list of authorized developers.</CardDescription>
                </CardHeader>
                <CardContent>
                <Alert>
                    <AlertTitle>Important!</AlertTitle>
                    <AlertDescription>
                        This registers a developer's email address, allowing them to receive a sign-in link. It does NOT create their user account immediately. The account is created when they first sign in.
                    </AlertDescription>
                </Alert>
                <Form {...form}>
                    <form onSubmit={form.handleSubmit(onSubmit)} className="mt-6 space-y-4">
                    <FormField
                        control={form.control}
                        name="username"
                        render={({ field }) => (
                        <FormItem>
                            <FormLabel>New Developer Email</FormLabel>
                            <FormControl>
                            <Input placeholder="e.g., developer@email.com" {...field} />
                            </FormControl>
                            <FormMessage />
                        </FormItem>
                        )}
                    />
                    <Button type="submit" className="w-full" disabled={loading}>
                        {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        Add Developer
                    </Button>
                    </form>
                </Form>
                </CardContent>
            </Card>

             <Card>
                <CardHeader>
                     <div className="flex items-center gap-2">
                        <Users className="h-6 w-6" />
                        <CardTitle className="font-headline text-2xl">Registered Developers</CardTitle>
                    </div>
                    <CardDescription>List of emails with developer access.</CardDescription>
                </CardHeader>
                <CardContent>
                    <div className="space-y-4">
                        {developers && developers.length > 0 ? (
                           developers.map((dev) => (
                                <div key={dev.id} className="flex items-center justify-between rounded-md border p-3">
                                    <p className="font-mono text-sm">{dev.username}</p>
                                    <Button variant="ghost" size="icon" onClick={() => deleteDeveloper(dev.id)}>
                                        <Trash2 className="h-4 w-4 text-destructive" />
                                    </Button>
                                </div>
                            ))
                        ) : (
                            <p className="text-center text-sm text-muted-foreground">No developers registered yet.</p>
                        )}
                    </div>
                </CardContent>
             </Card>
       </div>

    </div>
  );
}
