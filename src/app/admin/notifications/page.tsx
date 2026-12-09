'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { useUser } from '@/firebase/auth/use-user';
import { AdminCommunityMailer } from '@/components/admin-community-mailer';

export default function AdminNotificationsPage() {
  const { user, loading } = useUser();
  const router = useRouter();

  useEffect(() => {
    if (!loading && (!user || user.profile?.role !== 'developer')) {
      router.push('/login');
    }
  }, [user, loading, router]);

  if (loading || !user || user.profile?.role !== 'developer') {
    return (
      <div className="container mx-auto flex min-h-[70vh] items-center justify-center">
        Loading...
      </div>
    );
  }

  return (
    <div className="container mx-auto max-w-6xl px-4 py-10 animate-in fade-in-0 duration-500">
      <Link
        href="/admin"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        <span>Back to Admin Dashboard</span>
      </Link>
      <h1 className="mt-2 font-headline text-3xl font-bold">Email &amp; SMS Notifications</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Configure your developer sending email, manage community subscribers, and dispatch live notifications.
      </p>

      <AdminCommunityMailer />
    </div>
  );
}
