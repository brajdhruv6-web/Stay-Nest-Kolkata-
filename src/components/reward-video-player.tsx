'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import {
  ArrowUpRight,
  CheckCircle2,
  Coins,
  Loader2,
  Lock,
  Play,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useFirestore } from '@/firebase';
import {
  buildYouTubeAdEmbedUrl,
  classifyAutoplayError,
  computeFullVideoWatchProgress,
  detectAppleTouchDevice,
  extractDisplayDomain,
  isYouTubeFrameVisible,
  loadAdVideoBlobUrl,
  parseAdVideoUrl,
  sanitizeAdUrl,
  shouldStartYouTubeMuted,
} from '@/lib/ad-media';
import { resolveRewardVideoThumbnail, type RewardVideoItem } from '@/lib/watch-earn';

interface RewardVideoPlayerProps {
  video: RewardVideoItem | null;
  previewOnly?: boolean;
  /** Only enabled for Developer Test Preview in /admin/watch-earn. Defaults to false (strict lock ON). */
  allowEarlyClose?: boolean;
  onClose: () => void;
  onRewardEarned?: (video: RewardVideoItem) => Promise<void> | void;
}

function sendYouTubeCommand(
  iframe: HTMLIFrameElement | null,
  func: string,
  args: unknown[] = []
) {
  if (!iframe?.contentWindow) return;
  try {
    iframe.contentWindow.postMessage(
      JSON.stringify({ event: 'command', func, args }),
      '*'
    );
  } catch {
    // ignore cross-origin postMessage edge errors
  }
}

function sendYouTubeListeningHandshake(iframe: HTMLIFrameElement | null) {
  if (!iframe?.contentWindow) return;
  try {
    iframe.contentWindow.postMessage(
      JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }),
      '*'
    );
  } catch {
    // ignore
  }
}

function disableAllVideoCaptions(video: HTMLVideoElement | null) {
  if (!video || !video.textTracks) return;
  try {
    for (let i = 0; i < video.textTracks.length; i++) {
      video.textTracks[i].mode = 'disabled';
    }
  } catch {
    // ignore browser-specific textTrack errors
  }
}

function applyVideoSoundState(video: HTMLVideoElement | null, muted: boolean) {
  if (!video) return;
  video.muted = muted;
  video.defaultMuted = muted;
  if (!muted) {
    video.volume = 1;
  }
}

