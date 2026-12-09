'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  CheckCircle2,
  ExternalLink,
  Film,
  Link2,
  Loader2,
  Pencil,
  Play,
  Plus,
  Save,
  Shuffle,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { useFirestore, useUser } from '@/firebase';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { PrelaunchAdPlayer } from '@/components/prelaunch-ad-player';
import {
  adItemToPlayerConfig,
  AdVideoAttachment,
  DEFAULT_PRELAUNCH_AD_CONFIG,
  deleteAdVideoChunks,
  formatVideoBytes,
  getPlayableActiveAds,
  isAdItemPlayable,
  MAX_AD_VIDEO_BYTES,
  normalizeAdConfig,
  parseAdVideoUrl,
  pickRandomMixedAd,
  PrelaunchAdConfig,
  PrelaunchAdItem,
  sanitizeAdUrl,
  uploadAdVideoFile,
  validateAdVideoFile,
} from '@/lib/ad-media';

interface AdDraft {
  id: string | null;
  enabled: boolean;
  sourceType: 'url' | 'upload';
  videoUrl: string;
  videoAttachment: AdVideoAttachment | null;
  adLink: string;
  brandName: string;
  headline: string;
  ctaText: string;
  skipAfterSeconds: number;
}

const EMPTY_AD_DRAFT: AdDraft = {
  id: null,
  enabled: true,
  sourceType: 'url',
  videoUrl: '',
  videoAttachment: null,
  adLink: '',
  brandName: DEFAULT_PRELAUNCH_AD_CONFIG.brandName,
  headline: '',
  ctaText: DEFAULT_PRELAUNCH_AD_CONFIG.ctaText,
  skipAfterSeconds: DEFAULT_PRELAUNCH_AD_CONFIG.skipAfterSeconds,
};

