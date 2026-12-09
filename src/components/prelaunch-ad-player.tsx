'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname, useRouter } from 'next/navigation';
import { doc, getDoc } from 'firebase/firestore';
import {
  ArrowUpRight,
  FastForward,
  Loader2,
  Play,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useFirestore } from '@/firebase';
import {
  AD_LAST_PLAYED_ID_KEY,
  AD_SHOWN_SESSION_KEY,
  adItemToPlayerConfig,
  buildYouTubeAdEmbedUrl,
  classifyAutoplayError,
  detectAppleTouchDevice,
  extractDisplayDomain,
  isYouTubeFrameVisible,
  loadAdVideoBlobUrl,
  normalizeAdConfig,
  parseAdVideoUrl,
  pickRandomMixedAd,
  PrelaunchAdConfig,
  sanitizeAdUrl,
  shouldStartYouTubeMuted,
} from '@/lib/ad-media';

interface PrelaunchAdPlayerProps {
  previewConfig?: PrelaunchAdConfig | null;
  onPreviewClose?: () => void;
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

export function PrelaunchAdPlayer({
  previewConfig,
  onPreviewClose,
}: PrelaunchAdPlayerProps = {}) {
  const firestore = useFirestore();
  const pathname = usePathname();
  const router = useRouter();

  const isPreviewMode = Boolean(previewConfig);

  const [config, setConfig] = useState<PrelaunchAdConfig | null>(previewConfig || null);
  const [visible, setVisible] = useState<boolean>(isPreviewMode);

  const [downloadingChunks, setDownloadingChunks] = useState<boolean>(false);
  const [downloadProgress, setDownloadProgress] = useState<number>(0);
  const [bufferProgress, setBufferProgress] = useState<number>(0);
  const [videoReady, setVideoReady] = useState<boolean>(false);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [hasPlaybackStarted, setHasPlaybackStarted] = useState<boolean>(false);
  const [isBufferingMidPlay, setIsBufferingMidPlay] = useState<boolean>(false);
  const [adCompleted, setAdCompleted] = useState<boolean>(false);

  const [playableBlobUrl, setPlayableBlobUrl] = useState<string | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [needsTapToPlay, setNeedsTapToPlay] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [soundFallbackMuted, setSoundFallbackMuted] = useState<boolean>(false);
  const [ytMutedUrl, setYtMutedUrl] = useState<boolean>(true);
  const [secondsLeft, setSecondsLeft] = useState<number>(5);
  const [progressPct, setProgressPct] = useState<number>(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const ytIframeRef = useRef<HTMLIFrameElement | null>(null);
  const fetchedOnceRef = useRef<boolean>(false);
  const playbackStartedRef = useRef<boolean>(false);
  const playAttemptInFlightRef = useRef<boolean>(false);
  const userMutedExplicitlyRef = useRef<boolean>(false);
  const ytStartedRef = useRef<boolean>(false);
  const ytListeningAckRef = useRef<boolean>(false);
  const ytDurationRef = useRef<number>(0);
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

  const shouldBypassRoute = useMemo(() => {
    if (isPreviewMode) return false;
    if (!pathname) return false;
    return (
      pathname.startsWith('/admin') ||
      pathname.startsWith('/login') ||
      pathname.startsWith('/signup')
    );
  }, [isPreviewMode, pathname]);

  const resetPlaybackState = useCallback(
    (nextSkipSeconds: number) => {
      playbackStartedRef.current = false;
      playAttemptInFlightRef.current = false;
      userMutedExplicitlyRef.current = false;
      ytStartedRef.current = false;
      ytListeningAckRef.current = false;
      ytDurationRef.current = 0;
      clearYouTubeTimers();

      const startYtMuted = shouldStartYouTubeMuted({
        hasUserGesture: isPreviewMode,
        isAppleTouchDevice: detectAppleTouchDevice(),
      });

      setVideoReady(false);
      setIsPlaying(false);
      setHasPlaybackStarted(false);
      setIsBufferingMidPlay(false);
      setAdCompleted(false);
      setBufferProgress(0);
      setDownloadProgress(0);
      setVideoError(null);
      setNeedsTapToPlay(false);
      setProgressPct(0);
      setYtMutedUrl(startYtMuted);
      setIsMuted(startYtMuted);
      setSoundFallbackMuted(startYtMuted);
      setSecondsLeft(Math.max(0, Math.min(30, Math.round(nextSkipSeconds))));
    },
    [clearYouTubeTimers, isPreviewMode]
  );

  // Sync preview config whenever provided
  useEffect(() => {
    if (previewConfig) {
      setConfig(previewConfig);
      resetPlaybackState(previewConfig.skipAfterSeconds ?? 5);
      setVisible(true);
    }
  }, [previewConfig, resetPlaybackState]);

  // Fetch live pre-launch ad config once when visitor opens the website
  useEffect(() => {
    if (isPreviewMode || shouldBypassRoute || !firestore || fetchedOnceRef.current) return;

    let cancelled = false;
    const loadConfig = async () => {
      try {
        const snap = await getDoc(doc(firestore, 'app_settings', 'ad_config'));
        if (cancelled) return;
        fetchedOnceRef.current = true;
        if (!snap.exists()) return;
        const normalized = normalizeAdConfig(snap.data() as Partial<PrelaunchAdConfig>);
        if (!normalized.enabled) return;

        if (normalized.frequency === 'session') {
          try {
            if (sessionStorage.getItem(AD_SHOWN_SESSION_KEY) === 'true') {
              return;
            }
          } catch {
            // ignore storage errors
          }
        }

        let lastShownId: string | null = null;
        try {
          lastShownId = localStorage.getItem(AD_LAST_PLAYED_ID_KEY);
        } catch {
          // ignore storage errors
        }

        const pickedAd = pickRandomMixedAd(normalized.ads, lastShownId);
        if (!pickedAd) return;

        try {
          localStorage.setItem(AD_LAST_PLAYED_ID_KEY, pickedAd.id);
        } catch {
          // ignore storage errors
        }

        const resolvedConfig = adItemToPlayerConfig(pickedAd, normalized.frequency);

        setConfig(resolvedConfig);
        resetPlaybackState(resolvedConfig.skipAfterSeconds);
        setVisible(true);
      } catch (err) {
        console.warn('Could not load pre-launch ad config:', err);
      }
    };

    void loadConfig();
    return () => {
      cancelled = true;
    };
  }, [firestore, isPreviewMode, shouldBypassRoute, resetPlaybackState]);

  // Lock page scroll while full-screen ad is active
  useEffect(() => {
    if (!visible) return;
    document.documentElement.classList.add('overflow-hidden');
    return () => {
      document.documentElement.classList.remove('overflow-hidden');
    };
  }, [visible]);

  // Cleanup timers on unmount
  useEffect(() => () => clearYouTubeTimers(), [clearYouTubeTimers]);

  // Load uploaded video chunks completely into a Blob URL before mounting <video>
  useEffect(() => {
    if (!visible || !config || !firestore) return;
    if (config.sourceType !== 'upload' || !config.videoAttachment?.videoId) {
      setPlayableBlobUrl(null);
      setDownloadingChunks(false);
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;
    playbackStartedRef.current = false;
    setDownloadingChunks(true);
    setDownloadProgress(0);
    setVideoReady(false);
    setIsPlaying(false);
    setHasPlaybackStarted(false);
    setAdCompleted(false);
    setVideoError(null);

    loadAdVideoBlobUrl(firestore, config.videoAttachment, (pct) => {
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
        console.warn('Failed to load uploaded ad video:', err);
        setDownloadingChunks(false);
        setVideoError('Sponsored video could not be loaded.');
      });

    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [visible, config, firestore]);

  const parsedUrlSource = useMemo(() => {
    if (!config || config.sourceType !== 'url') return { kind: 'none' as const };
    return parseAdVideoUrl(config.videoUrl);
  }, [config]);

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
    config?.sourceType === 'upload'
      ? playableBlobUrl
      : parsedUrlSource.kind === 'direct'
      ? parsedUrlSource.src
      : null;

  // Starts direct <video> playback with SOUND ON first; never mutes on AbortError races.
  const beginPlaybackFromStart = useCallback(async () => {
    const vid = videoRef.current;
    if (!vid || playbackStartedRef.current || playAttemptInFlightRef.current) return;
    playAttemptInFlightRef.current = true;
    disableAllVideoCaptions(vid);

    try {
      if (vid.currentTime > 0.25) {
        vid.currentTime = 0;
      }
    } catch {
      // ignore if seek not supported yet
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
          // Strict Low Power Mode -> show branded Play button
        }
      }

      playbackStartedRef.current = false;
      playAttemptInFlightRef.current = false;
      setVideoReady(true);
      setNeedsTapToPlay(true);
      setIsPlaying(false);
    }
  }, []);

  useEffect(() => {
    if (!visible || !directVideoSrc || !videoRef.current) return;
    const vid = videoRef.current;
    playbackStartedRef.current = false;
    playAttemptInFlightRef.current = false;
    setVideoReady(false);
    setIsPlaying(false);
    setHasPlaybackStarted(false);
    setAdCompleted(false);
    disableAllVideoCaptions(vid);
    vid.setAttribute('playsinline', 'true');
    vid.setAttribute('webkit-playsinline', 'true');
    applyVideoSoundState(vid, userMutedExplicitlyRef.current);

    if (vid.readyState >= 2) {
      void beginPlaybackFromStart();
    }
  }, [visible, directVideoSrc, beginPlaybackFromStart]);

  useEffect(() => {
    if (!visible || !directVideoSrc || videoError || adCompleted) return;

    const checkReadyTimer = window.setInterval(() => {
      if (playbackStartedRef.current || playAttemptInFlightRef.current) return;
      const vid = videoRef.current;
      if (vid && vid.readyState >= 2) {
        void beginPlaybackFromStart();
      }
    }, 300);

    const lowPowerKickstartTimer = window.setTimeout(() => {
      if (!playbackStartedRef.current && !playAttemptInFlightRef.current) {
        void beginPlaybackFromStart();
      }
    }, 1000);

    return () => {
      window.clearInterval(checkReadyTimer);
      window.clearTimeout(lowPowerKickstartTimer);
    };
  }, [visible, directVideoSrc, videoError, adCompleted, beginPlaybackFromStart]);

  // Auto-unmute on user tap/click when browser required initial muted autoplay
  useEffect(() => {
    if (!visible || adCompleted || videoError) return;

    const resumeOrUnmute = (ev?: Event) => {
      const target = ev?.target as HTMLElement | null;
      if (target && target.closest('[data-ad-mute-btn="true"], [data-ad-close-btn="true"]')) {
        return;
      }

      if (parsedUrlSource.kind === 'youtube' && ytIframeRef.current) {
        sendYouTubeCommand(ytIframeRef.current, 'playVideo');
        if (soundFallbackMuted && !userMutedExplicitlyRef.current) {
          sendYouTubeCommand(ytIframeRef.current, 'unMute');
          sendYouTubeCommand(ytIframeRef.current, 'setVolume', [100]);
          setIsMuted(false);
          setSoundFallbackMuted(false);
        }
        return;
      }

      const vid = videoRef.current;
      if (!vid) return;
      disableAllVideoCaptions(vid);

      if (vid.paused && !adCompleted) {
        const wantMuted = userMutedExplicitlyRef.current;
        applyVideoSoundState(vid, wantMuted);
        setIsMuted(wantMuted);
        setSoundFallbackMuted(false);
        vid
          .play()
          .then(() => {
            playbackStartedRef.current = true;
            setVideoReady(true);
            setNeedsTapToPlay(false);
            setIsPlaying(true);
          })
          .catch(() => {
            applyVideoSoundState(vid, true);
            setIsMuted(true);
            setSoundFallbackMuted(true);
            void vid.play().catch(() => setNeedsTapToPlay(true));
          });
      } else if (soundFallbackMuted && !userMutedExplicitlyRef.current) {
        applyVideoSoundState(vid, false);
        setIsMuted(false);
        setSoundFallbackMuted(false);
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        resumeOrUnmute();
      }
    };

    window.addEventListener('click', resumeOrUnmute, { passive: true });
    window.addEventListener('touchend', resumeOrUnmute, { passive: true });
    window.addEventListener('keydown', resumeOrUnmute, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('click', resumeOrUnmute);
      window.removeEventListener('touchend', resumeOrUnmute);
      window.removeEventListener('keydown', resumeOrUnmute);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [visible, adCompleted, videoError, parsedUrlSource.kind, soundFallbackMuted]);

  // Listen to YouTube IFrame API events — NEVER reveal paused YouTube UI or fake countdown before playerState === 1!
  useEffect(() => {
    if (!visible || parsedUrlSource.kind !== 'youtube') return;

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
        if (
          typeof payload.info.currentTime === 'number' &&
          ytDurationRef.current > 0 &&
          ytStartedRef.current
        ) {
          setProgressPct(
            Math.min(100, Math.round((payload.info.currentTime / ytDurationRef.current) * 100))
          );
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
        if (!ytMutedUrl && !userMutedExplicitlyRef.current) {
          sendYouTubeCommand(ytIframeRef.current, 'unMute');
          sendYouTubeCommand(ytIframeRef.current, 'setVolume', [100]);
          setIsMuted(false);
          setSoundFallbackMuted(false);
        }
        if (!videoReady) {
          if (ytRevealTimerRef.current) window.clearTimeout(ytRevealTimerRef.current);
          // 800ms mask while playing lets YouTube's transient title fade complete invisibly
          ytRevealTimerRef.current = window.setTimeout(() => {
            setVideoReady(true);
          }, 800);
        }
      } else if (playerState === 3) {
        // Buffering
        if (ytAutoplayFallbackTimerRef.current) {
          window.clearTimeout(ytAutoplayFallbackTimerRef.current);
          ytAutoplayFallbackTimerRef.current = null;
        }
      } else if (playerState === 2) {
        // Paused — re-mask immediately so YouTube's red Play button/title never show, and try resuming
        if (!adCompleted) {
          setIsPlaying(false);
          sendYouTubeCommand(ytIframeRef.current, 'playVideo');
        }
      } else if (playerState === 0) {
        // Ended — immediately mask so YouTube's "More Videos" end screen never shows
        setIsPlaying(false);
        setAdCompleted(true);
        setSecondsLeft(0);
        setProgressPct(100);
      }
    };

    window.addEventListener('message', handleYtMessage);
    return () => window.removeEventListener('message', handleYtMessage);
  }, [visible, parsedUrlSource.kind, videoReady, ytMutedUrl, adCompleted, clearYouTubeTimers]);

  // Countdown timer for YouTube embeds — ticks ONLY while genuinely playing (playerState === 1)
  useEffect(() => {
    if (parsedUrlSource.kind !== 'youtube') return;
    if (!visible || !videoReady || !hasPlaybackStarted || !isPlaying || adCompleted) return;
    if (secondsLeft <= 0) return;

    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);

    return () => window.clearInterval(timer);
  }, [parsedUrlSource.kind, visible, videoReady, hasPlaybackStarted, isPlaying, adCompleted, secondsLeft]);

  const handleClose = useCallback(() => {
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
    if (!isPreviewMode) {
      try {
        sessionStorage.setItem(AD_SHOWN_SESSION_KEY, 'true');
      } catch {
        // ignore storage errors
      }
    }
    setVisible(false);
    onPreviewClose?.();
  }, [clearYouTubeTimers, isPreviewMode, onPreviewClose]);

  const safeAdLink = useMemo(() => sanitizeAdUrl(config?.adLink), [config?.adLink]);
  const displayDomain = useMemo(() => extractDisplayDomain(safeAdLink), [safeAdLink]);
  const isInternalLink = safeAdLink.startsWith('/');

  const handleInternalRedirect = useCallback(() => {
    if (!safeAdLink || !isInternalLink) return;
    handleClose();
    router.push(safeAdLink);
  }, [safeAdLink, isInternalLink, handleClose, router]);

  const handleEnableSound = useCallback(
    (e?: React.MouseEvent) => {
      e?.stopPropagation();
      userMutedExplicitlyRef.current = false;
      setIsMuted(false);
      setSoundFallbackMuted(false);
      if (videoRef.current) {
        applyVideoSoundState(videoRef.current, false);
        if (videoRef.current.paused && !adCompleted) {
          void videoRef.current.play().catch(() => undefined);
        }
      }
      if (ytIframeRef.current) {
        sendYouTubeCommand(ytIframeRef.current, 'unMute');
        sendYouTubeCommand(ytIframeRef.current, 'setVolume', [100]);
        sendYouTubeCommand(ytIframeRef.current, 'playVideo');
      }
    },
    [adCompleted]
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
          if (!next && videoRef.current.paused && !adCompleted) {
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
    [adCompleted]
  );

  const handleManualPlay = useCallback((e?: React.MouseEvent) => {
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
  }, [parsedUrlSource.kind]);

  const handleVideoBufferProgress = useCallback(
    (el: HTMLVideoElement) => {
      disableAllVideoCaptions(el);
      if (!el.duration || !Number.isFinite(el.duration) || el.duration <= 0) return;
      if (el.buffered.length > 0) {
        const bufferedEnd = el.buffered.end(el.buffered.length - 1);
        const pct = Math.min(100, Math.round((bufferedEnd / el.duration) * 100));
        setBufferProgress(pct);
        if (el.readyState >= 2 && !playbackStartedRef.current && !playAttemptInFlightRef.current) {
          void beginPlaybackFromStart();
        }
      }
    },
    [beginPlaybackFromStart]
  );

  if (!visible || !config || typeof document === 'undefined') return null;

  const configuredSkipSeconds = Math.max(
    0,
    Math.min(30, Math.round(config.skipAfterSeconds ?? 5))
  );

  const ytFrameVisible = isYouTubeFrameVisible({
    videoReady,
    isPlaying,
    isCompleted: adCompleted,
    hasError: Boolean(videoError),
  });

  const isPreparingVideo = !videoError && !needsTapToPlay && (downloadingChunks || !videoReady);
  const combinedLoadPercent =
    config.sourceType === 'upload'
      ? downloadingChunks
        ? Math.round(downloadProgress * 0.85)
        : Math.max(85, Math.min(99, 85 + Math.round(bufferProgress * 0.14)))
      : bufferProgress;

  const canSkipDuringPlayback =
    !adCompleted &&
    !videoError &&
    videoReady &&
    hasPlaybackStarted &&
    !isBufferingMidPlay &&
    secondsLeft <= 0;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Sponsored Pre-Launch Video Advertisement"
      className="fixed inset-0 z-[200] flex h-[100dvh] w-full max-w-[100vw] flex-col overflow-hidden bg-neutral-950 text-white select-none animate-in fade-in-0 duration-300"
    >
      {/* Row 1: Top Controls Bar */}
      <div className="relative z-20 flex w-full shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-neutral-950/95 px-3 pb-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] sm:px-6 sm:py-3.5">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="shrink-0 rounded-sm bg-amber-400 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-neutral-950">
            Ad
          </span>
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-white">
              {config.brandName || 'Sponsored'}
              {isPreviewMode ? ' (Preview)' : ''}
              {adCompleted ? ' · Done' : ''}
            </p>
            {displayDomain && (
              <p className="truncate text-[11px] text-white/65">{displayDomain}</p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {videoReady && !videoError && !adCompleted && (
            <button
              type="button"
              data-ad-mute-btn="true"
              onClick={handleToggleMute}
              className={
                soundFallbackMuted && isMuted
                  ? 'inline-flex h-9 items-center gap-1 rounded-md border border-amber-400/60 bg-amber-400 px-2.5 text-[11px] font-bold text-neutral-950 shadow-md transition hover:bg-amber-300 sm:h-10 sm:px-3 sm:text-xs'
                  : 'flex h-9 w-9 items-center justify-center rounded-md border border-white/20 bg-white/10 text-white transition hover:bg-white/20 sm:h-10 sm:w-10'
              }
              aria-label={isMuted ? 'Enable ad sound' : 'Mute ad sound'}
              title={isMuted ? 'Enable Sound' : 'Mute'}
            >
              {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              {soundFallbackMuted && isMuted && <span className="hidden sm:inline">Sound</span>}
            </button>
          )}

          {adCompleted || videoError ? (
            <button
              type="button"
              data-ad-close-btn="true"
              onClick={handleClose}
              aria-label="Close ad and enter website"
              title="Close"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-white/40 bg-white text-neutral-950 shadow-lg transition hover:scale-105 hover:bg-amber-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 sm:h-10 sm:w-10"
            >
              <X className="h-4 w-4 stroke-[2.5] sm:h-5 sm:w-5" />
            </button>
          ) : canSkipDuringPlayback ? (
            <button
              type="button"
              data-ad-close-btn="true"
              onClick={handleClose}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-white/30 bg-white px-3 text-xs font-bold text-neutral-950 shadow-lg transition hover:bg-amber-300 whitespace-nowrap sm:h-10 sm:px-4"
            >
              <span>Skip Ad</span>
              <FastForward className="h-3.5 w-3.5" />
            </button>
          ) : isPreparingVideo || !hasPlaybackStarted ? (
            <div className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-white/20 bg-black/60 px-2.5 text-[11px] font-semibold text-white/80 whitespace-nowrap sm:h-10 sm:px-3.5 sm:text-xs">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
              <span>Loading...</span>
            </div>
          ) : (
            <div className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-white/20 bg-black/60 px-2.5 text-[11px] font-semibold text-white/90 tabular-nums whitespace-nowrap sm:h-10 sm:px-3.5 sm:text-xs">
              <span>Skip in {secondsLeft}s</span>
            </div>
          )}

          {isPreviewMode && !adCompleted && !videoError && (
            <button
              type="button"
              data-ad-close-btn="true"
              onClick={handleClose}
              aria-label="Close preview"
              title="Exit Preview"
              className="flex h-9 w-9 items-center justify-center rounded-md border border-white/20 bg-white/10 text-white/80 hover:bg-white/20 hover:text-white sm:h-10 sm:w-10"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Row 2: Strictly Contained Responsive Video Stage */}
      <div className="relative flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden bg-black px-2 py-2 sm:px-6 sm:py-4">
        {videoError ? (
          <div className="flex max-w-md flex-col items-center gap-4 px-4 text-center">
            <p className="text-xs font-semibold uppercase tracking-widest text-amber-400">
              {config.brandName || 'Sponsored'}
            </p>
            <h2 className="font-headline text-xl font-bold text-white sm:text-2xl">
              {config.headline || 'Featured Promotion'}
            </h2>
            <p className="text-xs text-white/60">{videoError}</p>
            <button
              type="button"
              onClick={handleClose}
              className="mt-2 inline-flex items-center gap-2 rounded-md bg-white px-5 py-2.5 text-sm font-semibold text-neutral-950 transition hover:bg-white/90"
            >
              Continue to Stay Nest Kolkata
            </button>
          </div>
        ) : parsedUrlSource.kind === 'youtube' ? (
          <div className="relative aspect-video max-h-full w-[min(100%,calc((100dvh-11rem)*16/9))] max-w-full overflow-hidden rounded-lg bg-black shadow-2xl">
            {/* Contained overscan crop inside overflow-hidden 16:9 frame hides 100% of YouTube title/channel/logo bars */}
            <iframe
              ref={ytIframeRef}
              key={youtubeEmbedSrc}
              src={youtubeEmbedSrc}
              title="Sponsored Video"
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
                  // If even mute=1 didn't start after 3.5s (e.g. strict Low Power Mode), show our branded Play button (never YouTube's)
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

            {/* Solid cover when YouTube is paused, loading, or ended so YouTube chrome / end-cards NEVER appear */}
            {!ytFrameVisible && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-neutral-950 px-6 text-center">
                {adCompleted ? (
                  <>
                    <p className="text-xs font-bold uppercase tracking-widest text-amber-400">
                      {config.brandName || 'Sponsored'}
                    </p>
                    <h3 className="font-headline text-lg font-bold text-white sm:text-xl">
                      {config.headline || 'Promotion Complete'}
                    </h3>
                    <button
                      type="button"
                      onClick={handleClose}
                      className="mt-1 inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-bold text-neutral-950 shadow-lg transition hover:bg-amber-300"
                    >
                      Continue to Stay Nest Kolkata
                    </button>
                  </>
                ) : needsTapToPlay ? (
                  <button
                    type="button"
                    onClick={handleManualPlay}
                    className="inline-flex items-center gap-2.5 rounded-full bg-amber-400 px-6 py-3 text-sm font-bold text-neutral-950 shadow-2xl transition hover:bg-amber-300"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    Play Ad with Sound
                  </button>
                ) : (
                  <>
                    <Loader2 className="h-9 w-9 animate-spin text-amber-400" />
                    <p className="text-sm font-medium text-white/90">Starting sponsored video...</p>
                  </>
                )}
              </div>
            )}

            {ytFrameVisible &&
              safeAdLink &&
              !(soundFallbackMuted && isMuted) &&
              (isInternalLink ? (
                <button
                  type="button"
                  onClick={handleInternalRedirect}
                  aria-label={`Open ${config.ctaText || 'Ad Offer'}`}
                  className="absolute inset-0 z-10 cursor-pointer bg-transparent"
                />
              ) : (
                <a
                  href={safeAdLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Open ${config.ctaText || 'Ad Offer'}`}
                  className="absolute inset-0 z-10 block cursor-pointer bg-transparent"
                />
              ))}
          </div>
        ) : directVideoSrc ? (
          <div className="relative flex h-full w-full max-h-full max-w-full items-center justify-center overflow-hidden">
            <video
              ref={videoRef}
              src={directVideoSrc}
              playsInline
              preload="auto"
              disablePictureInPicture
              controlsList="nodownload nofullscreen noremoteplayback"
              onProgress={(e) => handleVideoBufferProgress(e.currentTarget)}
              onLoadedMetadata={(e) => {
                disableAllVideoCaptions(e.currentTarget);
                handleVideoBufferProgress(e.currentTarget);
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
              onPause={() => {
                if (playbackStartedRef.current && !adCompleted) {
                  setIsPlaying(false);
                }
              }}
              onWaiting={() => {
                if (playbackStartedRef.current) {
                  setIsBufferingMidPlay(true);
                }
              }}
              onTimeUpdate={(e) => {
                const el = e.currentTarget;
                if (!playbackStartedRef.current) return;

                if (el.currentTime > 0.05 && !el.paused) {
                  setHasPlaybackStarted(true);
                  setIsBufferingMidPlay(false);
                }

                const remaining = Math.max(
                  0,
                  Math.ceil(configuredSkipSeconds - el.currentTime)
                );
                setSecondsLeft(remaining);

                if (
                  el.duration &&
                  Number.isFinite(el.duration) &&
                  el.duration > 0
                ) {
                  setProgressPct(
                    Math.min(100, Math.round((el.currentTime / el.duration) * 100))
                  );
                }
              }}
              onEnded={() => {
                setIsPlaying(false);
                setIsBufferingMidPlay(false);
                setSecondsLeft(0);
                setProgressPct(100);
                setAdCompleted(true);
              }}
              onError={() =>
                setVideoError('Unable to play this video source in the browser.')
              }
              className={`h-full w-full max-h-full max-w-full object-contain transition-opacity duration-300 ${
                videoReady ? 'opacity-100' : 'opacity-0'
              }`}
            />

            {videoReady &&
              safeAdLink &&
              !needsTapToPlay &&
              !(soundFallbackMuted && isMuted) &&
              (isInternalLink ? (
                <button
                  type="button"
                  onClick={handleInternalRedirect}
                  aria-label={`Visit ${config.brandName || 'sponsor link'}`}
                  className="absolute inset-0 z-10 cursor-pointer bg-transparent"
                />
              ) : (
                <a
                  href={safeAdLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Visit ${config.brandName || 'sponsor link'}`}
                  className="absolute inset-0 z-10 block cursor-pointer bg-transparent"
                />
              ))}

            {videoReady && needsTapToPlay && !adCompleted && (
              <button
                type="button"
                onClick={handleManualPlay}
                className="absolute z-20 flex items-center gap-2.5 rounded-full bg-amber-400 px-5 py-3 text-sm font-bold text-neutral-950 shadow-2xl transition hover:bg-amber-300"
              >
                <Play className="h-4 w-4 fill-current" />
                Play Ad with Sound
              </button>
            )}
          </div>
        ) : null}

        {videoReady && !videoError && !needsTapToPlay && !adCompleted && soundFallbackMuted && isMuted && (
          <button
            type="button"
            onClick={handleEnableSound}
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
              Loading sponsored video
              {combinedLoadPercent > 0 ? ` (${combinedLoadPercent}%)` : '...'}
            </p>
            <progress
              value={combinedLoadPercent}
              max={100}
              className="h-1.5 w-48 max-w-full overflow-hidden rounded-full bg-white/15 [&::-webkit-progress-bar]:bg-white/15 [&::-webkit-progress-value]:bg-amber-400 [&::-moz-progress-bar]:bg-amber-400"
            />
          </div>
        )}

        {videoReady && isBufferingMidPlay && !videoError && !adCompleted && (
          <div className="pointer-events-none absolute inset-0 z-[15] flex items-center justify-center bg-black/35">
            <Loader2 className="h-8 w-8 animate-spin text-amber-400" />
          </div>
        )}
      </div>

      {/* Row 3: Bottom Info, Redirect CTA & Progress Bar */}
      <div className="relative z-20 w-full shrink-0 border-t border-white/10 bg-neutral-950/95 pb-[env(safe-area-inset-bottom)]">
        <div className="flex flex-col gap-2.5 px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-3.5">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[10px] font-semibold uppercase tracking-wider text-amber-400 sm:text-[11px]">
              {adCompleted ? 'Sponsored Promotion · Tap × above to continue' : 'Sponsored Promotion'}
            </p>
            <h2 className="mt-0.5 truncate font-headline text-sm font-bold text-white sm:text-lg">
              {config.headline || config.brandName || 'Featured Offer'}
            </h2>
            {safeAdLink && (
              <p className="truncate text-[11px] text-white/65">
                Tap to explore{displayDomain ? ` · ${displayDomain}` : ''}
              </p>
            )}
          </div>

          {safeAdLink &&
            (isInternalLink ? (
              <button
                type="button"
                onClick={handleInternalRedirect}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md bg-amber-400 px-4 py-2 text-xs font-bold text-neutral-950 shadow-lg transition hover:bg-amber-300 whitespace-nowrap sm:px-5 sm:py-2.5 sm:text-sm"
              >
                <span>{config.ctaText || 'Visit Offer'}</span>
                <ArrowUpRight className="h-4 w-4" />
              </button>
            ) : (
              <a
                href={safeAdLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md bg-amber-400 px-4 py-2 text-xs font-bold text-neutral-950 shadow-lg transition hover:bg-amber-300 whitespace-nowrap sm:px-5 sm:py-2.5 sm:text-sm"
              >
                <span>{config.ctaText || 'Visit Offer'}</span>
                <ArrowUpRight className="h-4 w-4" />
              </a>
            ))}
        </div>

        <progress
          value={progressPct}
          max={100}
          aria-label="Ad playback progress"
          className="block h-1.5 w-full appearance-none bg-white/20 [&::-webkit-progress-bar]:bg-white/20 [&::-webkit-progress-value]:bg-amber-400 [&::-moz-progress-bar]:bg-amber-400"
        />
      </div>
    </div>,
    document.body
  );
}