export function RewardVideoPlayer({
  video,
  previewOnly = false,
  allowEarlyClose = false,
  onClose,
  onRewardEarned,
}: RewardVideoPlayerProps) {
  const firestore = useFirestore();
  const router = useRouter();

  const [downloadingChunks, setDownloadingChunks] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [bufferProgress, setBufferProgress] = useState(0);
  const [videoReady, setVideoReady] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [hasPlaybackStarted, setHasPlaybackStarted] = useState(false);
  const [isBufferingMidPlay, setIsBufferingMidPlay] = useState(false);
  const [playableBlobUrl, setPlayableBlobUrl] = useState<string | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [needsTapToPlay, setNeedsTapToPlay] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [soundFallbackMuted, setSoundFallbackMuted] = useState(false);
  const [ytMutedUrl, setYtMutedUrl] = useState(false);

  const [secondsLeft, setSecondsLeft] = useState<number>(video?.minWatchSeconds ?? 15);
  const [progressPct, setProgressPct] = useState(0);
  const [rewardUnlocked, setRewardUnlocked] = useState(false);
  const [rewardCrediting, setRewardCrediting] = useState(false);
  const [rewardCredited, setRewardCredited] = useState(false);
  const [rewardError, setRewardError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const ytIframeRef = useRef<HTMLIFrameElement | null>(null);
  const playbackStartedRef = useRef(false);
  const playAttemptInFlightRef = useRef(false);
  const rewardClaimedRef = useRef(false);
  const userMutedExplicitlyRef = useRef(false);
  const maxWatchedTimeRef = useRef(0);
  const ytStartedRef = useRef(false);
  const ytListeningAckRef = useRef(false);
  const ytDurationRef = useRef(0);
  const ytCurrentTimeRef = useRef(0);
  const ytRevealTimerRef = useRef<number | null>(null);
  const ytAutoplayFallbackTimerRef = useRef<number | null>(null);
  const ytTapPromptTimerRef = useRef<number | null>(null);
  const ytHandshakeTimersRef = useRef<number[]>([]);

  const clearYouTubeTimers = useCallback(() => {
    if (ytRevealTimerRef.current) {
      window.clearTimeout(ytRevealTimerRef.current);
      ytRevealTimerRef.current = null;
    }
    if (ytAutoplayFallbackTimerRef.current) {
      window.clearTimeout(ytAutoplayFallbackTimerRef.current);
      ytAutoplayFallbackTimerRef.current = null;
    }
    if (ytTapPromptTimerRef.current) {
      window.clearTimeout(ytTapPromptTimerRef.current);
      ytTapPromptTimerRef.current = null;
    }
    ytHandshakeTimersRef.current.forEach((id) => window.clearTimeout(id));
    ytHandshakeTimersRef.current = [];
  }, []);

  const fallbackDurationSeconds = useMemo(
    () => Math.max(3, Math.min(300, Math.round(video?.minWatchSeconds ?? 15))),
    [video?.minWatchSeconds]
  );

  const posterImageSrc = useMemo(() => {
    if (!video) return undefined;
    const resolved = resolveRewardVideoThumbnail(video);
    return resolved.kind === 'image' ? resolved.src : undefined;
  }, [video]);

  const parsedUrlSource = useMemo(() => {
    if (!video || video.sourceType !== 'url') return { kind: 'none' as const };
    return parseAdVideoUrl(video.videoUrl);
  }, [video]);

  // Strict lock is active for every user on /watch-earn from the moment the video opens
  // until the ENTIRE video finishes (or if an unrecoverable video error occurs).
  const isStrictLocked = Boolean(video) && !allowEarlyClose && !rewardUnlocked && !videoError;

  // Reset state whenever video changes
  useEffect(() => {
    if (!video) return;
    playbackStartedRef.current = false;
    playAttemptInFlightRef.current = false;
    rewardClaimedRef.current = false;
    userMutedExplicitlyRef.current = false;
    maxWatchedTimeRef.current = 0;
    ytStartedRef.current = false;
    ytListeningAckRef.current = false;
    ytDurationRef.current = 0;
    ytCurrentTimeRef.current = 0;
    clearYouTubeTimers();

    // Opening a reward video comes from a direct click: Desktop/Android start unmuted;
    // iPhone/iPad Safari starts muted so YouTube autoplays immediately without sticking on the red Play screen.
    const startYtMuted =
      parsedUrlSource.kind === 'youtube' &&
      shouldStartYouTubeMuted({
        hasUserGesture: true,
        isAppleTouchDevice: detectAppleTouchDevice(),
      });

    setVideoReady(false);
    setIsPlaying(false);
    setHasPlaybackStarted(false);
    setIsBufferingMidPlay(false);
    setBufferProgress(0);
    setDownloadProgress(0);
    setVideoError(null);
    setNeedsTapToPlay(false);
    setYtMutedUrl(startYtMuted);
    setIsMuted(startYtMuted);
    setSoundFallbackMuted(startYtMuted);
    setSecondsLeft(fallbackDurationSeconds);
    setProgressPct(0);
    setRewardUnlocked(false);
    setRewardCrediting(false);
    setRewardCredited(false);
    setRewardError(null);
  }, [video, fallbackDurationSeconds, parsedUrlSource.kind, clearYouTubeTimers]);

  // Cleanup timers on unmount
  useEffect(() => () => clearYouTubeTimers(), [clearYouTubeTimers]);

  // Lock page scroll & overscroll while reward ad player is open
  useEffect(() => {
    if (!video) return;
    document.documentElement.classList.add('overflow-hidden', 'overscroll-none');
    document.body.classList.add('overflow-hidden', 'overscroll-none');
    return () => {
      document.documentElement.classList.remove('overflow-hidden', 'overscroll-none');
      document.body.classList.remove('overflow-hidden', 'overscroll-none');
    };
  }, [video]);

  // STRICT DEVICE & NAVIGATION LOCK while video is unfinished:
  // Blocks Escape, Backspace, F5, reload/close shortcuts, seek/pause keys, context menu,
  // browser Back / swipe-back navigation, and tab-close warning until the full video finishes.
  useEffect(() => {
    if (!isStrictLocked) return;

    try {
      window.history.pushState(
        { ...(window.history.state || {}), stayNestStrictWatchLock: true },
        '',
        window.location.href
      );
    } catch {
      // ignore history API restrictions
    }

    const handlePopState = () => {
      try {
        window.history.pushState(
          { ...(window.history.state || {}), stayNestStrictWatchLock: true },
          '',
          window.location.href
        );
      } catch {
        // ignore
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const lowerKey = (e.key || '').toLowerCase();
      const blockedSingleKeys = new Set([
        'Escape',
        'Backspace',
        'F5',
        ' ',
        'ArrowLeft',
        'ArrowRight',
        'MediaPlayPause',
        'MediaStop',
        'MediaTrackNext',
        'MediaTrackPrevious',
      ]);
      const blockedCodes = new Set(['Space', 'KeyK', 'KeyJ', 'KeyL', 'KeyM', 'KeyF']);
      const isReloadOrNavShortcut =
        ((e.ctrlKey || e.metaKey) && ['r', 'w', 'l', '['].includes(lowerKey)) ||
        (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight'));

      if (blockedSingleKeys.has(e.key) || blockedCodes.has(e.code) || isReloadOrNavShortcut) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (videoRef.current && !videoRef.current.paused) {
          try {
            videoRef.current.pause();
          } catch {
            // ignore
          }
        }
        if (ytIframeRef.current) {
          sendYouTubeCommand(ytIframeRef.current, 'pauseVideo');
        }
      } else if (document.visibilityState === 'visible') {
        if (videoRef.current && videoRef.current.paused && playbackStartedRef.current) {
          void videoRef.current.play().catch(() => undefined);
        }
        if (ytIframeRef.current) {
          sendYouTubeCommand(ytIframeRef.current, 'playVideo');
        }
      }
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('contextmenu', handleContextMenu, true);
    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('contextmenu', handleContextMenu, true);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isStrictLocked]);

  // Load Firestore uploaded chunks if sourceType === 'upload'
  useEffect(() => {
    if (!video || !firestore) return;
    if (video.sourceType !== 'upload' || !video.videoAttachment?.videoId) {
      setPlayableBlobUrl(null);
      setDownloadingChunks(false);
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;
    setDownloadingChunks(true);
    setDownloadProgress(0);
    setVideoError(null);

    loadAdVideoBlobUrl(firestore, video.videoAttachment, (pct) => {
      if (!cancelled) setDownloadProgress(pct);
    })
      .then((url) => {
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        objectUrl = url;
        setPlayableBlobUrl(url);
        setDownloadingChunks(false);
      })
      .catch((err) => {
        if (cancelled) return;
        console.warn('Failed to load reward video chunks:', err);
        setDownloadingChunks(false);
        setVideoError('This reward video could not be loaded right now.');
      });

    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [video, firestore]);

  const youtubeEmbedSrc = useMemo(() => {
    if (parsedUrlSource.kind !== 'youtube') return '';
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : undefined;
    return buildYouTubeAdEmbedUrl(parsedUrlSource.videoId, {
      muted: ytMutedUrl,
      origin,
    });
  }, [parsedUrlSource, ytMutedUrl]);

  const directVideoSrc =
    video?.sourceType === 'upload'
      ? playableBlobUrl
      : parsedUrlSource.kind === 'direct'
      ? parsedUrlSource.src
      : null;

  const creditRewardOnce = useCallback(async () => {
    if (!video || rewardClaimedRef.current) return;
    rewardClaimedRef.current = true;
    setRewardUnlocked(true);
    setSecondsLeft(0);
    setProgressPct(100);

    if (previewOnly || !onRewardEarned) {
      setRewardCredited(true);
      return;
    }

    setRewardCrediting(true);
    setRewardError(null);
    try {
      await onRewardEarned(video);
      setRewardCredited(true);
    } catch (err) {
      console.error('Failed to credit watch reward:', err);
      setRewardError('Could not credit coins right now. Please try again.');
      rewardClaimedRef.current = false;
    } finally {
      setRewardCrediting(false);
    }
  }, [video, previewOnly, onRewardEarned]);

  // Starts direct <video> playback WITH SOUND ON first; never mutes on transient AbortError races.
  const beginPlaybackFromStart = useCallback(async () => {
    const vid = videoRef.current;
    if (!vid || playbackStartedRef.current || playAttemptInFlightRef.current) return;
    playAttemptInFlightRef.current = true;
    disableAllVideoCaptions(vid);

    try {
      if (vid.currentTime > 0.25) vid.currentTime = 0;
    } catch {
      // ignore seek errors before metadata
    }

    const wantMuted = userMutedExplicitlyRef.current;
    applyVideoSoundState(vid, wantMuted);
    setIsMuted(wantMuted);
    setSoundFallbackMuted(false);

    try {
      await vid.play();
      playbackStartedRef.current = true;
      playAttemptInFlightRef.current = false;
      setVideoReady(true);
      setNeedsTapToPlay(false);
      setIsPlaying(true);
      return;
    } catch (err) {
      const action = classifyAutoplayError(err);

      if (action === 'retry-unmuted') {
        playAttemptInFlightRef.current = false;
        playbackStartedRef.current = false;
        return;
      }

      if (action === 'mute-fallback') {
        try {
          applyVideoSoundState(vid, true);
          setIsMuted(true);
          setSoundFallbackMuted(true);
          await vid.play();
          playbackStartedRef.current = true;
          playAttemptInFlightRef.current = false;
          setVideoReady(true);
          setNeedsTapToPlay(false);
          setIsPlaying(true);
          return;
        } catch {
          // Strict mobile Low Power Mode -> show branded Play button
        }
      }

      playbackStartedRef.current = false;
      playAttemptInFlightRef.current = false;
      setVideoReady(true);
      setNeedsTapToPlay(true);
      setIsPlaying(false);
    }
  }, []);

  // Configure playsinline attributes once directVideoSrc mounts
  useEffect(() => {
    if (!video || !directVideoSrc || !videoRef.current) return;
    const vid = videoRef.current;
    playbackStartedRef.current = false;
    playAttemptInFlightRef.current = false;
    maxWatchedTimeRef.current = 0;
    disableAllVideoCaptions(vid);
    vid.setAttribute('playsinline', 'true');
    vid.setAttribute('webkit-playsinline', 'true');
    applyVideoSoundState(vid, userMutedExplicitlyRef.current);

    if (vid.readyState >= 2) {
      void beginPlaybackFromStart();
    }
  }, [video, directVideoSrc, beginPlaybackFromStart]);

  useEffect(() => {
    if (!video || !directVideoSrc || videoError || rewardUnlocked) return;
    const checkTimer = window.setInterval(() => {
      if (playbackStartedRef.current || playAttemptInFlightRef.current) return;
      const vid = videoRef.current;
      if (vid && vid.readyState >= 2) {
        void beginPlaybackFromStart();
      }
    }, 300);
    const kickstartTimer = window.setTimeout(() => {
      if (!playbackStartedRef.current && !playAttemptInFlightRef.current) {
        void beginPlaybackFromStart();
      }
    }, 950);
    return () => {
      window.clearInterval(checkTimer);
      window.clearTimeout(kickstartTimer);
    };
  }, [video, directVideoSrc, videoError, rewardUnlocked, beginPlaybackFromStart]);

  // Listen to YouTube IFrame API events — NEVER reveal paused YouTube UI or unlock before FULL video ends!
  useEffect(() => {
    if (!video || parsedUrlSource.kind !== 'youtube') return;

    const handleYtMessage = (event: MessageEvent) => {
      if (
        typeof event.origin === 'string' &&
        !event.origin.includes('youtube.com') &&
        !event.origin.includes('youtube-nocookie.com')
      ) {
        return;
      }
      let payload: any = null;
      if (typeof event.data === 'string') {
        try {
          payload = JSON.parse(event.data);
        } catch {
          return;
        }
      } else if (event.data && typeof event.data === 'object') {
        payload = event.data;
      }
      if (!payload) return;

      ytListeningAckRef.current = true;

      if (payload.event === 'onError') {
        clearYouTubeTimers();
        setIsPlaying(false);
        setVideoError('This YouTube video cannot be played right now.');
        return;
      }

      if (payload.event === 'onReady') {
        if (ytMutedUrl || userMutedExplicitlyRef.current) {
          sendYouTubeCommand(ytIframeRef.current, 'mute');
        } else {
          sendYouTubeCommand(ytIframeRef.current, 'unMute');
          sendYouTubeCommand(ytIframeRef.current, 'setVolume', [100]);
        }
        sendYouTubeCommand(ytIframeRef.current, 'playVideo');
        sendYouTubeCommand(ytIframeRef.current, 'unloadModule', ['captions']);
        sendYouTubeCommand(ytIframeRef.current, 'unloadModule', ['cc']);
        return;
      }

      if (payload.event === 'infoDelivery' && payload.info && typeof payload.info === 'object') {
        if (typeof payload.info.duration === 'number' && payload.info.duration > 0) {
          ytDurationRef.current = payload.info.duration;
        }
        if (typeof payload.info.currentTime === 'number' && payload.info.currentTime >= 0) {
          ytCurrentTimeRef.current = payload.info.currentTime;
          if (
            (ytStartedRef.current || payload.info.playerState === 1) &&
            !rewardClaimedRef.current
          ) {
            const progress = computeFullVideoWatchProgress({
              currentTime: ytCurrentTimeRef.current,
              duration: ytDurationRef.current,
              ended: false,
              fallbackDurationSeconds,
            });
            setSecondsLeft(progress.secondsLeft);
            setProgressPct(progress.progressPct);
            if (progress.isComplete) {
              setIsPlaying(false);
              void creditRewardOnce();
            }
          }
        }
      }

      const playerState =
        payload.event === 'onStateChange'
          ? payload.info
          : payload.event === 'infoDelivery' && typeof payload.info?.playerState === 'number'
          ? payload.info.playerState
          : null;

      if (playerState === 1) {
        // ACTUALLY PLAYING — cancel fallback timers and reveal cleanly after YouTube's title fade completes
        ytStartedRef.current = true;
        if (ytAutoplayFallbackTimerRef.current) {
          window.clearTimeout(ytAutoplayFallbackTimerRef.current);
          ytAutoplayFallbackTimerRef.current = null;
        }
        if (ytTapPromptTimerRef.current) {
          window.clearTimeout(ytTapPromptTimerRef.current);
          ytTapPromptTimerRef.current = null;
        }
        setNeedsTapToPlay(false);
        setIsPlaying(true);
        setHasPlaybackStarted(true);
        if (!userMutedExplicitlyRef.current && !ytMutedUrl) {
          sendYouTubeCommand(ytIframeRef.current, 'unMute');
          sendYouTubeCommand(ytIframeRef.current, 'setVolume', [100]);
          setIsMuted(false);
          setSoundFallbackMuted(false);
        }
        if (!videoReady) {
          if (ytRevealTimerRef.current) window.clearTimeout(ytRevealTimerRef.current);
          // 800ms mask while playing lets YouTube's transient title fade finish invisibly
          ytRevealTimerRef.current = window.setTimeout(() => {
            setVideoReady(true);
          }, 800);
        }
      } else if (playerState === 3) {
        if (ytAutoplayFallbackTimerRef.current) {
          window.clearTimeout(ytAutoplayFallbackTimerRef.current);
          ytAutoplayFallbackTimerRef.current = null;
        }
      } else if (playerState === 2) {
        // Paused mid-play — re-mask immediately so YouTube's red Play button/title NEVER show, and resume
        if (!rewardClaimedRef.current) {
          setIsPlaying(false);
          if (typeof document === 'undefined' || !document.hidden) {
            sendYouTubeCommand(ytIframeRef.current, 'playVideo');
          }
        }
      } else if (playerState === 0) {
        // FULL VIDEO ENDED — immediately mask YouTube's "More Videos" end screen and credit coins
        setIsPlaying(false);
        void creditRewardOnce();
      }
    };

    window.addEventListener('message', handleYtMessage);
    return () => window.removeEventListener('message', handleYtMessage);
  }, [
    video,
    parsedUrlSource.kind,
    videoReady,
    ytMutedUrl,
    fallbackDurationSeconds,
    creditRewardOnce,
    clearYouTubeTimers,
  ]);

  const handleClose = useCallback(() => {
    // Hard guard: NEVER allow closing while strictly locked
    if (isStrictLocked) return;

    clearYouTubeTimers();
    if (videoRef.current) {
      try {
        videoRef.current.pause();
      } catch {
        // ignore
      }
    }
    if (ytIframeRef.current) {
      sendYouTubeCommand(ytIframeRef.current, 'stopVideo');
    }
    onClose();
  }, [isStrictLocked, clearYouTubeTimers, onClose]);

  const handleEnableSound = useCallback(
    (e?: React.MouseEvent) => {
      e?.stopPropagation();
      userMutedExplicitlyRef.current = false;
      setIsMuted(false);
      setSoundFallbackMuted(false);

      const vid = videoRef.current;
      if (vid) {
        disableAllVideoCaptions(vid);
        applyVideoSoundState(vid, false);
        if (vid.paused && !rewardUnlocked) {
          void vid
            .play()
            .then(() => {
              playbackStartedRef.current = true;
              setNeedsTapToPlay(false);
              setIsPlaying(true);
            })
            .catch(() => undefined);
        }
      }

      if (ytIframeRef.current) {
        sendYouTubeCommand(ytIframeRef.current, 'unMute');
        sendYouTubeCommand(ytIframeRef.current, 'setVolume', [100]);
        sendYouTubeCommand(ytIframeRef.current, 'playVideo');
      }
    },
    [rewardUnlocked]
  );

  const handleToggleMute = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      setIsMuted((prev) => {
        const next = !prev;
        userMutedExplicitlyRef.current = next;
        setSoundFallbackMuted(false);
        if (videoRef.current) {
          applyVideoSoundState(videoRef.current, next);
          if (!next && videoRef.current.paused && !rewardUnlocked) {
            void videoRef.current.play().catch(() => undefined);
          }
        }
        if (ytIframeRef.current) {
          sendYouTubeCommand(ytIframeRef.current, next ? 'mute' : 'unMute');
          if (!next) {
            sendYouTubeCommand(ytIframeRef.current, 'setVolume', [100]);
            sendYouTubeCommand(ytIframeRef.current, 'playVideo');
          }
        }
        return next;
      });
    },
    [rewardUnlocked]
  );

  const handleManualPlay = useCallback(
    (e?: React.MouseEvent) => {
      e?.stopPropagation();
      userMutedExplicitlyRef.current = false;
      setIsMuted(false);
      setSoundFallbackMuted(false);

      if (parsedUrlSource.kind === 'youtube' && ytIframeRef.current) {
        sendYouTubeListeningHandshake(ytIframeRef.current);
        sendYouTubeCommand(ytIframeRef.current, 'unMute');
        sendYouTubeCommand(ytIframeRef.current, 'setVolume', [100]);
        sendYouTubeCommand(ytIframeRef.current, 'playVideo');
        setNeedsTapToPlay(false);
        return;
      }

      const vid = videoRef.current;
      if (!vid) return;
      disableAllVideoCaptions(vid);
      applyVideoSoundState(vid, false);
      vid
        .play()
        .then(() => {
          playbackStartedRef.current = true;
          setNeedsTapToPlay(false);
          setIsPlaying(true);
        })
        .catch(() => setNeedsTapToPlay(true));
    },
    [parsedUrlSource.kind]
  );

  const handleStageClick = useCallback(() => {
    if (videoError || rewardUnlocked) return;
    if (needsTapToPlay) {
      handleManualPlay();
      return;
    }
    if (soundFallbackMuted || (isMuted && !userMutedExplicitlyRef.current)) {
      handleEnableSound();
      return;
    }
    if (parsedUrlSource.kind === 'youtube' && ytIframeRef.current) {
      sendYouTubeCommand(ytIframeRef.current, 'playVideo');
      return;
    }
    const vid = videoRef.current;
    if (vid && vid.paused) {
      applyVideoSoundState(vid, userMutedExplicitlyRef.current);
      void vid
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => undefined);
    }
  }, [
    videoError,
    rewardUnlocked,
    needsTapToPlay,
    soundFallbackMuted,
    isMuted,
    parsedUrlSource.kind,
    handleManualPlay,
    handleEnableSound,
  ]);

  const handleBufferProgress = useCallback(
    (el: HTMLVideoElement) => {
      disableAllVideoCaptions(el);
      if (!el.duration || !Number.isFinite(el.duration) || el.duration <= 0) return;
      if (!hasPlaybackStarted) {
        setSecondsLeft(Math.max(1, Math.ceil(el.duration)));
      }
      if (el.buffered.length > 0) {
        const bufferedEnd = el.buffered.end(el.buffered.length - 1);
        setBufferProgress(Math.min(100, Math.round((bufferedEnd / el.duration) * 100)));
        if (el.readyState >= 2 && !playbackStartedRef.current && !playAttemptInFlightRef.current) {
          void beginPlaybackFromStart();
        }
      }
    },
    [hasPlaybackStarted, beginPlaybackFromStart]
  );

  const safeCtaLink = useMemo(() => sanitizeAdUrl(video?.ctaLink), [video?.ctaLink]);
  const displayDomain = useMemo(() => extractDisplayDomain(safeCtaLink), [safeCtaLink]);
  const isInternalLink = safeCtaLink.startsWith('/');

  if (!video || typeof document === 'undefined') return null;

  const ytFrameVisible = isYouTubeFrameVisible({
    videoReady,
    isPlaying,
    isCompleted: rewardUnlocked,
    hasError: Boolean(videoError),
  });

  const isPreparingVideo = !videoError && !needsTapToPlay && (downloadingChunks || !videoReady);
  const combinedLoadPercent =
    video.sourceType === 'upload'
      ? downloadingChunks
        ? Math.round(downloadProgress * 0.85)
        : Math.max(85, Math.min(99, 85 + Math.round(bufferProgress * 0.14)))
      : bufferProgress;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Reward Video Advertisement"
      data-testid="reward-video-player"
      data-strict-locked={isStrictLocked ? 'true' : 'false'}
      className="fixed inset-0 z-[9999] flex h-[100dvh] w-full max-w-[100vw] flex-col overflow-hidden bg-neutral-950 text-white select-none touch-none overscroll-none animate-in fade-in-0 duration-300"
    >
      {/* Row 1: Responsive Top Controls Bar — NO cut/close button while strictly locked! */}
      <div className="relative z-20 flex w-full shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-neutral-950/95 px-3 pb-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] sm:px-6 sm:py-3.5">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="shrink-0 rounded-sm bg-amber-400 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-neutral-950">
            Ad
          </span>
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-white">
              {video.sponsorName}
              {allowEarlyClose ? ' (Dev Preview)' : previewOnly ? ' (Preview)' : ''}
            </p>
            <p className="truncate text-[11px] font-semibold tabular-nums text-amber-300">
              +{video.rewardCoins} Coins
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {videoReady && !videoError && !rewardUnlocked && (
            <button
              type="button"
              onClick={handleToggleMute}
              data-testid="reward-video-mute-btn"
              className={
                soundFallbackMuted && isMuted
                  ? 'inline-flex h-9 items-center gap-1 rounded-md border border-amber-400/60 bg-amber-400 px-2.5 text-[11px] font-bold text-neutral-950 shadow-md transition hover:bg-amber-300 sm:h-10 sm:px-3 sm:text-xs'
                  : 'flex h-9 w-9 items-center justify-center rounded-md border border-white/20 bg-white/10 text-white transition hover:bg-white/20 sm:h-10 sm:w-10'
              }
              aria-label={isMuted ? 'Enable video sound' : 'Mute video sound'}
              title={isMuted ? 'Enable Sound' : 'Mute'}
            >
              {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              {soundFallbackMuted && isMuted && <span className="hidden sm:inline">Sound</span>}
            </button>
          )}

          {rewardUnlocked ? (
            <div className="flex items-center gap-1.5 sm:gap-2">
              <div className="inline-flex h-9 items-center gap-1 rounded-md border border-emerald-400/40 bg-emerald-500/20 px-2.5 text-[11px] font-bold text-emerald-200 whitespace-nowrap sm:h-10 sm:px-3.5 sm:text-xs">
                {rewardCrediting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>+{video.rewardCoins}...</span>
                  </>
                ) : rewardError ? (
                  <span className="text-red-300">Retry</span>
                ) : (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300 sm:h-4 sm:w-4" />
                    <span>+{video.rewardCoins} Earned</span>
                  </>
                )}
              </div>
              <button
                type="button"
                data-testid="reward-close-btn"
                onClick={handleClose}
                disabled={rewardCrediting}
                aria-label="Close reward video"
                title="Close & Collect"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-white/40 bg-white text-neutral-950 shadow-lg transition hover:scale-105 hover:bg-amber-300 sm:h-10 sm:w-10"
              >
                <X className="h-4 w-4 stroke-[2.5] sm:h-5 sm:w-5" />
              </button>
            </div>
          ) : videoError ? (
            <button
              type="button"
              data-testid="reward-close-btn"
              onClick={handleClose}
              aria-label="Close video player"
              className="flex h-9 w-9 items-center justify-center rounded-md border border-white/25 bg-white/15 text-white transition hover:bg-white/25 sm:h-10 sm:w-10"
            >
              <X className="h-4 w-4" />
            </button>
          ) : (
            <div className="flex items-center gap-1.5 sm:gap-2">
              <div
                data-testid="strict-lock-badge"
                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-amber-400/45 bg-black/80 px-2.5 text-[11px] font-bold text-amber-300 tabular-nums whitespace-nowrap sm:h-10 sm:px-3.5 sm:text-xs"
              >
                <Lock className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                {isPreparingVideo || !hasPlaybackStarted ? (
                  <span>Locked · Starting...</span>
                ) : (
                  <span>{secondsLeft}s left</span>
                )}
              </div>

              {/* Close button is ONLY available in Developer Preview — strictly hidden for users until video ends */}
              {allowEarlyClose && (
                <button
                  type="button"
                  data-testid="reward-close-btn"
                  onClick={handleClose}
                  title="Exit Developer Preview"
                  aria-label="Exit Developer Preview"
                  className="flex h-9 w-9 items-center justify-center rounded-md border border-white/20 bg-white/10 text-white/80 transition hover:bg-white/20 hover:text-white sm:h-10 sm:w-10"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Row 2: Strictly Contained Responsive Video Stage (100% inside mobile, iPad, and desktop borders) */}
      <div
        onClick={handleStageClick}
        data-testid="reward-video-stage"
        className="relative flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden bg-black px-2 py-2 sm:px-6 sm:py-4"
      >
        {videoError ? (
          <div className="flex max-w-md flex-col items-center gap-4 px-4 text-center">
            <p className="text-xs font-semibold uppercase tracking-widest text-amber-400">
              {video.sponsorName}
            </p>
            <h2 className="font-headline text-xl font-bold text-white sm:text-2xl">
              {video.title}
            </h2>
            <p className="text-xs text-white/65">{videoError}</p>
            <button
              type="button"
              onClick={handleClose}
              className="mt-2 inline-flex items-center gap-2 rounded-md bg-white px-5 py-2.5 text-sm font-semibold text-neutral-950 transition hover:bg-white/90"
            >
              Close Player
            </button>
          </div>
        ) : parsedUrlSource.kind === 'youtube' ? (
          <div
            data-testid="reward-yt-frame-wrapper"
            className="relative aspect-video max-h-full w-[min(100%,calc((100dvh-11rem)*16/9))] max-w-full overflow-hidden rounded-lg bg-black shadow-2xl"
          >
            {/* Contained overscan crop inside overflow-hidden 16:9 frame hides 100% of YouTube title/channel/logo bars */}
            <iframe
              ref={ytIframeRef}
              key={youtubeEmbedSrc}
              src={youtubeEmbedSrc}
              title="Reward Video"
              onLoad={() => {
                clearYouTubeTimers();
                ytListeningAckRef.current = false;

                const sendInit = () => {
                  sendYouTubeListeningHandshake(ytIframeRef.current);
                  if (ytMutedUrl || userMutedExplicitlyRef.current) {
                    sendYouTubeCommand(ytIframeRef.current, 'mute');
                  } else {
                    sendYouTubeCommand(ytIframeRef.current, 'unMute');
                    sendYouTubeCommand(ytIframeRef.current, 'setVolume', [100]);
                  }
                  sendYouTubeCommand(ytIframeRef.current, 'playVideo');
                  sendYouTubeCommand(ytIframeRef.current, 'unloadModule', ['captions']);
                  sendYouTubeCommand(ytIframeRef.current, 'unloadModule', ['cc']);
                };

                sendInit();
                ytHandshakeTimersRef.current = [
                  window.setTimeout(() => {
                    if (!ytListeningAckRef.current || !ytStartedRef.current) sendInit();
                  }, 350),
                  window.setTimeout(() => {
                    if (!ytListeningAckRef.current || !ytStartedRef.current) sendInit();
                  }, 900),
                ];

                // If unmuted autoplay didn't start quickly, try in-place mute+playVideo first, then mute=1 URL fallback
                if (!ytMutedUrl) {
                  ytHandshakeTimersRef.current.push(
                    window.setTimeout(() => {
                      if (!ytStartedRef.current) {
                        sendYouTubeCommand(ytIframeRef.current, 'mute');
                        sendYouTubeCommand(ytIframeRef.current, 'playVideo');
                        setIsMuted(true);
                        setSoundFallbackMuted(true);
                      }
                    }, 1100)
                  );
                  ytAutoplayFallbackTimerRef.current = window.setTimeout(() => {
                    if (!ytStartedRef.current) {
                      setYtMutedUrl(true);
                      setIsMuted(true);
                      setSoundFallbackMuted(true);
                    }
                  }, 2100);
                } else {
                  // If even mute=1 is blocked (Low Power Mode), show our branded Play button (never YouTube's)
                  ytTapPromptTimerRef.current = window.setTimeout(() => {
                    if (!ytStartedRef.current) {
                      setNeedsTapToPlay(true);
                    }
                  }, 3500);
                }
              }}
              className={`pointer-events-none absolute -top-[18%] -left-[9%] h-[136%] w-[118%] border-0 transition-opacity duration-300 ${
                ytFrameVisible ? 'opacity-100' : 'opacity-0'
              }`}
              allow="autoplay; encrypted-media; picture-in-picture"
            />

            {/* Opaque shield when loading, paused, or finished — hides YouTube's Play icon, title & end cards 100% */}
            {!ytFrameVisible && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-neutral-950 px-6 text-center">
                {rewardUnlocked ? (
                  <>
                    <div className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400">
                      <CheckCircle2 className="h-8 w-8" />
                    </div>
                    <p className="text-xs font-bold uppercase tracking-widest text-amber-400">
                      Full Video Watched
                    </p>
                    <h3 className="font-headline text-xl font-bold text-white sm:text-2xl">
                      +{video.rewardCoins} Coins Earned!
                    </h3>
                    <button
                      type="button"
                      onClick={handleClose}
                      disabled={rewardCrediting}
                      className="mt-1 inline-flex items-center gap-2 rounded-full bg-amber-400 px-6 py-2.5 text-sm font-extrabold text-neutral-950 shadow-lg transition hover:bg-amber-300"
                    >
                      <Coins className="h-4 w-4" />
                      <span>{rewardCrediting ? 'Crediting Coins...' : 'Collect & Close'}</span>
                    </button>
                  </>
                ) : needsTapToPlay ? (
                  <button
                    type="button"
                    onClick={handleManualPlay}
                    className="inline-flex items-center gap-2.5 rounded-full bg-amber-400 px-6 py-3 text-sm font-bold text-neutral-950 shadow-2xl transition hover:bg-amber-300"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    Play Video with Sound
                  </button>
                ) : (
                  <>
                    <Loader2 className="h-9 w-9 animate-spin text-amber-400" />
                    <p className="text-sm font-medium text-white/90">Starting reward video...</p>
                  </>
                )}
              </div>
            )}
          </div>
        ) : directVideoSrc ? (
          <div className="relative flex h-full w-full max-h-full max-w-full items-center justify-center overflow-hidden">
            <video
              ref={videoRef}
              src={directVideoSrc}
              poster={posterImageSrc}
              playsInline
              preload="auto"
              disablePictureInPicture
              controlsList="nodownload nofullscreen noremoteplayback"
              data-testid="reward-video-element"
              onProgress={(e) => handleBufferProgress(e.currentTarget)}
              onLoadedMetadata={(e) => {
                disableAllVideoCaptions(e.currentTarget);
                handleBufferProgress(e.currentTarget);
              }}
              onLoadedData={() => void beginPlaybackFromStart()}
              onCanPlay={() => void beginPlaybackFromStart()}
              onCanPlayThrough={() => void beginPlaybackFromStart()}
              onPlay={(e) => {
                disableAllVideoCaptions(e.currentTarget);
                setIsPlaying(true);
                setIsBufferingMidPlay(false);
              }}
              onPlaying={(e) => {
                disableAllVideoCaptions(e.currentTarget);
                setIsPlaying(true);
                setIsBufferingMidPlay(false);
              }}
              onPause={(e) => {
                if (playbackStartedRef.current && !rewardUnlocked) {
                  setIsPlaying(false);
                  // Keep playing automatically if user is still on the active tab
                  if (isStrictLocked && typeof document !== 'undefined' && !document.hidden) {
                    void e.currentTarget.play().catch(() => undefined);
                  }
                }
              }}
              onSeeking={(e) => {
                const el = e.currentTarget;
                if (isStrictLocked && el.currentTime > maxWatchedTimeRef.current + 1.25) {
                  el.currentTime = maxWatchedTimeRef.current;
                }
              }}
              onWaiting={() => {
                if (playbackStartedRef.current) setIsBufferingMidPlay(true);
              }}
              onTimeUpdate={(e) => {
                const el = e.currentTarget;
                if (!playbackStartedRef.current || rewardClaimedRef.current) return;

                if (isStrictLocked && el.currentTime > maxWatchedTimeRef.current + 1.25) {
                  el.currentTime = maxWatchedTimeRef.current;
                  return;
                }

                if (el.currentTime > maxWatchedTimeRef.current) {
                  maxWatchedTimeRef.current = el.currentTime;
                }

                if (el.currentTime > 0.05 && !el.paused) {
                  setHasPlaybackStarted(true);
                  setIsBufferingMidPlay(false);
                }

                const progress = computeFullVideoWatchProgress({
                  currentTime: el.currentTime,
                  duration: el.duration,
                  ended: el.ended,
                  fallbackDurationSeconds,
                });

                setSecondsLeft(progress.secondsLeft);
                setProgressPct(progress.progressPct);

                if (progress.isComplete && !rewardClaimedRef.current) {
                  void creditRewardOnce();
                }
              }}
              onEnded={() => {
                setIsPlaying(false);
                setIsBufferingMidPlay(false);
                void creditRewardOnce();
              }}
              onError={() =>
                setVideoError('Unable to play this video source in the browser.')
              }
              className={`h-full w-full max-h-full max-w-full object-contain transition-opacity duration-300 ${
                videoReady ? 'opacity-100' : 'opacity-0'
              }`}
            />

            {rewardUnlocked && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-neutral-950/90 px-6 text-center backdrop-blur-sm">
                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400">
                  <CheckCircle2 className="h-8 w-8" />
                </div>
                <p className="text-xs font-bold uppercase tracking-widest text-amber-400">
                  Full Video Watched
                </p>
                <h3 className="font-headline text-xl font-bold text-white sm:text-2xl">
                  +{video.rewardCoins} Coins Earned!
                </h3>
                <button
                  type="button"
                  onClick={handleClose}
                  disabled={rewardCrediting}
                  className="mt-1 inline-flex items-center gap-2 rounded-full bg-amber-400 px-6 py-2.5 text-sm font-extrabold text-neutral-950 shadow-lg transition hover:bg-amber-300"
                >
                  <Coins className="h-4 w-4" />
                  <span>{rewardCrediting ? 'Crediting Coins...' : 'Collect & Close'}</span>
                </button>
              </div>
            )}

            {videoReady && needsTapToPlay && !rewardUnlocked && (
              <button
                type="button"
                onClick={handleManualPlay}
                className="absolute z-20 flex items-center gap-2.5 rounded-full bg-amber-400 px-5 py-3 text-sm font-bold text-neutral-950 shadow-2xl transition hover:bg-amber-300"
              >
                <Play className="h-4 w-4 fill-current" />
                Play Video with Sound
              </button>
            )}
          </div>
        ) : (
          <div className="px-6 text-center">
            <p className="text-sm text-white/75">No playable video source configured.</p>
          </div>
        )}

        {/* Prominent Tap-for-Sound prompt whenever browser policy forces initial muted playback */}
        {videoReady && !videoError && !needsTapToPlay && !rewardUnlocked && soundFallbackMuted && isMuted && (
          <button
            type="button"
            onClick={handleEnableSound}
            data-testid="tap-for-sound-btn"
            className="absolute bottom-4 left-1/2 z-20 inline-flex -translate-x-1/2 items-center gap-2 rounded-full border border-amber-300/60 bg-amber-400 px-4 py-2 text-xs font-extrabold text-neutral-950 shadow-2xl transition hover:scale-105 hover:bg-amber-300 sm:text-sm"
          >
            <Volume2 className="h-4 w-4" />
            <span>Tap for Sound</span>
          </button>
        )}

        {parsedUrlSource.kind !== 'youtube' && isPreparingVideo && (
          <div className="absolute inset-0 z-[15] flex flex-col items-center justify-center gap-3 bg-neutral-950/95 px-6 text-center">
            <Loader2 className="h-9 w-9 animate-spin text-amber-400" />
            <p className="text-sm font-medium tabular-nums text-white/90">
              Loading reward ad
              {combinedLoadPercent > 0 ? ` (${combinedLoadPercent}%)` : '...'}
            </p>
            <progress
              value={combinedLoadPercent}
              max={100}
              className="h-1.5 w-48 max-w-full overflow-hidden rounded-full bg-white/15 [&::-webkit-progress-bar]:bg-white/15 [&::-webkit-progress-value]:bg-amber-400 [&::-moz-progress-bar]:bg-amber-400"
            />
          </div>
        )}

        {videoReady && isBufferingMidPlay && !videoError && !rewardUnlocked && (
          <div className="pointer-events-none absolute inset-0 z-[15] flex items-center justify-center bg-black/35">
            <Loader2 className="h-8 w-8 animate-spin text-amber-400" />
          </div>
        )}
      </div>

      {/* Row 3: Responsive Bottom Info, CTA (revealed only after unlock when strictly locked) & Progress Bar */}
      <div className="relative z-20 w-full shrink-0 border-t border-white/10 bg-neutral-950/95 pb-[env(safe-area-inset-bottom)]">
        <div className="flex flex-col gap-2.5 px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-3.5">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[10px] font-semibold uppercase tracking-wider text-amber-400 sm:text-[11px]">
              {rewardCredited
                ? 'Full Video Watched · Tap × above to collect'
                : isStrictLocked
                ? `Video locked until finished · Watch completely to earn +${video.rewardCoins} Coins`
                : `Watch the full video completely to earn +${video.rewardCoins} Coins`}
            </p>
            <h2 className="mt-0.5 truncate font-headline text-sm font-bold text-white sm:text-lg">
              {video.title}
            </h2>
            {displayDomain && !isStrictLocked && (
              <p className="truncate text-[11px] text-white/60">{displayDomain}</p>
            )}
          </div>

          {safeCtaLink &&
            !isStrictLocked &&
            (isInternalLink ? (
              <button
                type="button"
                onClick={() => {
                  handleClose();
                  router.push(safeCtaLink);
                }}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md bg-amber-400 px-4 py-2 text-xs font-bold text-neutral-950 shadow-lg transition hover:bg-amber-300 whitespace-nowrap sm:px-5 sm:py-2.5 sm:text-sm"
              >
                <span>{video.ctaText || 'Learn More'}</span>
                <ArrowUpRight className="h-4 w-4" />
              </button>
            ) : (
              <a
                href={safeCtaLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md bg-amber-400 px-4 py-2 text-xs font-bold text-neutral-950 shadow-lg transition hover:bg-amber-300 whitespace-nowrap sm:px-5 sm:py-2.5 sm:text-sm"
              >
                <span>{video.ctaText || 'Visit Sponsor'}</span>
                <ArrowUpRight className="h-4 w-4" />
              </a>
            ))}
        </div>

        <progress
          value={progressPct}
          max={100}
          aria-label="Reward ad progress"
          className="block h-1.5 w-full appearance-none bg-white/20 [&::-webkit-progress-bar]:bg-white/20 [&::-webkit-progress-value]:bg-amber-400 [&::-moz-progress-bar]:bg-amber-400"
        />
      </div>
    </div>,
    document.body
  );
}
