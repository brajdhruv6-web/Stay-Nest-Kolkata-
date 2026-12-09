'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import {
  ArrowUpCircle,
  Download,
  Eye,
  Loader2,
  Package,
  Save,
  Share2,
  Smartphone,
  Apple,
  Trash2,
  Upload,
  ExternalLink,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Progress } from '@/components/ui/progress';
import { useFirestore, useUser } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import { useAppRelease } from '@/hooks/use-app-release';
import { DEFAULT_APP_RELEASE_CONFIG, formatFileSize } from '@/lib/app-version';
import { deleteAppPackageChunks, normalizeExternalUrl, uploadAppPackageFile } from '@/lib/app-packages';
import type { AppPackageAttachment, AppReleaseConfig } from '@/lib/types';

function bumpMinorVersion(ver: string): string {
  const parts = ver
    .trim()
    .replace(/^v/i, '')
    .split('.')
    .map((p) => parseInt(p, 10) || 0);
  const major = parts[0] ?? 2;
  const minor = (parts[1] ?? 0) + 1;
  return `${major}.${minor}`;
}

function bumpMajorVersion(ver: string): string {
  const parts = ver
    .trim()
    .replace(/^v/i, '')
    .split('.')
    .map((p) => parseInt(p, 10) || 0);
  const major = (parts[0] ?? 2) + 1;
  return `${major}.0`;
}

