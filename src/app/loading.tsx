import { Compass } from 'lucide-react';

export default function GlobalLoading() {
  return (
    <div className="flex min-h-[60vh] w-full flex-col items-center justify-center gap-4 px-4 py-16">
      <div className="relative flex h-12 w-12 items-center justify-center">
        <span className="absolute inset-0 rounded-full border-2 border-primary/20" />
        <span className="absolute inset-0 animate-spin rounded-full border-2 border-transparent border-t-primary border-r-fuchsia-500" />
        <Compass className="h-5 w-5 text-primary" />
      </div>
      <div className="text-center">
        <p className="font-headline text-sm font-semibold text-foreground">
          Preparing your view...
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">Stay Nest Kolkata</p>
      </div>
    </div>
  );
}
