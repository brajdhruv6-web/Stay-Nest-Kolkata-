import { Globe } from 'lucide-react';

export default function MapLoading() {
  return (
    <div className="flex h-[calc(100dvh-4rem)] min-h-[540px] w-full flex-col items-center justify-center gap-4 bg-slate-950 px-6 text-white">
      <div className="relative flex h-14 w-14 items-center justify-center">
        <span className="absolute inset-0 rounded-full border-2 border-amber-400/20" />
        <span className="absolute inset-0 animate-spin rounded-full border-2 border-transparent border-t-amber-400 border-r-emerald-400" />
        <Globe className="h-6 w-6 text-amber-300" />
      </div>
      <div className="text-center">
        <p className="font-headline text-base font-semibold tracking-tight text-white">
          Loading India 3D Satellite Map...
        </p>
        <p className="mt-1 text-xs text-slate-400">
          Placing verified rooms, PGs &amp; hotels at their locations
        </p>
      </div>
    </div>
  );
}
