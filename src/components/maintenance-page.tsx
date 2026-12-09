'use client';

import { Wrench } from 'lucide-react';
import { useState } from 'react';
import { useToast } from '@/hooks/use-toast';
import { Toaster } from './ui/toaster';

export function MaintenancePage() {
  const [clickCount, setClickCount] = useState(0);
  const { toast } = useToast();

  const handleIconClick = () => {
    const newClickCount = clickCount + 1;
    setClickCount(newClickCount);
    const requiredClicks = 10;

    if (newClickCount >= (requiredClicks - 3) && newClickCount < requiredClicks) {
      toast({
        title: 'Developer Bypass',
        description: `${requiredClicks - newClickCount} more clicks to enter developer mode.`,
      });
    }

    if (newClickCount >= requiredClicks) {
      toast({
        title: 'Bypassing Maintenance',
        description: 'Welcome, developer! Reloading the app...',
      });
      // Set a session cookie that expires when the browser is closed.
      document.cookie = "maintenance_bypass=true; path=/";
      // Reload the page to have the server re-evaluate the layout based on the new cookie.
      window.location.reload();
    }
  };

  return (
    <div className="relative isolate flex h-screen flex-col items-center justify-center overflow-hidden bg-background">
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
      <div className="mx-auto max-w-2xl text-center">
        <div onClick={handleIconClick} className="relative mx-auto mb-6 flex h-24 w-24 cursor-pointer items-center justify-center">
            <div className="absolute h-full w-full animate-spin-slow rounded-full bg-gradient-to-r from-primary to-primary-gradient-end blur-xl opacity-75"></div>
            <div className="relative flex h-20 w-20 items-center justify-center rounded-full bg-primary/10 text-primary animate-pulse-slow">
              <Wrench className="h-10 w-10 animate-primary-glow" />
            </div>
        </div>
        <h1 className="font-headline text-4xl font-bold tracking-tight text-foreground sm:text-5xl animate-text-shimmer bg-gradient-to-r from-premium-gradient-start to-premium-gradient-end bg-[length:200%_auto] text-transparent bg-clip-text animate-primary-glow">
          Under Maintenance
        </h1>
        <p className="mt-6 text-lg leading-8 text-muted-foreground animate-in fade-in-0 duration-1000 delay-500">
          Stay Nest Kolkata is undergoing scheduled maintenance to improve your experience. We'll be back online shortly.
        </p>
        <p className="mt-4 text-base font-semibold leading-7 text-primary animate-in fade-in-0 duration-1000 delay-700">
          Thank you for your patience!
        </p>
      </div>
      <Toaster />
    </div>
  );
}
