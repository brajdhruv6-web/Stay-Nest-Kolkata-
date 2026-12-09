import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import { Sacramento, Poppins, PT_Sans, Dancing_Script, Sofia } from 'next/font/google';
import './globals.css';
import { Toaster } from '@/components/ui/toaster';
import { Header } from '@/components/layout/header';
import { Footer } from '@/components/layout/footer';
import { FirebaseClientProvider } from '@/firebase/client-provider';
import { MaintenancePage } from '@/components/maintenance-page';
import { AppUpdateModal } from '@/components/app-update-modal';
import { PrelaunchAdPlayer } from '@/components/prelaunch-ad-player';
import { ZoomBlocker } from '@/components/zoom-blocker';
import { UserLocationProvider } from '@/components/user-location-provider';
import { NavigationProgress } from '@/components/navigation-progress';
import { PremiumThemeController } from '@/components/premium-theme-controller';
import { fetchLiveCeoNames } from '@/lib/server-branding';

const poppins = Poppins({
  subsets: ['latin'],
  weight: ['400', '600', '700'],
  variable: '--font-headline',
});

const ptSans = PT_Sans({
  subsets: ['latin'],
  weight: ['400', '700'],
  variable: '--font-body',
});

const sacramento = Sacramento({
  subsets: ['latin'],
  weight: '400',
  variable: '--font-logo',
});

const dancingScript = Dancing_Script({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-tagline',
});

const sofia = Sofia({
  subsets: ['latin'],
  weight: '400',
  variable: '--font-fancy',
});

export const metadata: Metadata = {
  title: 'Stay Nest Kolkata',
  description: 'Category: Housing/Education. Find student rooms, hotels, and PGs in Kolkata.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  minimumScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
};

const MAINTENANCE_MODE = false;

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [cookieStore, initialCeoNames] = await Promise.all([
    cookies(),
    fetchLiveCeoNames(),
  ]);
  const maintenanceBypass = cookieStore.get('maintenance_bypass')?.value === 'true';

  const fontClasses = `${poppins.variable} ${ptSans.variable} ${sacramento.variable} ${dancingScript.variable} ${sofia.variable}`;

  if (MAINTENANCE_MODE && !maintenanceBypass) {
    return (
      <html lang="en" className={fontClasses}>
        <body className="font-body antialiased overflow-hidden">
          <MaintenancePage />
        </body>
      </html>
    );
  }

  return (
    <html lang="en" className={`scroll-smooth ${fontClasses}`}>
      <body className="font-body antialiased overflow-x-hidden">
        <NavigationProgress />
        <ZoomBlocker />
        <FirebaseClientProvider>
          <UserLocationProvider>
            <PremiumThemeController />
            <PrelaunchAdPlayer />
            <div className="flex min-h-screen flex-col pb-36 overflow-x-hidden">
              <Header initialCeoNames={initialCeoNames} />
              <main className="flex-1 min-w-0 animate-page-enter">{children}</main>
              <Footer />
            </div>
            <AppUpdateModal />
            <Toaster />
          </UserLocationProvider>
        </FirebaseClientProvider>
      </body>
    </html>
  );
}