export function AdminReleaseManager() {
  const firestore = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();
  const { release } = useAppRelease();

  const [form, setForm] = useState<AppReleaseConfig>(DEFAULT_APP_RELEASE_CONFIG);
  const [isSaving, setIsSaving] = useState(false);
  const [uploadingSlot, setUploadingSlot] = useState<'android' | 'ios' | 'update' | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);

  const androidFileInputRef = useRef<HTMLInputElement>(null);
  const iosFileInputRef = useRef<HTMLInputElement>(null);
  const updateFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setForm(release);
  }, [release]);

  const updateField = <K extends keyof AppReleaseConfig>(key: K, value: AppReleaseConfig[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!firestore) return;

    const latestVersion = form.latestVersion.trim() || '2.0';
    const minSupportedVersion = form.minSupportedVersion.trim() || latestVersion;

    setIsSaving(true);
    try {
      await setDoc(
        doc(firestore, 'app_settings', 'release'),
        {
          latestVersion,
          minSupportedVersion,
          forceUpdate: Boolean(form.forceUpdate),
          releaseNotes: form.releaseNotes.trim(),
          androidDownloadText: form.androidDownloadText.trim() || DEFAULT_APP_RELEASE_CONFIG.androidDownloadText,
          androidDownloadUrl: normalizeExternalUrl(form.androidDownloadUrl),
          androidApk: form.androidApk ?? null,
          iosDownloadText: form.iosDownloadText.trim() || DEFAULT_APP_RELEASE_CONFIG.iosDownloadText,
          iosDownloadUrl: normalizeExternalUrl(form.iosDownloadUrl),
          iosIpa: form.iosIpa ?? null,
          shareButtonText: form.shareButtonText.trim() || DEFAULT_APP_RELEASE_CONFIG.shareButtonText,
          shareUrl: normalizeExternalUrl(form.shareUrl),
          shareMessage: form.shareMessage.trim() || DEFAULT_APP_RELEASE_CONFIG.shareMessage,
          updateModalTitle: form.updateModalTitle.trim() || `Update Available — Stay Nest v${latestVersion}`,
          updateButtonText: form.updateButtonText.trim() || `Update Now to v${latestVersion}`,
          updateButtonUrl: normalizeExternalUrl(form.updateButtonUrl),
          updateApk: form.updateApk ?? null,
          updatedAt: serverTimestamp(),
          updatedBy: user?.profile?.email || user?.email || 'developer',
        },
        { merge: true }
      );

      toast({
        title: `Release v${latestVersion} Saved`,
        description: 'Download buttons, Share links, and Update popup settings are now live for all users.',
      });
    } catch (err: any) {
      console.error('Failed to save app release config:', err);
      toast({
        variant: 'destructive',
        title: 'Save Failed',
        description: err?.message || 'Could not save release settings. Check developer permissions.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handlePackageUpload = async (
    slot: 'android' | 'ios' | 'update',
    file: File | undefined
  ) => {
    if (!file || !firestore) return;

    setUploadingSlot(slot);
    setUploadProgress(0);
    try {
      const existingAttachment =
        slot === 'android' ? form.androidApk : slot === 'ios' ? form.iosIpa : form.updateApk;

      const uploaded: AppPackageAttachment = await uploadAppPackageFile(
        firestore,
        file,
        slot,
        (pct) => setUploadProgress(pct)
      );

      const fieldKey =
        slot === 'android' ? 'androidApk' : slot === 'ios' ? 'iosIpa' : 'updateApk';

      const nextForm = { ...form, [fieldKey]: uploaded };
      setForm(nextForm);

      // Persist immediately to app_settings/release so the uploaded chunks are referenced right away
      await setDoc(
        doc(firestore, 'app_settings', 'release'),
        {
          [fieldKey]: uploaded,
          updatedAt: serverTimestamp(),
          updatedBy: user?.profile?.email || user?.email || 'developer',
        },
        { merge: true }
      );

      // Clean up superseded package chunks in background
      if (existingAttachment) {
        deleteAppPackageChunks(firestore, existingAttachment).catch((err) => {
          console.error('Failed to clean up previous package chunks:', err);
        });
      }

      toast({
        title: `${file.name} Attached`,
        description: `Uploaded (${formatFileSize(file.size)}) and published live for instant download.`,
      });
    } catch (err: any) {
      console.error(`Failed to upload ${slot} package:`, err);
      toast({
        variant: 'destructive',
        title: 'Package Upload Failed',
        description: err?.message || 'Could not attach file.',
      });
    } finally {
      setUploadingSlot(null);
      setUploadProgress(0);
      if (androidFileInputRef.current) androidFileInputRef.current.value = '';
      if (iosFileInputRef.current) iosFileInputRef.current.value = '';
      if (updateFileInputRef.current) updateFileInputRef.current.value = '';
    }
  };

  const handleRemoveAttachment = async (slot: 'android' | 'ios' | 'update') => {
    if (!firestore) return;
    const fieldKey =
      slot === 'android' ? 'androidApk' : slot === 'ios' ? 'iosIpa' : 'updateApk';
    const existing = form[fieldKey];
    if (!existing) return;

    try {
      setForm((prev) => ({ ...prev, [fieldKey]: null }));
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
        description: `${existing.fileName} has been removed. Users will use the configured link instead.`,
      });
    } catch (err: any) {
      console.error('Failed to remove package attachment:', err);
      toast({
        variant: 'destructive',
        title: 'Remove Failed',
        description: err?.message || 'Could not remove attached file.',
      });
    }
  };

  return (
    <Card className="mt-6 border-primary/25 shadow-md">
      <CardHeader className="pb-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/15 text-primary shrink-0">
              <ArrowUpCircle className="h-5 w-5" />
            </div>
            <div>
              <CardTitle className="font-headline text-xl">
                App Version, Update Prompt &amp; Download Manager
              </CardTitle>
              <CardDescription>
                Control live version (currently v{form.latestVersion}), v1.x Update popup, Download/Share
                button labels &amp; links, and attach Android APK or iOS IPA installers.
              </CardDescription>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => window.dispatchEvent(new Event('staynest:preview-update-modal'))}
            >
              <Eye className="mr-1.5 h-4 w-4" />
              Preview v1.0 Update Popup
            </Button>
            <Button type="button" variant="ghost" size="sm" asChild>
              <Link href="/download">
                <ExternalLink className="mr-1.5 h-4 w-4" />
                View Download Page
              </Link>
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent>
        <form onSubmit={handleSave} className="space-y-6">
          <Tabs defaultValue="version" className="w-full">
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="version">
                <ArrowUpCircle className="mr-2 h-4 w-4" />
                Version &amp; Update Button (v{form.latestVersion})
              </TabsTrigger>
              <TabsTrigger value="download">
                <Download className="mr-2 h-4 w-4" />
                Download &amp; Share Buttons (APK / IPA)
              </TabsTrigger>
            </TabsList>

            {/* TAB 1: Version & Update Prompt */}
            <TabsContent value="version" className="pt-5 space-y-5">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="latest-version">Live App Version</Label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const next = bumpMinorVersion(form.latestVersion);
                          setForm((prev) => ({
                            ...prev,
                            latestVersion: next,
                            updateModalTitle: `Update Available — Stay Nest v${next}`,
                            updateButtonText: `Update Now to v${next}`,
                          }));
                        }}
                        className="text-xs font-medium text-primary hover:underline tabular-nums"
                      >
                        +0.1 Bump
                      </button>
                      <span className="text-xs text-muted-foreground">·</span>
                      <button
                        type="button"
                        onClick={() => {
                          const next = bumpMajorVersion(form.latestVersion);
                          setForm((prev) => ({
                            ...prev,
                            latestVersion: next,
                            updateModalTitle: `Update Available — Stay Nest v${next}`,
                            updateButtonText: `Update Now to v${next}`,
                          }));
                        }}
                        className="text-xs font-medium text-primary hover:underline tabular-nums"
                      >
                        +1.0 Major
                      </button>
                    </div>
                  </div>
                  <Input
                    id="latest-version"
                    value={form.latestVersion}
                    onChange={(e) => updateField('latestVersion', e.target.value)}
                    placeholder="2.0"
                    className="font-mono tabular-nums"
                  />
                  <p className="text-xs text-muted-foreground">
                    Anyone on a lower version (like v1.0) automatically sees the Update popup on open.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="min-version">Minimum Supported Version</Label>
                  <Input
                    id="min-version"
                    value={form.minSupportedVersion}
                    onChange={(e) => updateField('minSupportedVersion', e.target.value)}
                    placeholder="2.0"
                    className="font-mono tabular-nums"
                  />
                  <p className="text-xs text-muted-foreground">
                    Users below this version cannot dismiss the Update popup until they update.
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between gap-4 rounded-lg border bg-muted/30 p-3.5">
                <div className="space-y-0.5">
                  <Label htmlFor="force-update" className="text-sm font-medium">
                    Force Mandatory Update for All Outdated Users
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Hides the &quot;Later&quot; button so v1.0 users must tap Update immediately.
                  </p>
                </div>
                <Switch
                  id="force-update"
                  checked={form.forceUpdate}
                  onCheckedChange={(checked) => updateField('forceUpdate', checked)}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="update-title">Update Popup Heading</Label>
                  <Input
                    id="update-title"
                    value={form.updateModalTitle}
                    onChange={(e) => updateField('updateModalTitle', e.target.value)}
                    placeholder="Update Available — Stay Nest v2.0"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="update-btn-text">Update Button Text</Label>
                  <Input
                    id="update-btn-text"
                    value={form.updateButtonText}
                    onChange={(e) => updateField('updateButtonText', e.target.value)}
                    placeholder="Update Now to v2.0"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="release-notes">What&apos;s New / Release Notes</Label>
                <Textarea
                  id="release-notes"
                  rows={2}
                  value={form.releaseNotes}
                  onChange={(e) => updateField('releaseNotes', e.target.value)}
                  placeholder="Describe the new features and fixes in this version..."
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="update-btn-url">Update Button Link (Optional URL or Hosted .APK)</Label>
                <Input
                  id="update-btn-url"
                  value={form.updateButtonUrl}
                  onChange={(e) => updateField('updateButtonUrl', e.target.value)}
                  placeholder="https://example.com/StayNestKolkata-v2.0.apk (leave empty for web refresh or attached APK)"
                />
              </div>

              {/* Attach Update APK File */}
              <div className="space-y-2 rounded-lg border p-3.5">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-medium flex items-center gap-1.5">
                      <Package className="h-4 w-4 text-primary" />
                      Attach Update APK File (Direct Install / Update on Download)
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Pick an .apk file from your device storage/gallery (up to 35 MB direct upload, or paste an HTTPS link above).
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      id="upload-update-apk-input"
                      ref={updateFileInputRef}
                      type="file"
                      accept="*/*"
                      className="sr-only"
                      disabled={uploadingSlot !== null}
                      onChange={(e) => handlePackageUpload('update', e.target.files?.[0])}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={uploadingSlot !== null}
                      asChild
                    >
                      <label
                        htmlFor="upload-update-apk-input"
                        className={uploadingSlot !== null ? 'pointer-events-none opacity-50 cursor-not-allowed' : 'cursor-pointer'}
                      >
                        {uploadingSlot === 'update' ? (
                          <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                        ) : (
                          <Upload className="mr-1.5 h-4 w-4" />
                        )}
                        {form.updateApk ? 'Replace .APK' : 'Attach .APK'}
                      </label>
                    </Button>
                    {form.updateApk && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        disabled={uploadingSlot !== null}
                        onClick={() => handleRemoveAttachment('update')}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>

                {uploadingSlot === 'update' && (
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
                      <span>Uploading Update APK...</span>
                      <span>{uploadProgress}%</span>
                    </div>
                    <Progress value={uploadProgress} className="h-2" />
                  </div>
                )}

                {form.updateApk && (
                  <div className="flex items-center justify-between text-xs text-muted-foreground pt-1 border-t">
                    <span className="font-medium text-foreground truncate">{form.updateApk.fileName}</span>
                    <span className="tabular-nums shrink-0">{formatFileSize(form.updateApk.sizeBytes)}</span>
                  </div>
                )}
              </div>

              <div className="text-xs text-muted-foreground leading-relaxed border-t pt-3">
                <strong className="text-foreground">How automatic version upgrades work:</strong> Every user&apos;s
                version is tracked via their signed-in profile (<code className="text-foreground">lastAppVersion</code>),
                browser storage, and Android/iOS WebView wrapper (<code className="text-foreground">?appVersion=1.0</code>{' '}
                or <code className="text-foreground">StayNestKolkata/1.0</code> user-agent). Whenever you bump the
                version above and click Save, older users automatically get the Update prompt on next open. Sign
                your Android APKs with the same package ID &amp; keystore so Android natively shows{' '}
                <strong className="text-foreground">Update</strong> instead of a duplicate install.
              </div>
            </TabsContent>

            {/* TAB 2: Download & Share Buttons */}
            <TabsContent value="download" className="pt-5 space-y-6">
              {/* Android Section */}
              <div className="space-y-3">
                <h3 className="text-sm font-semibold flex items-center gap-2 text-foreground">
                  <Smartphone className="h-4 w-4 text-primary" />
                  Android Download Button &amp; APK Attachment
                </h3>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="android-btn-text">Android Button Text</Label>
                    <Input
                      id="android-btn-text"
                      value={form.androidDownloadText}
                      onChange={(e) => updateField('androidDownloadText', e.target.value)}
                      placeholder="Download & Install APK (v2.0)"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="android-btn-url">Android Download Link / External APK URL</Label>
                    <Input
                      id="android-btn-url"
                      value={form.androidDownloadUrl}
                      onChange={(e) => updateField('androidDownloadUrl', e.target.value)}
                      placeholder="https://example.com/StayNestKolkata-v2.0.apk"
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-lg border p-3">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-foreground">
                      {form.androidApk
                        ? `Attached APK: ${form.androidApk.fileName} (${formatFileSize(form.androidApk.sizeBytes)})`
                        : 'No APK file attached directly (using URL above)'}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Pick an .apk from your device files/gallery (up to 35 MB). Downloads with Android Installer support.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <input
                      id="upload-android-apk-input"
                      ref={androidFileInputRef}
                      type="file"
                      accept="*/*"
                      className="sr-only"
                      disabled={uploadingSlot !== null}
                      onChange={(e) => handlePackageUpload('android', e.target.files?.[0])}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={uploadingSlot !== null}
                      asChild
                    >
                      <label
                        htmlFor="upload-android-apk-input"
                        className={uploadingSlot !== null ? 'pointer-events-none opacity-50 cursor-not-allowed' : 'cursor-pointer'}
                      >
                        {uploadingSlot === 'android' ? (
                          <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                        ) : (
                          <Upload className="mr-1.5 h-4 w-4" />
                        )}
                        {form.androidApk ? 'Replace .APK' : 'Upload .APK'}
                      </label>
                    </Button>
                    {form.androidApk && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        disabled={uploadingSlot !== null}
                        onClick={() => handleRemoveAttachment('android')}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>

                {uploadingSlot === 'android' && (
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
                      <span>Uploading Android APK...</span>
                      <span>{uploadProgress}%</span>
                    </div>
                    <Progress value={uploadProgress} className="h-2" />
                  </div>
                )}
              </div>

              {/* iOS Section */}
              <div className="space-y-3 border-t pt-5">
                <h3 className="text-sm font-semibold flex items-center gap-2 text-foreground">
                  <Apple className="h-4 w-4 text-primary" />
                  iOS Download Button &amp; IPA Attachment
                </h3>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="ios-btn-text">iOS Button Text</Label>
                    <Input
                      id="ios-btn-text"
                      value={form.iosDownloadText}
                      onChange={(e) => updateField('iosDownloadText', e.target.value)}
                      placeholder="Install on iOS / Download IPA"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="ios-btn-url">iOS Download Link / Hosted IPA URL</Label>
                    <Input
                      id="ios-btn-url"
                      value={form.iosDownloadUrl}
                      onChange={(e) => updateField('iosDownloadUrl', e.target.value)}
                      placeholder="https://example.com/StayNestKolkata-v2.0.ipa"
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-lg border p-3">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-foreground">
                      {form.iosIpa
                        ? `Attached IPA: ${form.iosIpa.fileName} (${formatFileSize(form.iosIpa.sizeBytes)})`
                        : 'No IPA file attached directly (using iOS URL above)'}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Pick an iOS .ipa file from your device storage/gallery (up to 35 MB) or paste a TestFlight/hosted link.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <input
                      id="upload-ios-ipa-input"
                      ref={iosFileInputRef}
                      type="file"
                      accept="*/*"
                      className="sr-only"
                      disabled={uploadingSlot !== null}
                      onChange={(e) => handlePackageUpload('ios', e.target.files?.[0])}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={uploadingSlot !== null}
                      asChild
                    >
                      <label
                        htmlFor="upload-ios-ipa-input"
                        className={uploadingSlot !== null ? 'pointer-events-none opacity-50 cursor-not-allowed' : 'cursor-pointer'}
                      >
                        {uploadingSlot === 'ios' ? (
                          <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                        ) : (
                          <Upload className="mr-1.5 h-4 w-4" />
                        )}
                        {form.iosIpa ? 'Replace .IPA' : 'Upload .IPA'}
                      </label>
                    </Button>
                    {form.iosIpa && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        disabled={uploadingSlot !== null}
                        onClick={() => handleRemoveAttachment('ios')}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>

                {uploadingSlot === 'ios' && (
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
                      <span>Uploading iOS IPA...</span>
                      <span>{uploadProgress}%</span>
                    </div>
                    <Progress value={uploadProgress} className="h-2" />
                  </div>
                )}
              </div>

              {/* Share Button Section */}
              <div className="space-y-3 border-t pt-5">
                <h3 className="text-sm font-semibold flex items-center gap-2 text-foreground">
                  <Share2 className="h-4 w-4 text-primary" />
                  Share Button Text &amp; Link
                </h3>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="share-btn-text">Share Button Text</Label>
                    <Input
                      id="share-btn-text"
                      value={form.shareButtonText}
                      onChange={(e) => updateField('shareButtonText', e.target.value)}
                      placeholder="Share App"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="share-url">Share Link URL</Label>
                    <Input
                      id="share-url"
                      value={form.shareUrl}
                      onChange={(e) => updateField('shareUrl', e.target.value)}
                      placeholder="Leave blank to share this live website link automatically"
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="share-message">Share Message Text</Label>
                  <Input
                    id="share-message"
                    value={form.shareMessage}
                    onChange={(e) => updateField('shareMessage', e.target.value)}
                    placeholder="Find student rooms, PGs & hotels in Kolkata with Stay Nest Kolkata v2.0!"
                  />
                </div>
              </div>
            </TabsContent>
          </Tabs>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 border-t pt-4">
            <p className="text-xs text-muted-foreground">
              Changes sync in real time to all visitors and update prompts without needing a rebuild.
            </p>
            <Button
              type="submit"
              disabled={isSaving || uploadingSlot !== null}
              className="w-full sm:w-auto whitespace-nowrap"
            >
              {isSaving ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Save className="mr-2 h-4 w-4" />
              )}
              Save Release &amp; Download Settings
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
