'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { Button } from '@/components/ui/button';
import {
  Download,
  Smartphone,
  Apple,
  Share2,
  Home,
  CheckCircle2,
  Loader2,
  Package,
  RefreshCw,
  Upload,
  Trash2,
} from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { useToast } from '@/hooks/use-toast';
import { useFirestore, useUser } from '@/firebase';
import { useAppRelease } from '@/hooks/use-app-release';
import { formatFileSize } from '@/lib/app-version';
import {
  deleteAppPackageChunks,
  downloadAppPackageFile,
  normalizeExternalUrl,
  uploadAppPackageFile,
} from '@/lib/app-packages';

export default function DownloadPage() {
  const firestore = useFirestore();
  const { user } = useUser();
  const { release } = useAppRelease();
  const { toast } = useToast();

  const isDeveloper = user?.profile?.role === 'developer';

  const [siteOrigin, setSiteOrigin] = useState<string>('');
  const [downloadingSlot, setDownloadingSlot] = useState<'android' | 'ios' | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<number>(0);
  const [uploadingSlot, setUploadingSlot] = useState<'android' | 'ios' | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [completedDownload, setCompletedDownload] = useState<{
    platform: 'android' | 'ios';
    fileName: string;
  } | null>(null);

  const androidPickerRef = useRef<HTMLInputElement>(null);
  const iosPickerRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setSiteOrigin(window.location.origin);
    }
  }, []);

  const resolvedAndroidUrl = normalizeExternalUrl(release.androidDownloadUrl);
  const resolvedIosUrl = normalizeExternalUrl(release.iosDownloadUrl) || siteOrigin || '/';
  const resolvedShareUrl = normalizeExternalUrl(release.shareUrl) || siteOrigin;

  const isDirectAndroidApkUrl = /\.apk(\?.*)?$/i.test(resolvedAndroidUrl);
  const isDirectIosIpaUrl = /\.ipa(\?.*)?$/i.test(resolvedIosUrl);

  const handleDeveloperAttach = async (slot: 'android' | 'ios', file: File | undefined) => {
    if (!file || !firestore || !isDeveloper) return;

    setUploadingSlot(slot);
    setUploadProgress(0);
    try {
      const existing = slot === 'android' ? release.androidApk : release.iosIpa;
      const uploaded = await uploadAppPackageFile(firestore, file, slot, (pct) => {
        setUploadProgress(pct);
      });

      const fieldKey = slot === 'android' ? 'androidApk' : 'iosIpa';
      await setDoc(
        doc(firestore, 'app_settings', 'release'),
        {
          [fieldKey]: uploaded,
          updatedAt: serverTimestamp(),
          updatedBy: user?.profile?.email || user?.email || 'developer',
        },
        { merge: true }
      );

      if (existing) {
        deleteAppPackageChunks(firestore, existing).catch((err) => {
          console.error('Failed to clean up superseded package chunks:', err);
        });
      }

      toast({
        title: `${uploaded.fileName} Attached Live`,
        description: `Uploaded (${formatFileSize(uploaded.sizeBytes)}). All users can now download it immediately.`,
      });
    } catch (err: any) {
      console.error(`Failed to attach ${slot} package from download page:`, err);
      toast({
        variant: 'destructive',
        title: 'Attachment Failed',
        description: err?.message || 'Could not attach the selected file. Please try again.',
      });
    } finally {
      setUploadingSlot(null);
      setUploadProgress(0);
      if (androidPickerRef.current) androidPickerRef.current.value = '';
      if (iosPickerRef.current) iosPickerRef.current.value = '';
    }
  };

  const handleDeveloperRemove = async (slot: 'android' | 'ios') => {
    if (!firestore || !isDeveloper) return;
    const existing = slot === 'android' ? release.androidApk : release.iosIpa;
    if (!existing) return;

    const fieldKey = slot === 'android' ? 'androidApk' : 'iosIpa';
    try {
      await setDoc(
        doc(firestore, 'app_settings', 'release'),
        {
          [fieldKey]: null,
          updatedAt: serverTimestamp(),
          updatedBy: user?.profile?.email || user?.email || 'developer',
        },
        { merge: true }
      );
      await deleteAppPackageChunks(firestore, existing);
      toast({
        title: 'Package Removed',
        description: `${existing.fileName} has been removed from the download button.`,
      });
    } catch (err: any) {
      console.error('Failed to remove attached package:', err);
      toast({
        variant: 'destructive',
        title: 'Remove Failed',
        description: err?.message || 'Could not remove package.',
      });
    }
  };

  const handleShare = async () => {
    const shareUrl = resolvedShareUrl || (typeof window !== 'undefined' ? window.location.origin : '');
    const shareText = `${release.shareMessage}\n\nStay Nest Kolkata v${release.latestVersion}: ${shareUrl}`;

    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: `Stay Nest Kolkata v${release.latestVersion}`,
          text: release.shareMessage,
          url: shareUrl,
        });
        return;
      } catch (error: any) {
        if (error?.name === 'AbortError') return;
        console.error('Native share failed, falling back to clipboard:', error);
      }
    }

    try {
      await navigator.clipboard.writeText(shareText);
      toast({
        title: 'App Link Copied',
        description: 'Live app link and details have been copied to your clipboard.',
      });
    } catch (err) {
      console.error('Clipboard copy failed:', err);
      toast({
        variant: 'destructive',
        title: 'Could Not Copy Link',
        description: `Share this link manually: ${shareUrl}`,
      });
    }
  };

  const handleAndroidApkDownload = async () => {
    setCompletedDownload(null);
    setDownloadProgress(0);

    if (release.androidApk && firestore) {
      setDownloadingSlot('android');
      try {
        await downloadAppPackageFile(firestore, release.androidApk, (pct) => {
          setDownloadProgress(pct);
        });
        setCompletedDownload({
          platform: 'android',
          fileName: release.androidApk.fileName,
        });
        toast({
          title: 'APK Downloaded',
          description: 'Tap Open on the downloaded file to Install or Update Stay Nest Kolkata.',
        });
      } catch (err: any) {
        console.error('Android APK download failed:', err);
        toast({
          variant: 'destructive',
          title: 'APK Download Failed',
          description: err?.message || 'Could not download the APK package. Please try again.',
        });
      } finally {
        setDownloadingSlot(null);
      }
      return;
    }

    toast({
      title: 'Android APK Not Attached Yet',
      description:
        'Attach an .apk file from your device or set an Android download link in the Developer Dashboard.',
    });
  };

  const handleIosIpaDownload = async () => {
    setCompletedDownload(null);
    setDownloadProgress(0);

    if (release.iosIpa && firestore) {
      setDownloadingSlot('ios');
      try {
        await downloadAppPackageFile(firestore, release.iosIpa, (pct) => {
          setDownloadProgress(pct);
        });
        setCompletedDownload({
          platform: 'ios',
          fileName: release.iosIpa.fileName,
        });
        toast({
          title: 'IPA Package Downloaded',
          description: `${release.iosIpa.fileName} is ready to install on your iOS device.`,
        });
      } catch (err: any) {
        console.error('iOS IPA download failed:', err);
        toast({
          variant: 'destructive',
          title: 'IPA Download Failed',
          description: err?.message || 'Could not download the IPA file. Please try again.',
        });
      } finally {
        setDownloadingSlot(null);
      }
    }
  };

  return (
    <div className="relative isolate overflow-hidden">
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

      <div className="container mx-auto min-h-[80vh] px-4 py-12 flex items-center justify-center animate-in fade-in-0 duration-500">
        <Card className="w-full max-w-xl shadow-lg">
          <CardHeader className="p-6 space-y-2">
            <div className="flex items-center gap-2 text-xs text-muted-foreground tabular-nums">
              <span className="font-semibold text-primary">Version {release.latestVersion}</span>
              <span aria-hidden="true">·</span>
              <span>Android APK &amp; iOS IPA Supported</span>
            </div>
            <CardTitle className="font-headline text-2xl sm:text-3xl flex items-center gap-2.5 text-balance">
              <Download className="h-6 w-6 text-primary shrink-0" />
              <span>Download Stay Nest Kolkata</span>
            </CardTitle>
            <CardDescription className="text-sm leading-relaxed">
              {release.releaseNotes}
            </CardDescription>
          </CardHeader>

          <CardContent className="px-6 pb-6 space-y-5">
            <Tabs defaultValue="android" className="w-full">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="android">
                  <Smartphone className="mr-2 h-4 w-4" /> Android (.APK)
                </TabsTrigger>
                <TabsTrigger value="ios">
                  <Apple className="mr-2 h-4 w-4" /> iOS (.IPA / Web)
                </TabsTrigger>
              </TabsList>

              <TabsContent value="android" className="pt-4 space-y-4">
                {release.androidApk && (
                  <div className="flex items-center justify-between gap-3 rounded-lg border bg-muted/40 px-3.5 py-2.5 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <Package className="h-4 w-4 text-primary shrink-0" />
                      <span className="font-medium text-foreground truncate">
                        {release.androidApk.fileName}
                      </span>
                    </div>
                    <span className="text-muted-foreground tabular-nums shrink-0">
                      {formatFileSize(release.androidApk.sizeBytes)}
                    </span>
                  </div>
                )}

                {isDeveloper && (
                  <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 space-y-2">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-foreground">
                          Developer Quick Attach (.APK)
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Pick an .apk file from your device storage/gallery (up to 35 MB) for all users to download.
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <input
                          id="download-page-android-apk"
                          ref={androidPickerRef}
                          type="file"
                          accept="*/*"
                          className="sr-only"
                          disabled={uploadingSlot !== null}
                          onChange={(e) => handleDeveloperAttach('android', e.target.files?.[0])}
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={uploadingSlot !== null}
                          asChild
                        >
                          <label
                            htmlFor="download-page-android-apk"
                            className={uploadingSlot !== null ? 'pointer-events-none opacity-50' : 'cursor-pointer'}
                          >
                            {uploadingSlot === 'android' ? (
                              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Upload className="mr-1.5 h-3.5 w-3.5" />
                            )}
                            {release.androidApk ? 'Replace .APK' : 'Pick .APK'}
                          </label>
                        </Button>
                        {release.androidApk && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="text-destructive hover:text-destructive"
                            disabled={uploadingSlot !== null}
                            onClick={() => handleDeveloperRemove('android')}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>
                    {uploadingSlot === 'android' && (
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] text-muted-foreground tabular-nums">
                          <span>Attaching APK for all users...</span>
                          <span>{uploadProgress}%</span>
                        </div>
                        <Progress value={uploadProgress} className="h-1.5" />
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-2 text-sm text-muted-foreground">
                  <p className="font-medium text-foreground">Easy Install or In-Place Update:</p>
                  <ol className="list-decimal list-inside space-y-1.5 text-xs sm:text-sm leading-relaxed">
                    <li>Tap the button below to download the Android v{release.latestVersion} package.</li>
                    <li>
                      Open the downloaded <code className="text-foreground">.apk</code> file from your
                      browser notification or Downloads folder.
                    </li>
                    <li>
                      Android will automatically show <strong className="text-foreground">Update</strong> if
                      Stay Nest Kolkata is already installed, or <strong className="text-foreground">Install</strong>{' '}
                      for new users.
                    </li>
                  </ol>
                </div>

                {downloadingSlot === 'android' && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                      <span>Preparing Android APK installer...</span>
                      <span>{downloadProgress}%</span>
                    </div>
                    <Progress value={downloadProgress} className="h-2" />
                  </div>
                )}

                {completedDownload?.platform === 'android' && (
                  <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3.5 text-xs space-y-1.5">
                    <p className="font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      Ready to Install or Update ({completedDownload.fileName})
                    </p>
                    <p className="text-muted-foreground leading-relaxed">
                      Tap <strong className="text-foreground">Open</strong> in your browser&apos;s download
                      bar. If you already have Stay Nest v1.0 installed, tap{' '}
                      <strong className="text-foreground">Update</strong> to keep all your data and sign-in.
                    </p>
                  </div>
                )}

                <div className="space-y-2.5 pt-1">
                  {release.androidApk ? (
                    <Button
                      size="lg"
                      className="w-full"
                      onClick={handleAndroidApkDownload}
                      disabled={downloadingSlot !== null || uploadingSlot !== null}
                    >
                      {downloadingSlot === 'android' ? (
                        <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                      ) : (
                        <Download className="mr-2 h-5 w-5" />
                      )}
                      {release.androidDownloadText}
                    </Button>
                  ) : resolvedAndroidUrl ? (
                    <Button size="lg" className="w-full" asChild>
                      <a
                        href={resolvedAndroidUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        download={isDirectAndroidApkUrl ? `StayNestKolkata-v${release.latestVersion}.apk` : undefined}
                        onClick={() => {
                          if (isDirectAndroidApkUrl) {
                            setCompletedDownload({
                              platform: 'android',
                              fileName: `StayNestKolkata-v${release.latestVersion}.apk`,
                            });
                          }
                          toast({
                            title: isDirectAndroidApkUrl ? 'APK Download Started' : 'Opening Android Download',
                            description: isDirectAndroidApkUrl
                              ? 'Once downloaded, open the APK to Install or Update your existing app.'
                              : 'Opening the official Android download link in a new tab.',
                          });
                        }}
                      >
                        <Download className="mr-2 h-5 w-5" />
                        {release.androidDownloadText}
                      </a>
                    </Button>
                  ) : (
                    <Button
                      size="lg"
                      className="w-full"
                      onClick={handleAndroidApkDownload}
                      disabled={downloadingSlot !== null || uploadingSlot !== null}
                    >
                      <Download className="mr-2 h-5 w-5" />
                      {release.androidDownloadText}
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="lg"
                    className="w-full"
                    onClick={handleShare}
                    disabled={downloadingSlot !== null || uploadingSlot !== null}
                  >
                    <Share2 className="mr-2 h-5 w-5" />
                    {release.shareButtonText}
                  </Button>
                </div>
              </TabsContent>

              <TabsContent value="ios" className="pt-4 space-y-4">
                {release.iosIpa && (
                  <div className="flex items-center justify-between gap-3 rounded-lg border bg-muted/40 px-3.5 py-2.5 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <Package className="h-4 w-4 text-primary shrink-0" />
                      <span className="font-medium text-foreground truncate">
                        {release.iosIpa.fileName}
                      </span>
                    </div>
                    <span className="text-muted-foreground tabular-nums shrink-0">
                      {formatFileSize(release.iosIpa.sizeBytes)}
                    </span>
                  </div>
                )}

                {isDeveloper && (
                  <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 space-y-2">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-foreground">
                          Developer Quick Attach (.IPA)
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Pick an .ipa file from your device storage/gallery (up to 35 MB) for iOS users.
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <input
                          id="download-page-ios-ipa"
                          ref={iosPickerRef}
                          type="file"
                          accept="*/*"
                          className="sr-only"
                          disabled={uploadingSlot !== null}
                          onChange={(e) => handleDeveloperAttach('ios', e.target.files?.[0])}
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={uploadingSlot !== null}
                          asChild
                        >
                          <label
                            htmlFor="download-page-ios-ipa"
                            className={uploadingSlot !== null ? 'pointer-events-none opacity-50' : 'cursor-pointer'}
                          >
                            {uploadingSlot === 'ios' ? (
                              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Upload className="mr-1.5 h-3.5 w-3.5" />
                            )}
                            {release.iosIpa ? 'Replace .IPA' : 'Pick .IPA'}
                          </label>
                        </Button>
                        {release.iosIpa && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="text-destructive hover:text-destructive"
                            disabled={uploadingSlot !== null}
                            onClick={() => handleDeveloperRemove('ios')}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>
                    {uploadingSlot === 'ios' && (
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] text-muted-foreground tabular-nums">
                          <span>Attaching IPA for all users...</span>
                          <span>{uploadProgress}%</span>
                        </div>
                        <Progress value={uploadProgress} className="h-1.5" />
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-2 text-sm text-muted-foreground">
                  <p className="font-medium text-foreground">
                    {release.iosIpa ? 'Install iOS IPA Package:' : 'Install on iPhone & iPad:'}
                  </p>
                  {release.iosIpa ? (
                    <ol className="list-decimal list-inside space-y-1.5 text-xs sm:text-sm leading-relaxed">
                      <li>Tap the button below to download the signed iOS <code className="text-foreground">.ipa</code> package.</li>
                      <li>Open with AltStore, Sideloadly, or your iOS enterprise installer to Install or Update.</li>
                    </ol>
                  ) : (
                    <ol className="list-decimal list-inside space-y-1.5 text-xs sm:text-sm leading-relaxed">
                      <li>Tap the button below to open Stay Nest Kolkata in Safari.</li>
                      <li>Tap the Share button at the bottom of Safari.</li>
                      <li>Scroll down and tap <strong className="text-foreground">Add to Home Screen</strong>.</li>
                    </ol>
                  )}
                </div>

                {downloadingSlot === 'ios' && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                      <span>Preparing iOS IPA package...</span>
                      <span>{downloadProgress}%</span>
                    </div>
                    <Progress value={downloadProgress} className="h-2" />
                  </div>
                )}

                {completedDownload?.platform === 'ios' && (
                  <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3.5 text-xs space-y-1">
                    <p className="font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      Downloaded {completedDownload.fileName}
                    </p>
                    <p className="text-muted-foreground">
                      Open the downloaded <code className="text-foreground">.ipa</code> package with your iOS
                      installer to install or update Stay Nest Kolkata.
                    </p>
                  </div>
                )}

                <div className="space-y-2.5 pt-1">
                  {release.iosIpa ? (
                    <Button
                      size="lg"
                      className="w-full"
                      onClick={handleIosIpaDownload}
                      disabled={downloadingSlot !== null || uploadingSlot !== null}
                    >
                      {downloadingSlot === 'ios' ? (
                        <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                      ) : (
                        <Download className="mr-2 h-5 w-5" />
                      )}
                      {release.iosDownloadText}
                    </Button>
                  ) : (
                    <Button size="lg" className="w-full" asChild>
                      <a
                        href={resolvedIosUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        download={isDirectIosIpaUrl ? `StayNestKolkata-v${release.latestVersion}.ipa` : undefined}
                        onClick={() => {
                          if (isDirectIosIpaUrl) {
                            setCompletedDownload({
                              platform: 'ios',
                              fileName: `StayNestKolkata-v${release.latestVersion}.ipa`,
                            });
                          }
                          toast({
                            title: isDirectIosIpaUrl ? 'IPA Download Started' : 'Opening Stay Nest Kolkata',
                            description: isDirectIosIpaUrl
                              ? 'Install the downloaded .ipa file using your iOS installer.'
                              : 'In Safari, tap Share and choose Add to Home Screen.',
                          });
                        }}
                      >
                        <Download className="mr-2 h-5 w-5" />
                        {release.iosDownloadText}
                      </a>
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="lg"
                    className="w-full"
                    onClick={handleShare}
                    disabled={downloadingSlot !== null || uploadingSlot !== null}
                  >
                    <Share2 className="mr-2 h-5 w-5" />
                    {release.shareButtonText}
                  </Button>
                </div>
              </TabsContent>
            </Tabs>

            <div className="flex flex-col sm:flex-row gap-2.5 pt-2 border-t">
              <Button variant="outline" className="w-full sm:flex-1" asChild>
                <Link href="/">
                  <Home className="mr-2 h-4 w-4" />
                  Continue to Website
                </Link>
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="w-full sm:w-auto text-xs text-muted-foreground"
                onClick={() => {
                  window.dispatchEvent(new Event('staynest:preview-update-modal'));
                }}
              >
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                Check for v{release.latestVersion} Update
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