export function AdminAdManager() {
  const firestore = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastPreviewIdRef = useRef<string | null>(null);

  const [loadingConfig, setLoadingConfig] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [previewConfig, setPreviewConfig] = useState<PrelaunchAdConfig | null>(null);

  // Global mixed playback settings
  const [enabled, setEnabled] = useState(DEFAULT_PRELAUNCH_AD_CONFIG.enabled);
  const [frequency, setFrequency] = useState<'session' | 'always'>('session');
  const [ads, setAds] = useState<PrelaunchAdItem[]>([]);

  // Active create / edit draft form
  const [draft, setDraft] = useState<AdDraft>(EMPTY_AD_DRAFT);

  // Load saved Ad Management configuration from Firestore (migrating legacy single-ad configs automatically)
  useEffect(() => {
    if (!firestore) return;
    let cancelled = false;

    const load = async () => {
      try {
        const snap = await getDoc(doc(firestore, 'app_settings', 'ad_config'));
        if (!cancelled && snap.exists()) {
          const normalized = normalizeAdConfig(snap.data() as Partial<PrelaunchAdConfig>);
          setEnabled(normalized.enabled);
          setFrequency(normalized.frequency);
          setAds(normalized.ads);
        }
      } catch (err) {
        console.warn('Could not load ad_config:', err);
      } finally {
        if (!cancelled) setLoadingConfig(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [firestore]);

  const parsedUrlInfo = useMemo(() => parseAdVideoUrl(draft.videoUrl), [draft.videoUrl]);
  const activePlayableAds = useMemo(() => getPlayableActiveAds(ads), [ads]);

  const draftHasPlayableSource =
    draft.sourceType === 'upload'
      ? Boolean(draft.videoAttachment?.videoId)
      : parsedUrlInfo.kind !== 'none';

  const persistAdPool = async (
    nextAds: PrelaunchAdItem[],
    nextEnabled: boolean,
    nextFrequency: 'session' | 'always',
    successTitle: string,
    successDesc: string
  ) => {
    if (!firestore) return false;
    setSaving(true);
    try {
      const primary = getPlayableActiveAds(nextAds)[0] || nextAds[0] || null;
      await setDoc(
        doc(firestore, 'app_settings', 'ad_config'),
        {
          enabled: nextEnabled,
          frequency: nextFrequency,
          mixMode: 'random',
          ads: nextAds,
          // Keep legacy top-level fields synced to the first active ad for backward compatibility
          sourceType: primary?.sourceType || 'url',
          videoUrl: primary?.videoUrl || '',
          videoAttachment: primary?.videoAttachment || null,
          adLink: primary?.adLink || '',
          brandName: primary?.brandName || 'Stay Nest Partner',
          headline: primary?.headline || 'Featured Offer',
          ctaText: primary?.ctaText || 'Visit Offer',
          skipAfterSeconds: primary?.skipAfterSeconds ?? 5,
          updatedAt: serverTimestamp(),
          updatedBy: user?.profile?.email || user?.email || 'developer',
        },
        { merge: true }
      );

      setAds(nextAds);
      setEnabled(nextEnabled);
      setFrequency(nextFrequency);

      toast({
        title: successTitle,
        description: successDesc,
      });
      return true;
    } catch (err: any) {
      console.error('Failed to save ad_config:', err);
      toast({
        variant: 'destructive',
        title: 'Save Failed',
        description: err?.message || 'Could not save ad settings. Check your developer permissions.',
      });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleGlobalToggle = async (nextEnabled: boolean) => {
    if (nextEnabled && activePlayableAds.length === 0) {
      toast({
        variant: 'destructive',
        title: 'Add at Least One Active Ad First',
        description: 'Create and enable at least one video ad in the pool below before turning ads ON.',
      });
      return;
    }
    await persistAdPool(
      ads,
      nextEnabled,
      frequency,
      nextEnabled ? 'Mixed Pre-Launch Ads Active!' : 'Pre-Launch Ads Paused',
      nextEnabled
        ? `${activePlayableAds.length} active ad${activePlayableAds.length === 1 ? '' : 's'} will play randomly in mixed rotation.`
        : 'All pre-launch video ads are temporarily turned off.'
    );
  };

  const handleFrequencyChange = async (nextFrequency: 'session' | 'always') => {
    setFrequency(nextFrequency);
    await persistAdPool(
      ads,
      enabled,
      nextFrequency,
      'Ad Frequency Updated',
      nextFrequency === 'always'
        ? 'A random mixed ad will play every time the website opens.'
        : 'A random mixed ad will play once per browser session.'
    );
  };

  const handleVideoFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !firestore) return;

    const check = validateAdVideoFile(file);
    if (!check.valid) {
      toast({
        variant: 'destructive',
        title: 'Invalid Ad Video File',
        description: check.error,
      });
      return;
    }

    const previousAttachment = draft.videoAttachment;
    setUploading(true);
    setUploadProgress(0);

    try {
      const uploaded = await uploadAdVideoFile(firestore, file, (pct) => {
        setUploadProgress(pct);
      });
      setDraft((prev) => ({
        ...prev,
        sourceType: 'upload',
        videoAttachment: uploaded,
      }));

      // Only delete previous uploaded chunks if it isn't referenced by another saved ad
      if (
        previousAttachment?.videoId &&
        previousAttachment.videoId !== uploaded.videoId &&
        !ads.some((a) => a.id !== draft.id && a.videoAttachment?.videoId === previousAttachment.videoId)
      ) {
        void deleteAdVideoChunks(firestore, previousAttachment);
      }

      toast({
        title: 'Ad Video Uploaded!',
        description: `${uploaded.fileName} (${formatVideoBytes(uploaded.fileSize)}) is ready. Click ${
          draft.id ? 'Update Ad' : 'Add Ad to Mix'
        } to save.`,
      });
    } catch (err: any) {
      console.error('Failed to upload ad video:', err);
      toast({
        variant: 'destructive',
        title: 'Video Upload Failed',
        description: err?.message || 'Could not upload the selected ad video.',
      });
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveDraftUploadedVideo = async () => {
    if (!firestore || !draft.videoAttachment) return;
    const toDelete = draft.videoAttachment;
    setDraft((prev) => ({ ...prev, videoAttachment: null }));
    if (!ads.some((a) => a.videoAttachment?.videoId === toDelete.videoId)) {
      await deleteAdVideoChunks(firestore, toDelete).catch(() => undefined);
    }
  };

  const handleSaveAdItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firestore) return;

    const cleanVideoUrl = sanitizeAdUrl(draft.videoUrl);
    const cleanAdLink = sanitizeAdUrl(draft.adLink);

    if (draft.adLink.trim() && !cleanAdLink) {
      toast({
        variant: 'destructive',
        title: 'Invalid Ad Redirect Link',
        description: 'Enter a valid https:// URL or internal path starting with /.',
      });
      return;
    }

    if (draft.sourceType === 'url' && parseAdVideoUrl(cleanVideoUrl).kind === 'none') {
      toast({
        variant: 'destructive',
        title: 'Valid Ad Video Link Required',
        description: 'Paste a direct MP4/WebM video URL or YouTube link.',
      });
      return;
    }

    if (draft.sourceType === 'upload' && !draft.videoAttachment?.videoId) {
      toast({
        variant: 'destructive',
        title: 'Upload an Ad Video First',
        description: 'Upload a video file from your device or switch to Video Link mode.',
      });
      return;
    }

    const isEditing = Boolean(draft.id);
    const existingItem = isEditing ? ads.find((a) => a.id === draft.id) : null;
    const itemId =
      draft.id || `ad_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const newItem: PrelaunchAdItem = {
      id: itemId,
      enabled: draft.enabled,
      sourceType: draft.sourceType,
      videoUrl: draft.sourceType === 'url' ? cleanVideoUrl : '',
      videoAttachment: draft.sourceType === 'upload' ? draft.videoAttachment : null,
      adLink: cleanAdLink,
      brandName: draft.brandName.trim() || 'Stay Nest Partner',
      headline: draft.headline.trim() || 'Featured Offer',
      ctaText: draft.ctaText.trim() || 'Visit Offer',
      skipAfterSeconds: draft.skipAfterSeconds,
      createdAt: existingItem?.createdAt || Date.now(),
    };

    const nextAds = isEditing
      ? ads.map((a) => (a.id === itemId ? newItem : a))
      : [newItem, ...ads];

    // If developer is adding their first ad while global toggle is off, keep current global toggle unless they flip it,
    // or auto-enable if they had 0 ads before so it's immediately ready
    const nextEnabled = ads.length === 0 ? true : enabled;

    const ok = await persistAdPool(
      nextAds,
      nextEnabled,
      frequency,
      isEditing ? 'Ad Updated in Mix Pool!' : 'New Ad Added to Mix Pool!',
      `${getPlayableActiveAds(nextAds).length} active ad${
        getPlayableActiveAds(nextAds).length === 1 ? '' : 's'
      } will now play in random mixed order.`
    );

    if (ok) {
      setDraft(EMPTY_AD_DRAFT);
    }
  };

  const handleToggleSingleAd = async (adId: string, nextItemEnabled: boolean) => {
    const nextAds = ads.map((a) => (a.id === adId ? { ...a, enabled: nextItemEnabled } : a));
    await persistAdPool(
      nextAds,
      enabled,
      frequency,
      nextItemEnabled ? 'Ad Activated in Mix' : 'Ad Paused',
      `${getPlayableActiveAds(nextAds).length} active ad${
        getPlayableActiveAds(nextAds).length === 1 ? '' : 's'
      } remaining in random rotation.`
    );
  };

  const handleEditSingleAd = (item: PrelaunchAdItem) => {
    setDraft({
      id: item.id,
      enabled: item.enabled,
      sourceType: item.sourceType,
      videoUrl: item.videoUrl || '',
      videoAttachment: item.videoAttachment || null,
      adLink: item.adLink || '',
      brandName: item.brandName || 'Stay Nest Partner',
      headline: item.headline || '',
      ctaText: item.ctaText || 'Visit Offer',
      skipAfterSeconds: item.skipAfterSeconds ?? 5,
    });
  };

  const handleDeleteSingleAd = async (item: PrelaunchAdItem) => {
    if (!firestore) return;
    const nextAds = ads.filter((a) => a.id !== item.id);
    const nextEnabled = getPlayableActiveAds(nextAds).length === 0 ? false : enabled;

    const ok = await persistAdPool(
      nextAds,
      nextEnabled,
      frequency,
      'Ad Deleted',
      `"${item.headline || item.brandName}" was removed from the ad pool.`
    );

    if (ok) {
      if (draft.id === item.id) {
        setDraft(EMPTY_AD_DRAFT);
      }
      if (item.videoAttachment?.videoId) {
        void deleteAdVideoChunks(firestore, item.videoAttachment);
      }
    }
  };

  const handlePreviewSingleAd = (item: PrelaunchAdItem) => {
    if (!isAdItemPlayable(item)) {
      toast({
        variant: 'destructive',
        title: 'Cannot Preview Ad',
        description: 'This ad does not have a valid playable video source.',
      });
      return;
    }
    setPreviewConfig(adItemToPlayerConfig(item, frequency));
  };

  const handlePreviewRandomMix = () => {
    const picked = pickRandomMixedAd(ads, lastPreviewIdRef.current);
    if (!picked) {
      toast({
        variant: 'destructive',
        title: 'No Active Ads in Pool',
        description: 'Add and activate at least one ad first to preview the random mix.',
      });
      return;
    }
    lastPreviewIdRef.current = picked.id;
    setPreviewConfig(adItemToPlayerConfig(picked, frequency));
  };

  const handlePreviewDraft = () => {
    if (!draftHasPlayableSource) {
      toast({
        variant: 'destructive',
        title: 'Add a Video First',
        description: 'Paste a video URL or upload a video from your device to preview.',
      });
      return;
    }
    setPreviewConfig({
      enabled: true,
      sourceType: draft.sourceType,
      videoUrl: sanitizeAdUrl(draft.videoUrl),
      videoAttachment: draft.videoAttachment,
      adLink: sanitizeAdUrl(draft.adLink),
      brandName: draft.brandName.trim() || 'Sponsored',
      headline: draft.headline.trim() || 'Featured Offer',
      ctaText: draft.ctaText.trim() || 'Visit Offer',
      skipAfterSeconds: draft.skipAfterSeconds,
      frequency,
    });
  };

  return (
    <>
      <div className="mt-6 space-y-6">
        {/* Global Mixed Ad Rotation Header Card */}
        <Card className="border-amber-500/35 bg-card shadow-sm">
          <CardHeader className="pb-4 border-b border-border/60">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-500">
                  <Film className="h-5 w-5" />
                </div>
                <div>
                  <CardTitle className="font-headline text-xl flex flex-wrap items-center gap-2">
                    <span>Multi-Ad Mixed Pre-Launch Manager</span>
                    <Badge variant="secondary" className="bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30">
                      <Shuffle className="mr-1 h-3 w-3" />
                      Random Mix Rotation
                    </Badge>
                  </CardTitle>
                  <CardDescription className="mt-1">
                    Add as many video ads as you like. Every time a visitor opens the app, a random active ad from your pool plays automatically without repeating the same fixed ad.
                  </CardDescription>
                </div>
              </div>

              <div className="flex items-center gap-3 rounded-lg border bg-background px-3.5 py-2 shrink-0">
                <Switch
                  id="prelaunch-ad-enabled"
                  checked={enabled}
                  onCheckedChange={handleGlobalToggle}
                  disabled={loadingConfig || saving}
                />
                <Label
                  htmlFor="prelaunch-ad-enabled"
                  className="cursor-pointer text-xs font-semibold whitespace-nowrap"
                >
                  {enabled ? 'Mixed Ads Active' : 'Ads Paused'}
                </Label>
              </div>
            </div>
          </CardHeader>

          <CardContent className="pt-5">
            {loadingConfig ? (
              <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading ad pool...
              </div>
            ) : (
              <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div className="space-y-1.5 flex-1 max-w-md">
                  <Label className="text-xs font-semibold">Global Ad Display Frequency</Label>
                  <Select
                    value={frequency}
                    onValueChange={(v) =>
                      handleFrequencyChange(v === 'always' ? 'always' : 'session')
                    }
                    disabled={saving}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="session">
                        Once per browser session (Recommended)
                      </SelectItem>
                      <SelectItem value="always">
                        Every time the website opens / reloads
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <Badge variant="outline" className="h-9 px-3 text-xs font-semibold">
                    {activePlayableAds.length} Active / {ads.length} Total Ads
                  </Badge>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handlePreviewRandomMix}
                    disabled={activePlayableAds.length === 0}
                  >
                    <Shuffle className="mr-2 h-4 w-4 text-amber-500" />
                    Test Random Mix
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Ad Pool List */}
        <Card className="border-border shadow-sm">
          <CardHeader className="pb-3 border-b border-border/60">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="font-headline text-lg">
                  Your Ad Pool ({ads.length})
                </CardTitle>
                <CardDescription>
                  All active ads below rotate randomly in a mixed shuffle for every visitor.
                </CardDescription>
              </div>
              {draft.id && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setDraft(EMPTY_AD_DRAFT)}
                >
                  <Plus className="mr-1.5 h-4 w-4" />
                  New Ad
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="pt-4">
            {ads.length === 0 ? (
              <div className="rounded-lg border border-dashed bg-muted/20 px-4 py-8 text-center">
                <Film className="mx-auto mb-2 h-7 w-7 text-amber-500" />
                <p className="text-sm font-semibold">No Ads Added Yet</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Use the form below to add your first video ad, then add more to play them in a mixed random rotation.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {ads.map((item, idx) => {
                  const sourceLabel =
                    item.sourceType === 'upload'
                      ? `Upload · ${item.videoAttachment?.fileName || 'Video'}`
                      : parseAdVideoUrl(item.videoUrl).kind === 'youtube'
                      ? 'YouTube Link'
                      : 'Direct Video Link';
                  const isEditingThis = draft.id === item.id;

                  return (
                    <div
                      key={item.id}
                      className={`flex flex-col justify-between gap-3 rounded-xl border p-4 transition-all ${
                        isEditingThis
                          ? 'border-amber-500 bg-amber-500/5 ring-1 ring-amber-500/40'
                          : item.enabled
                          ? 'border-border bg-card'
                          : 'border-border/60 bg-muted/30 opacity-75'
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[11px] font-bold text-amber-500">
                                Ad #{idx + 1}
                              </span>
                              <Badge
                                variant={item.enabled ? 'default' : 'secondary'}
                                className="text-[10px] px-1.5 py-0"
                              >
                                {item.enabled ? 'In Mix' : 'Paused'}
                              </Badge>
                              <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                                {sourceLabel}
                              </Badge>
                            </div>
                            <h3 className="mt-1 truncate text-sm font-bold text-foreground">
                              {item.headline || 'Featured Offer'}
                            </h3>
                            <p className="truncate text-xs text-muted-foreground">
                              {item.brandName} · Skip after {item.skipAfterSeconds}s
                            </p>
                          </div>

                          <Switch
                            checked={item.enabled}
                            onCheckedChange={(checked) =>
                              handleToggleSingleAd(item.id, checked)
                            }
                            disabled={saving}
                            aria-label={`Toggle ${item.headline || item.brandName} active in mix`}
                          />
                        </div>

                        {item.adLink && (
                          <p className="flex items-center gap-1 truncate text-[11px] text-muted-foreground">
                            <ExternalLink className="h-3 w-3 shrink-0 text-amber-500" />
                            <span className="truncate">{item.adLink}</span>
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 border-t border-border/50 pt-3">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => handlePreviewSingleAd(item)}
                        >
                          <Play className="mr-1.5 h-3.5 w-3.5 text-amber-500" />
                          Preview
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => handleEditSingleAd(item)}
                        >
                          <Pencil className="mr-1.5 h-3.5 w-3.5" />
                          Edit
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={saving}
                          onClick={() => handleDeleteSingleAd(item)}
                          className="ml-auto text-muted-foreground hover:text-destructive"
                          aria-label={`Delete ${item.headline || item.brandName}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Add / Edit Ad Form */}
        <Card className="border-amber-500/35 bg-card shadow-sm">
          <CardHeader className="pb-4 border-b border-border/60">
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle className="font-headline text-lg">
                  {draft.id ? 'Edit Selected Ad' : 'Add New Ad to Mixed Rotation'}
                </CardTitle>
                <CardDescription>
                  Upload a video from your device or paste a direct MP4 / YouTube link.
                </CardDescription>
              </div>
              {draft.id && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setDraft(EMPTY_AD_DRAFT)}
                >
                  <X className="mr-1 h-4 w-4" />
                  Cancel Edit
                </Button>
              )}
            </div>
          </CardHeader>

          <CardContent className="pt-6">
            <form onSubmit={handleSaveAdItem} className="space-y-6">
              {/* Video Source Selector */}
              <div className="space-y-3 rounded-lg border bg-muted/20 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label className="text-xs font-semibold text-foreground">
                    1. Choose Ad Video Source
                  </Label>
                  <div className="flex items-center gap-1 rounded-md bg-muted p-1">
                    <button
                      type="button"
                      onClick={() => setDraft((prev) => ({ ...prev, sourceType: 'url' }))}
                      className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                        draft.sourceType === 'url'
                          ? 'bg-background text-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <Link2 className="h-3.5 w-3.5 text-amber-500" />
                      Video Link
                    </button>
                    <button
                      type="button"
                      onClick={() => setDraft((prev) => ({ ...prev, sourceType: 'upload' }))}
                      className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                        draft.sourceType === 'upload'
                          ? 'bg-background text-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <Upload className="h-3.5 w-3.5 text-amber-500" />
                      Upload from Device
                    </button>
                  </div>
                </div>

                {draft.sourceType === 'url' ? (
                  <div className="space-y-1.5 pt-1">
                    <Label htmlFor="ad-video-url" className="text-xs text-muted-foreground">
                      Direct Video URL (.mp4, .webm, .mov) or YouTube Link
                    </Label>
                    <Input
                      id="ad-video-url"
                      type="url"
                      value={draft.videoUrl}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, videoUrl: e.target.value }))
                      }
                      placeholder="https://example.com/promo-ad.mp4 or https://youtu.be/..."
                      maxLength={600}
                    />
                    {draft.videoUrl.trim() && (
                      <p className="text-[11px] text-muted-foreground">
                        {parsedUrlInfo.kind === 'youtube'
                          ? 'Detected: YouTube Video Embed'
                          : parsedUrlInfo.kind === 'direct'
                          ? 'Detected: Direct HTML5 Video Stream'
                          : 'Please enter a valid https:// video link.'}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3 pt-1">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="video/mp4,video/webm,video/quicktime,video/ogg,.mp4,.webm,.mov,.m4v,.ogv"
                      onChange={handleVideoFileSelected}
                      className="hidden"
                    />

                    {draft.videoAttachment ? (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-foreground">
                              {draft.videoAttachment.fileName}
                            </p>
                            <p className="text-[11px] text-muted-foreground tabular-nums">
                              {formatVideoBytes(draft.videoAttachment.fileSize)} · Stored securely ({draft.videoAttachment.totalChunks} chunk{draft.videoAttachment.totalChunks === 1 ? '' : 's'})
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={uploading}
                            onClick={() => fileInputRef.current?.click()}
                          >
                            <Upload className="mr-1.5 h-3.5 w-3.5" />
                            Replace
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={uploading}
                            onClick={handleRemoveDraftUploadedVideo}
                            className="text-muted-foreground hover:text-destructive"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={() => fileInputRef.current?.click()}
                        className="flex w-full flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-border bg-background/60 px-4 py-7 text-center transition hover:border-amber-500/60 hover:bg-amber-500/5 disabled:opacity-60"
                      >
                        <Video className="h-7 w-7 text-amber-500" />
                        <div className="space-y-0.5">
                          <p className="text-xs font-semibold text-foreground">
                            Click to choose an Ad Video from your device
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            MP4, WebM, MOV or OGG · Up to {formatVideoBytes(MAX_AD_VIDEO_BYTES)}
                          </p>
                        </div>
                      </button>
                    )}

                    {uploading && (
                      <div className="space-y-1.5 rounded-md border bg-background p-3">
                        <div className="flex items-center justify-between text-xs">
                          <span className="flex items-center gap-1.5 font-medium">
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-500" />
                            Uploading ad video...
                          </span>
                          <span className="font-mono tabular-nums">{uploadProgress}%</span>
                        </div>
                        <progress
                          value={uploadProgress}
                          max={100}
                          className="h-1.5 w-full overflow-hidden rounded-full bg-muted [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-amber-500 [&::-moz-progress-bar]:bg-amber-500"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Ad Click Redirect Link */}
              <div className="space-y-1.5">
                <Label htmlFor="ad-redirect-link" className="text-xs font-semibold flex items-center gap-1.5">
                  <ExternalLink className="h-3.5 w-3.5 text-amber-500" />
                  2. Ad Click Redirect Link
                </Label>
                <Input
                  id="ad-redirect-link"
                  value={draft.adLink}
                  onChange={(e) => setDraft((prev) => ({ ...prev, adLink: e.target.value }))}
                  placeholder="https://your-sponsor-website.com/offer or /pricing"
                  maxLength={500}
                />
              </div>

              {/* Ad Presentation & Timing Controls */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1.5">
                  <Label htmlFor="ad-brand-name" className="text-xs">
                    Sponsor / Brand Name
                  </Label>
                  <Input
                    id="ad-brand-name"
                    value={draft.brandName}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, brandName: e.target.value }))
                    }
                    placeholder="e.g. Stay Nest Partner"
                    maxLength={60}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="ad-headline" className="text-xs">
                    Ad Headline
                  </Label>
                  <Input
                    id="ad-headline"
                    value={draft.headline}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, headline: e.target.value }))
                    }
                    placeholder="e.g. Exclusive Student Discount"
                    maxLength={100}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="ad-cta-text" className="text-xs">
                    Action Button Label
                  </Label>
                  <Input
                    id="ad-cta-text"
                    value={draft.ctaText}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, ctaText: e.target.value }))
                    }
                    placeholder="e.g. Visit Offer"
                    maxLength={40}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">Skip Ad Delay</Label>
                  <Select
                    value={String(draft.skipAfterSeconds)}
                    onValueChange={(v) =>
                      setDraft((prev) => ({ ...prev, skipAfterSeconds: Number(v) }))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="0">0 seconds (Immediate Skip)</SelectItem>
                      <SelectItem value="3">3 seconds</SelectItem>
                      <SelectItem value="5">5 seconds (Standard)</SelectItem>
                      <SelectItem value="8">8 seconds</SelectItem>
                      <SelectItem value="10">10 seconds</SelectItem>
                      <SelectItem value="15">15 seconds</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                <Switch
                  id="draft-ad-active"
                  checked={draft.enabled}
                  onCheckedChange={(checked) =>
                    setDraft((prev) => ({ ...prev, enabled: checked }))
                  }
                />
                <Label htmlFor="draft-ad-active" className="text-xs font-medium cursor-pointer">
                  Include this ad immediately in the mixed random rotation
                </Label>
              </div>

              {/* Footer Actions */}
              <div className="flex flex-col gap-2.5 pt-2 sm:flex-row sm:items-center sm:justify-between border-t border-border/60">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handlePreviewDraft}
                  disabled={uploading || !draftHasPlayableSource}
                >
                  <Play className="mr-2 h-4 w-4 text-amber-500" />
                  Preview Draft Ad
                </Button>

                <Button type="submit" disabled={saving || uploading}>
                  {saving ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : draft.id ? (
                    <Save className="mr-2 h-4 w-4" />
                  ) : (
                    <Plus className="mr-2 h-4 w-4" />
                  )}
                  {draft.id ? 'Update Ad in Mix' : 'Add Ad to Mix & Save'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>

      {previewConfig && (
        <PrelaunchAdPlayer
          previewConfig={previewConfig}
          onPreviewClose={() => setPreviewConfig(null)}
        />
      )}
    </>
  );
}
