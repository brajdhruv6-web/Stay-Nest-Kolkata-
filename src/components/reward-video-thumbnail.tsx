'use client';

import { useMemo, useState } from 'react';
import { Film } from 'lucide-react';
import { resolveRewardVideoThumbnail, type RewardVideoItem } from '@/lib/watch-earn';
import { cn } from '@/lib/utils';

interface RewardVideoThumbnailProps {
  video: Pick<RewardVideoItem, 'title' | 'sourceType' | 'videoUrl' | 'thumbnailUrl'>;
  className?: string;
  compact?: boolean;
}

/**
 * Renders a real video thumbnail for Watch & Earn cards and Developer Dashboard rows:
 * - Custom developer thumbnail or bundled static poster image
 * - Auto-derived YouTube thumbnail (hqdefault.jpg -> mqdefault.jpg fallback)
 * - Live metadata frame preview for arbitrary direct MP4/WebM links
 */
export function RewardVideoThumbnail({
  video,
  className,
  compact = false,
}: RewardVideoThumbnailProps) {
  const resolved = useMemo(() => resolveRewardVideoThumbnail(video), [
    video.sourceType,
    video.videoUrl,
    video.thumbnailUrl,
  ]);

  const [imgFailed, setImgFailed] = useState(false);
  const [videoFrameFailed, setVideoFrameFailed] = useState(false);

  if (resolved.kind === 'image' && !imgFailed) {
    return (
      <img
        src={resolved.src}
        alt={`${video.title} thumbnail`}
        loading="lazy"
        onError={(e) => {
          const el = e.currentTarget;
          if (el.src.includes('/hqdefault.jpg')) {
            el.src = el.src.replace('/hqdefault.jpg', '/mqdefault.jpg');
            return;
          }
          setImgFailed(true);
        }}
        className={cn(
          'h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-105',
          className
        )}
      />
    );
  }

  if (resolved.kind === 'video-frame' && !videoFrameFailed) {
    return (
      <video
        src={resolved.src}
        muted
        playsInline
        preload="metadata"
        aria-label={`${video.title} preview frame`}
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          try {
            if (el.duration && Number.isFinite(el.duration) && el.duration > 0.4) {
              el.currentTime = Math.min(1.5, el.duration * 0.2);
            }
          } catch {
            // ignore seek restrictions on cross-origin streams
          }
        }}
        onError={() => setVideoFrameFailed(true)}
        className={cn(
          'pointer-events-none h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-105',
          className
        )}
      />
    );
  }

  return (
    <div
      className={cn(
        'flex h-full w-full items-center justify-center bg-gradient-to-br from-neutral-900 via-neutral-950 to-amber-950/60',
        className
      )}
    >
      <div className="flex flex-col items-center gap-1 text-amber-400/75">
        <Film className={compact ? 'h-5 w-5' : 'h-8 w-8'} />
        {!compact && (
          <span className="text-[10px] font-semibold uppercase tracking-widest text-white/60">
            Video Preview
          </span>
        )}
      </div>
    </div>
  );
}
