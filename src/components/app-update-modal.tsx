'use client';

import React, { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { ArrowUpCircle, CheckCircle2, Download, Loader2, RefreshCw, Smartphone } from 'lucide-react';
import { doc, updateDoc } from 'firebase/firestore';
import { useFirestore, useUser } from '@/firebase';
import { useAppRelease } from '@/hooks/use-app-release';
import {
  APP_UPDATE_DISMISSED_KEY,
  applyWebClientUpgrade,
  compareVersions,
  detectClientAppVersion,
  formatFileSize,
} from '@/lib/app-version';
import { downloadAppPackageFile, normalizeExternalUrl, triggerDirectUrlDownload } from '@/lib/app-packages';
import { useToast } from '@/hooks/use-toast';

export function AppUpdateModal() {
  const firestore = useFirestore();
  const { user, loading: userLoading } = useUser();
  const { release, isLoading: releaseLoading } = useAppRelease();
  const { toast } = useToast();

  const [open, setOpen] = useState(false);
  const [isPreviewMode, setIsPreviewMode] = useState(false);
  const [detectedVersion, setDetectedVersion] = useState<string>('1.0');
  const [isUpdating, setIsUpdating] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<number>(0);
  const [apkDownloadedName, setApkDownloadedName] = useState<string | null>(null);

  // Listen for Developer Dashboard preview trigger
  useEffect(() => {
    const onPreview = () => {
      setIsPreviewMode(true);
      setDetectedVersion('1.0');
      setApkDownloadedName(null);
      setDownloadProgress(0);
      setOpen(true);
    };
    const onOpenModal = () => {
      setIsPreviewMode(false);
      setApkDownloadedName(null);
      setDownloadProgress(0);
      setOpen(true);
    };
    window.addEventListener('staynest:preview-update-modal', onPreview);
    window.addEventListener('staynest:open-update-modal', onOpenModal);
    return () => {
      window.removeEventListener('staynest:preview-update-modal', onPreview);
      window.removeEventListener('staynest:open-update-modal', onOpenModal);
    };
  }, []);

  // Automatically check user's version on app open
  useEffect(() => {
    if (userLoading || releaseLoading || isPreviewMode) return;

    const detected = detectClientAppVersion({
      isAuthenticated: Boolean(user),
      profileLastVersion: user?.profile?.lastAppVersion ?? null,
    });

    setDetectedVersion(detected.version);

    const needsUpdate = compareVersions(detected.version, release.latestVersion) < 0;
    if (!needsUpdate) {
      // Sync profile lastAppVersion quietly if signed in and up to date
      if (
        user &&
        firestore &&
        user.profile?.lastAppVersion !== release.latestVersion &&
        compareVersions(detected.version, release.latestVersion) >= 0
      ) {
        updateDoc(doc(firestore, 'users', user.uid), {
          lastAppVersion: release.latestVersion,
        }).catch((err) => {
          console.error('Failed to sync user lastAppVersion:', err);
        });
      }
      return;
    }

    const isBelowMin = compareVersions(detected.version, release.minSupportedVersion) < 0;
    const isMandatory = release.forceUpdate || isBelowMin;

    let dismissedVersion: string | null = null;
    try {
      dismissedVersion = window.sessionStorage.getItem(APP_UPDATE_DISMISSED_KEY);
    } catch (err) {
      console.error('Failed to read dismissed update key:', err);
    }

    if (!isMandatory && dismissedVersion === release.latestVersion) {
      return;
    }

    setOpen(true);
  }, [user, userLoading, release, releaseLoading, firestore, isPreviewMode]);

  const isMandatoryUpdate =
    !isPreviewMode &&
    (release.forceUpdate || compareVersions(detectedVersion, release.minSupportedVersion) < 0);

  const attachedUpdateApk = release.updateApk || release.androidApk || null;
  const normalizedUpdateUrl = normalizeExternalUrl(release.updateButtonUrl);
  const isDirectUpdateUrl = !release.updateApk && Boolean(normalizedUpdateUrl);
  const isDirectUpdateApkUrl = /\.apk(\?.*)?$/i.test(normalizedUpdateUrl);

  const persistVersionUpgrade = async () => {
    if (isPreviewMode) return;
    await applyWebClientUpgrade(release.latestVersion);
    if (user && firestore) {
      try {
        await updateDoc(doc(firestore, 'users', user.uid), {
          lastAppVersion: release.latestVersion,
        });
      } catch (err) {
        console.error('Failed to update user lastAppVersion in Firestore:', err);
      }
    }
  };

  const handleUpdateClick = async () => {
    setIsUpdating(true);
    setDownloadProgress(0);
    setApkDownloadedName(null);

    try {
      // 1. Dedicated Update APK attached by developer
      if (release.updateApk && firestore) {
        await downloadAppPackageFile(firestore, release.updateApk, (pct) => {
          setDownloadProgress(pct);
        });
        setApkDownloadedName(release.updateApk.fileName);
        await persistVersionUpgrade();
        toast({
          title: 'Update APK Downloaded',
          description: 'Open the downloaded file to install or update Stay Nest Kolkata.',
        });
        return;
      }

      // 2. Developer-configured custom Update link (URL or hosted .apk)
      if (release.updateButtonUrl) {
        const isApkLink = /\.apk(\?.*)?$/i.test(release.updateButtonUrl);
        triggerDirectUrlDownload(
          release.updateButtonUrl,
          isApkLink ? `StayNestKolkata-v${release.latestVersion}.apk` : undefined
        );
        if (isApkLink) {
          setApkDownloadedName(`StayNestKolkata-v${release.latestVersion}.apk`);
        }
        await persistVersionUpgrade();
        toast({
          title: isApkLink ? 'Update APK Download Started' : 'Opening Update Link',
          description: isApkLink
            ? 'Tap Open once downloaded to install or update your existing app.'
            : `Upgrading you to v${release.latestVersion}.`,
        });
        if (!isApkLink && !isPreviewMode) {
          setOpen(false);
        }
        return;
      }

      // 3. Fallback to Android APK attached in Download section if on Android
      const isAndroidDevice =
        typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent);
      if (isAndroidDevice && release.androidApk && firestore) {
        await downloadAppPackageFile(firestore, release.androidApk, (pct) => {
          setDownloadProgress(pct);
        });
        setApkDownloadedName(release.androidApk.fileName);
        await persistVersionUpgrade();
        toast({
          title: 'Update APK Downloaded',
          description: 'Tap Open to update Stay Nest Kolkata on your Android device.',
        });
        return;
      }

      // 4. Instant Web App Upgrade (clears stale caches & reloads to latest version)
      await persistVersionUpgrade();
      toast({
        title: `Updated to v${release.latestVersion}!`,
        description: isPreviewMode
          ? 'Preview complete — real v1.0 users will reload cleanly into the latest build.'
          : 'Refreshing Stay Nest Kolkata with the newest features...',
      });

      if (isPreviewMode) {
        setOpen(false);
        setIsPreviewMode(false);
      } else {
        window.setTimeout(() => {
          window.location.reload();
        }, 650);
      }
    } catch (error: any) {
      console.error('Failed to complete app update:', error);
      toast({
        variant: 'destructive',
        title: 'Update Failed',
        description: error?.message || 'Could not download the update package. Please try again.',
      });
    } finally {
      setIsUpdating(false);
    }
  };

  const handleDismiss = () => {
    if (isMandatoryUpdate) return;
    if (!isPreviewMode) {
      try {
        window.sessionStorage.setItem(APP_UPDATE_DISMISSED_KEY, release.latestVersion);
      } catch (err) {
        console.error('Failed to store dismissed update state:', err);
      }
    }
    setOpen(false);
    setIsPreviewMode(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !isMandatoryUpdate) {
          handleDismiss();
        }
      }}
    >
      <DialogContent
        className="sm:max-w-md"
        onInteractOutside={(e) => {
          if (isMandatoryUpdate) e.preventDefault();
        }}
        onEscapeKeyDown={(e) => {
          if (isMandatoryUpdate) e.preventDefault();
        }}
      >
        <DialogHeader className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground tabular-nums">
            <span>Installed v{detectedVersion}</span>
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-primary">New v{release.latestVersion}</span>
            {isPreviewMode && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-600 dark:text-amber-400">Developer Preview</span>
              </>
            )}
          </div>
          <DialogTitle className="font-headline text-2xl flex items-center gap-2.5 text-balance">
            <ArrowUpCircle className="h-6 w-6 text-primary shrink-0" />
            <span>{release.updateModalTitle}</span>
          </DialogTitle>
          <DialogDescription className="text-sm leading-relaxed">
            {release.releaseNotes}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-1">
          {attachedUpdateApk && (
            <div className="rounded-lg border bg-muted/40 p-3 text-xs space-y-1">
              <div className="flex items-center justify-between gap-2 font-medium text-foreground">
                <span className="flex items-center gap-1.5 truncate">
                  <Smartphone className="h-3.5 w-3.5 text-primary shrink-0" />
                  <span className="truncate">{attachedUpdateApk.fileName}</span>
                </span>
                <span className="text-muted-foreground tabular-nums shrink-0">
                  {formatFileSize(attachedUpdateApk.sizeBytes)}
                </span>
              </div>
              <p className="text-muted-foreground leading-relaxed">
                Android package attached. Installing over an existing Stay Nest app will automatically{' '}
                <strong className="text-foreground">Update</strong> it while keeping your login intact.
              </p>
            </div>
          )}

          {isUpdating && downloadProgress > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                <span>Downloading installer package...</span>
                <span>{downloadProgress}%</span>
              </div>
              <Progress value={downloadProgress} className="h-2" />
            </div>
          )}

          {apkDownloadedName && (
            <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs space-y-1.5">
              <p className="font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                {apkDownloadedName} downloaded
              </p>
              <p className="text-muted-foreground leading-relaxed">
                Tap <strong className="text-foreground">Open</strong> in your browser&apos;s download bar or
                Downloads folder. Android will prompt you to <strong className="text-foreground">Update</strong>{' '}
                (if already installed) or <strong className="text-foreground">Install</strong>.
              </p>
            </div>
          )}
        </div>

        <DialogFooter className="flex-col sm:flex-row gap-2">
          {!isMandatoryUpdate && (
            <Button
              type="button"
              variant="outline"
              onClick={handleDismiss}
              disabled={isUpdating}
              className="w-full sm:w-auto"
            >
              {apkDownloadedName ? 'Done' : 'Later'}
            </Button>
          )}
          {isDirectUpdateUrl ? (
            <Button className="w-full sm:flex-1 whitespace-nowrap" asChild>
              <a
                href={normalizedUpdateUrl}
                target="_blank"
                rel="noopener noreferrer"
                download={isDirectUpdateApkUrl ? `StayNestKolkata-v${release.latestVersion}.apk` : undefined}
                onClick={() => {
                  if (isDirectUpdateApkUrl) {
                    setApkDownloadedName(`StayNestKolkata-v${release.latestVersion}.apk`);
                  }
                  persistVersionUpgrade().catch((err) => {
                    console.error('Failed to persist version upgrade on link click:', err);
                  });
                  toast({
                    title: isDirectUpdateApkUrl ? 'Update APK Download Started' : 'Opening Update Link',
                    description: isDirectUpdateApkUrl
                      ? 'Tap Open once downloaded to install or update your existing app.'
                      : `Upgrading you to v${release.latestVersion}.`,
                  });
                  if (!isDirectUpdateApkUrl && !isPreviewMode) {
                    setOpen(false);
                  }
                }}
              >
                <Download className="mr-2 h-4 w-4" />
                {release.updateButtonText}
              </a>
            </Button>
          ) : (
            <Button
              type="button"
              onClick={handleUpdateClick}
              disabled={isUpdating}
              className="w-full sm:flex-1 whitespace-nowrap"
            >
              {isUpdating ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : release.updateApk ? (
                <Download className="mr-2 h-4 w-4" />
              ) : (
                <RefreshCw className="mr-2 h-4 w-4" />
              )}
              {release.updateButtonText}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
