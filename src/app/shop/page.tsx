'use client';

import { Wrench, Home } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';

export default function ShopMaintenancePage() {
  return (
    <div className="relative isolate flex min-h-[80vh] flex-col items-center justify-center overflow-hidden bg-background text-center px-4">
      <div
        className="absolute inset-x-0 -top-40 -z-10 transform-gpu overflow-hidden blur-3xl sm:-top-80"
        aria-hidden="true"
      >
        <div
          className="relative left-[calc(50%-11rem)] aspect-[1155/678] w-[36.125rem] -translate-x-1/2 rotate-[30deg] bg-gradient-to-tr from-golden to-primary-gradient-end opacity-20 sm:left-[calc(50%-30rem)] sm:w-[72.1875rem]"
          style={{
            clipPath:
              'polygon(74.1% 44.1%, 100% 61.6%, 97.5% 26.9%, 85.5% 0.1%, 80.7% 2%, 72.5% 32.5%, 60.2% 62.4%, 52.4% 68.1%, 47.5% 58.3%, 45.2% 34.5%, 27.5% 76.7%, 0.1% 64.9%, 17.9% 100%, 27.6% 76.8%, 76.1% 97.7%, 74.1% 44.1%)',
          }}
        />
      </div>
      <div className="mx-auto max-w-2xl">
         <div className="relative mx-auto mb-6 flex h-24 w-24 items-center justify-center">
            <div className="absolute h-full w-full animate-spin-slow rounded-full bg-gradient-to-r from-primary to-primary-gradient-end blur-xl opacity-75"></div>
            <div className="relative flex h-20 w-20 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Wrench className="h-10 w-10" />
            </div>
        </div>
        <h1 className="font-headline text-4xl font-bold tracking-tight text-foreground sm:text-5xl">
          Shop Temporarily Disabled
        </h1>
        <p className="mt-6 text-lg leading-8 text-muted-foreground">
          The Coin Shop is currently undergoing maintenance to improve your experience. We apologize for any inconvenience.
        </p>
        <Button asChild className="mt-8">
            <Link href="/">
                <Home className="mr-2 h-4 w-4" />
                Return to Home
            </Link>
        </Button>
      </div>
    </div>
  );
}
