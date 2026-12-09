'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  ArrowLeft,
  Coins,
  Link2,
  Loader2,
  Play,
  Plus,
  Save,
  Trash2,
  Tv,
  Upload,
} from 'lucide-react';
import { useFirestore, useUser } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { PremiumPlanBadge } from '@/components/premium-badge';
import { RewardVideoPlayer } from '@/components/reward-video-player';
import { RewardVideoThumbnail } from '@/components/reward-video-thumbnail';
import {
  captureVideoFileThumbnail,
  deleteAdVideoChunks,
  formatVideoBytes,
  primeBrowserAudioPlayback,
  uploadAdVideoFile,
  type AdVideoAttachment,
} from '@/lib/ad-media';
import {
  clampCoinAmount,
  DEFAULT_WATCH_EARN_CONFIG,
  normalizeWatchEarnConfig,
  REDEEMABLE_PLAN_ORDER,
  sanitizeThumbnailUrl,
  type RedeemablePlanName,
  type RewardVideoItem,
  type WatchEarnConfig,
} from '@/lib/watch-earn';

export default function AdminWatchEarnPage() {
  const { user, loading: userLoading } = useUser();
  const router = useRouter();
  const firestore = useFirestore();
  const { toast } = useToast();

  const [config, setConfig] = useState<WatchEarnConfig>(DEFAULT_WATCH_EARN_CONFIG);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [saving, setSaving] = useState(false);
  const [previewVideo, setPreviewVideo] = useState<RewardVideoItem | null>(null);

  // Add new reward video form state
  const [newTitle, setNewTitle] = useState('');
  const [newSponsor, setNewSponsor] = useState('Stay Nest Partner');
  const [newSourceType, setNewSourceType] = useState<'url' | 'upload'>('url');
  const [newVideoUrl, setNewVideoUrl] = useState('');
  const [newThumbnailUrl, setNewThumbnailUrl] = useState('');
  const [newAttachment, setNewAttachment] = useState<AdVideoAttachment | null>(null);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [newRewardCoins, setNewRewardCoins] = useState(25);
  const [newMinSeconds, setNewMinSeconds] = useState(15);
  const [newCtaText, setNewCtaText] = useState('');
  const [newCtaLink, setNewCtaLink] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!userLoading && (!user || user.profile?.role !== 'developer')) {
      router.push('/login');
    }
  }, [user, userLoading, router]);

  useEffect(() => {
    if (!firestore) return;
    let active = true;
    getDoc(doc(firestore, 'app_settings', 'watch_earn_config'))
      .then((snap) => {
        if (!active) return;
        if (snap.exists()) {
          setConfig(normalizeWatchEarnConfig(snap.data() as Partial<WatchEarnConfig>));
        } else {
          setConfig(normalizeWatchEarnConfig(null));
        }
      })
      .catch((err) => {
        console.error('Failed to load watch_earn_config:', err);
      })
      .finally(() => {
        if (active) setLoadingConfig(false);
      });
    return () => {
      active = false;
    };
  }, [firestore]);

  const persistConfig = async (nextConfig: WatchEarnConfig, successMessage: string) => {
    if (!firestore || !user) return;
    setSaving(true);
    try {
      const normalized = normalizeWatchEarnConfig(nextConfig);
      await setDoc(
        doc(firestore, 'app_settings', 'watch_earn_config'),
        {
          ...normalized,
          updatedAt: serverTimestamp(),
          updatedBy: user.profile?.email || user.email || 'developer',
        },
        { merge: true }
      );
      setConfig(normalized);
      toast({ title: 'Saved!', description: successMessage });
    } catch (err: any) {
      console.error('Failed to save watch_earn_config:', err);
      toast({
        variant: 'destructive',
        title: 'Save Failed',
        description: err?.message || 'Could not save Watch & Earn configuration.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handlePlanFieldChange = (
    planName: RedeemablePlanName,
    field: 'coins' | 'durationDays' | 'enabled' | 'tagline',
    value: number | boolean | string
  ) => {
    setConfig((prev) => ({
      ...prev,
      plans: {
        ...prev.plans,
        [planName]: {
          ...prev.plans[planName],
          [field]: value,
        },
      },
    }));
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !firestore) return;
    setUploadingVideo(true);
    setUploadPct(0);
    try {
      const [attachment, capturedThumb] = await Promise.all([
        uploadAdVideoFile(firestore, file, setUploadPct),
        captureVideoFileThumbnail(file),
      ]);
      setNewAttachment(attachment);
      setNewSourceType('upload');
      if (capturedThumb && !newThumbnailUrl.trim()) {
        setNewThumbnailUrl(capturedThumb);
      }
      if (!newTitle.trim()) {
        setNewTitle(file.name.replace(/\.[^.]+$/, ''));
      }
      toast({
        title: 'Video Uploaded',
        description: `${file.name} (${formatVideoBytes(file.size)}) is ready to add.`,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Upload Failed',
        description: err?.message || 'Could not upload video file.',
      });
    } finally {
      setUploadingVideo(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleAddVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) {
      toast({ variant: 'destructive', title: 'Please enter a video title.' });
      return;
    }
    if (newSourceType === 'url' && !newVideoUrl.trim()) {
      toast({ variant: 'destructive', title: 'Please paste a direct MP4 or YouTube video URL.' });
      return;
    }
    if (newSourceType === 'upload' && !newAttachment) {
      toast({ variant: 'destructive', title: 'Please upload a video file first.' });
      return;
    }

    const item: RewardVideoItem = {
      id: `reward_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      title: newTitle.trim(),
      sponsorName: newSponsor.trim() || 'Stay Nest Partner',
      sourceType: newSourceType,
      videoUrl: newSourceType === 'url' ? newVideoUrl.trim() : '',
      thumbnailUrl: sanitizeThumbnailUrl(newThumbnailUrl),
      videoAttachment: newSourceType === 'upload' ? newAttachment : null,
      rewardCoins: clampCoinAmount(newRewardCoins, 25, 1, 5000),
      minWatchSeconds: clampCoinAmount(newMinSeconds, 15, 3, 180),
      enabled: true,
      ctaText: newCtaText.trim(),
      ctaLink: newCtaLink.trim(),
      createdAt: Date.now(),
    };

    const nextConfig: WatchEarnConfig = {
      ...config,
      videos: [item, ...config.videos],
    };

    await persistConfig(nextConfig, `Added "${item.title}" (+${item.rewardCoins} Coins).`);

    setNewTitle('');
    setNewSponsor('Stay Nest Partner');
    setNewVideoUrl('');
    setNewThumbnailUrl('');
    setNewAttachment(null);
    setNewRewardCoins(25);
    setNewMinSeconds(15);
    setNewCtaText('');
    setNewCtaLink('');
  };

  const handleDeleteVideo = async (video: RewardVideoItem) => {
    if (!firestore) return;
    if (video.sourceType === 'upload' && video.videoAttachment) {
      await deleteAdVideoChunks(firestore, video.videoAttachment);
    }
    const nextConfig: WatchEarnConfig = {
      ...config,
      videos: config.videos.filter((v) => v.id !== video.id),
    };
    await persistConfig(nextConfig, `Removed "${video.title}".`);
  };

  const handleToggleVideoEnabled = async (videoId: string, enabled: boolean) => {
    const nextConfig: WatchEarnConfig = {
      ...config,
      videos: config.videos.map((v) => (v.id === videoId ? { ...v, enabled } : v)),
    };
    await persistConfig(nextConfig, enabled ? 'Reward video enabled.' : 'Reward video paused.');
  };

  const handleUpdateVideoNumbers = (
    videoId: string,
    field: 'rewardCoins' | 'minWatchSeconds',
    value: number
  ) => {
    setConfig((prev) => ({
      ...prev,
      videos: prev.videos.map((v) => (v.id === videoId ? { ...v, [field]: value } : v)),
    }));
  };

  if (userLoading || loadingConfig || !user || user.profile?.role !== 'developer') {
    return (
      <div className="container mx-auto flex min-h-[75vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="container mx-auto max-w-6xl px-4 py-10 space-y-8 animate-in fade-in-0 duration-300">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Button asChild variant="ghost" size="sm" className="-ml-2 mb-2 text-muted-foreground">
            <Link href="/admin">
              <ArrowLeft className="mr-1.5 h-4 w-4" />
              Back to Developer Dashboard
            </Link>
          </Button>
          <h1 className="font-headline text-3xl font-bold flex items-center gap-2.5">
            <Tv className="h-7 w-7 text-amber-500" />
            Watch &amp; Earn Rewards Manager
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Control reward videos (played like full-screen ads), daily limits, and coin prices for
            all subscription cards.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href="/admin/manage-coins">
              <Coins className="mr-2 h-4 w-4 text-amber-500" />
              Send / Deduct User Coins
            </Link>
          </Button>
          <Button asChild variant="secondary">
            <Link href="/watch-earn">View Live Page</Link>
          </Button>
        </div>
      </div>

      {/* Section 1: Global Settings & Subscription Card Coin Prices */}
      <Card className="border-amber-500/35">
        <CardHeader>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="font-headline text-xl flex items-center gap-2">
                <Coins className="h-5 w-5 text-amber-500" />
                Subscription Card Coin Prices &amp; Daily Rules
              </CardTitle>
              <CardDescription>
                Edit how many coins users need to redeem each subscription card. Changes apply live.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2.5">
              <Label htmlFor="watch-earn-enabled" className="text-xs font-semibold">
                Watch &amp; Earn Active
              </Label>
              <Switch
                id="watch-earn-enabled"
                checked={config.enabled}
                onCheckedChange={(checked) => setConfig((prev) => ({ ...prev, enabled: checked }))}
              />
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="daily-watch-limit">Daily Rewarded Video Limit (per user)</Label>
              <Input
                id="daily-watch-limit"
                type="number"
                min={1}
                max={100}
                value={config.dailyWatchLimit}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    dailyWatchLimit: clampCoinAmount(e.target.value, 10, 1, 100),
                  }))
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="daily-checkin-coins">Daily Check-In Bonus Coins</Label>
              <Input
                id="daily-checkin-coins"
                type="number"
                min={1}
                max={1000}
                value={config.dailyCheckInCoins}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    dailyCheckInCoins: clampCoinAmount(e.target.value, 15, 1, 1000),
                  }))
                }
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {REDEEMABLE_PLAN_ORDER.map((planName) => {
              const plan = config.plans[planName];
              return (
                <div
                  key={planName}
                  className="rounded-xl border bg-muted/20 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <PremiumPlanBadge planName={planName} size="md" />
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">
                        {plan.enabled ? 'Enabled' : 'Paused'}
                      </span>
                      <Switch
                        checked={plan.enabled}
                        onCheckedChange={(v) => handlePlanFieldChange(planName, 'enabled', v)}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs">Coin Price</Label>
                      <Input
                        type="number"
                        min={1}
                        max={100000}
                        value={plan.coins}
                        onChange={(e) =>
                          handlePlanFieldChange(
                            planName,
                            'coins',
                            clampCoinAmount(e.target.value, plan.coins, 1, 100000)
                          )
                        }
                        className="font-mono font-bold tabular-nums"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Validity (Days)</Label>
                      <Input
                        type="number"
                        min={1}
                        max={365}
                        value={plan.durationDays}
                        onChange={(e) =>
                          handlePlanFieldChange(
                            planName,
                            'durationDays',
                            clampCoinAmount(e.target.value, plan.durationDays, 1, 365)
                          )
                        }
                        className="tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-xs">Card Description</Label>
                    <Input
                      value={plan.tagline}
                      onChange={(e) => handlePlanFieldChange(planName, 'tagline', e.target.value)}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <Button
            type="button"
            disabled={saving}
            onClick={() =>
              persistConfig(config, 'Subscription card coin prices and daily settings updated.')
            }
            className="bg-amber-500 text-neutral-950 font-bold hover:bg-amber-400"
          >
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
            Save Coin Prices &amp; Settings
          </Button>
        </CardContent>
      </Card>

      {/* Section 2: Add Reward Video */}
      <Card>
        <CardHeader>
          <CardTitle className="font-headline text-xl flex items-center gap-2">
            <Plus className="h-5 w-5 text-primary" />
            Add Reward Video (Plays Like an Ad)
          </CardTitle>
          <CardDescription>
            Paste a direct MP4/WebM or YouTube link, or upload a video directly from your device.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleAddVideo} className="space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="vid-title">Video Title</Label>
                <Input
                  id="vid-title"
                  placeholder="e.g., Stay Nest Verified PGs Near Salt Lake"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="vid-sponsor">Sponsor / Brand Name</Label>
                <Input
                  id="vid-sponsor"
                  placeholder="e.g., Stay Nest Kolkata"
                  value={newSponsor}
                  onChange={(e) => setNewSponsor(e.target.value)}
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant={newSourceType === 'url' ? 'default' : 'outline'}
                onClick={() => setNewSourceType('url')}
              >
                <Link2 className="mr-1.5 h-4 w-4" />
                Direct / YouTube URL
              </Button>
              <Button
                type="button"
                size="sm"
                variant={newSourceType === 'upload' ? 'default' : 'outline'}
                onClick={() => setNewSourceType('upload')}
              >
                <Upload className="mr-1.5 h-4 w-4" />
                Upload MP4 / WebM File
              </Button>
            </div>

            {newSourceType === 'url' ? (
              <div className="space-y-1.5">
                <Label htmlFor="vid-url">Video URL (MP4, WebM, or YouTube)</Label>
                <Input
                  id="vid-url"
                  placeholder="https://... or /videos/stay-nest-kolkata-15s-ad.mp4"
                  value={newVideoUrl}
                  onChange={(e) => setNewVideoUrl(e.target.value)}
                />
              </div>
            ) : (
              <div className="space-y-2 rounded-lg border border-dashed p-4">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime,video/ogg"
                  onChange={handleUploadFile}
                  className="text-sm"
                />
                {uploadingVideo && (
                  <p className="text-xs font-medium text-amber-600 tabular-nums">
                    Uploading video chunks... {uploadPct}%
                  </p>
                )}
                {newAttachment && !uploadingVideo && (
                  <p className="text-xs font-semibold text-emerald-600">
                    Uploaded: {newAttachment.fileName} ({formatVideoBytes(newAttachment.fileSize)})
                  </p>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="vid-thumb">
                Custom Thumbnail URL (optional — auto-detected for YouTube, MP4 &amp; uploads)
              </Label>
              <Input
                id="vid-thumb"
                placeholder="https://... or /videos/stay-nest-kolkata-15s-thumb.jpg"
                value={newThumbnailUrl.startsWith('data:image/') ? '' : newThumbnailUrl}
                onChange={(e) => setNewThumbnailUrl(e.target.value)}
              />
              {newThumbnailUrl.startsWith('data:image/') && (
                <p className="text-xs font-medium text-emerald-600">
                  Auto-captured thumbnail frame from uploaded video.
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
              <div className="space-y-1.5">
                <Label htmlFor="vid-coins">Coins Rewarded</Label>
                <Input
                  id="vid-coins"
                  type="number"
                  min={1}
                  max={5000}
                  value={newRewardCoins}
                  onChange={(e) => setNewRewardCoins(clampCoinAmount(e.target.value, 25, 1, 5000))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="vid-seconds">Watch Duration (sec)</Label>
                <Input
                  id="vid-seconds"
                  type="number"
                  min={3}
                  max={180}
                  value={newMinSeconds}
                  onChange={(e) => setNewMinSeconds(clampCoinAmount(e.target.value, 15, 3, 180))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="vid-cta-text">Optional CTA Button</Label>
                <Input
                  id="vid-cta-text"
                  placeholder="e.g., Visit Offer"
                  value={newCtaText}
                  onChange={(e) => setNewCtaText(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="vid-cta-link">Optional CTA Link</Label>
                <Input
                  id="vid-cta-link"
                  placeholder="/pricing or https://..."
                  value={newCtaLink}
                  onChange={(e) => setNewCtaLink(e.target.value)}
                />
              </div>
            </div>

            <Button type="submit" disabled={saving || uploadingVideo}>
              {saving ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Plus className="mr-2 h-4 w-4" />
              )}
              Add Reward Video to Watch &amp; Earn
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Section 3: Active Reward Videos List */}
      <Card>
        <CardHeader>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="font-headline text-xl">
                Configured Reward Videos ({config.videos.length})
              </CardTitle>
              <CardDescription>
                Preview, edit coin rewards, pause, or delete videos shown on Watch &amp; Earn.
              </CardDescription>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={saving}
              onClick={() => persistConfig(config, 'Reward video changes saved.')}
            >
              <Save className="mr-1.5 h-4 w-4" />
              Save Video Edits
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {config.videos.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No reward videos configured yet. Add one above.
            </p>
          ) : (
            config.videos.map((video) => (
              <div
                key={video.id}
                className="flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <div className="relative aspect-video w-24 shrink-0 overflow-hidden rounded-lg border bg-neutral-950 sm:w-28">
                    <RewardVideoThumbnail video={video} compact />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-foreground">{video.title}</p>
                      <span className="rounded bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                        {video.sponsorName}
                      </span>
                      <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                        +{video.rewardCoins} Coins · {video.minWatchSeconds}s
                      </span>
                    </div>
                    <p className="truncate text-xs text-muted-foreground">
                      {video.sourceType === 'upload'
                        ? `Uploaded file: ${video.videoAttachment?.fileName || 'video'}`
                        : video.videoUrl}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5">
                    <Label className="text-[11px] text-muted-foreground">Coins</Label>
                    <Input
                      type="number"
                      min={1}
                      max={5000}
                      value={video.rewardCoins}
                      onChange={(e) =>
                        handleUpdateVideoNumbers(
                          video.id,
                          'rewardCoins',
                          clampCoinAmount(e.target.value, video.rewardCoins, 1, 5000)
                        )
                      }
                      className="h-8 w-20 text-xs font-mono tabular-nums"
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Label className="text-[11px] text-muted-foreground">Sec</Label>
                    <Input
                      type="number"
                      min={3}
                      max={180}
                      value={video.minWatchSeconds}
                      onChange={(e) =>
                        handleUpdateVideoNumbers(
                          video.id,
                          'minWatchSeconds',
                          clampCoinAmount(e.target.value, video.minWatchSeconds, 3, 180)
                        )
                      }
                      className="h-8 w-16 text-xs font-mono tabular-nums"
                    />
                  </div>
                  <Switch
                    checked={video.enabled}
                    onCheckedChange={(checked) => handleToggleVideoEnabled(video.id, checked)}
                    aria-label={`Toggle ${video.title}`}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      primeBrowserAudioPlayback();
                      setPreviewVideo(video);
                    }}
                  >
                    <Play className="mr-1 h-3.5 w-3.5" />
                    Test Ad
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8 text-destructive hover:text-destructive"
                    onClick={() => handleDeleteVideo(video)}
                    aria-label={`Delete ${video.title}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <RewardVideoPlayer
        video={previewVideo}
        previewOnly
        allowEarlyClose
        onClose={() => setPreviewVideo(null)}
      />
    </div>
  );
}
