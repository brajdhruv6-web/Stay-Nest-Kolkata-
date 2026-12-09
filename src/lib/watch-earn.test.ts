import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyAutoplayError,
  computeFullVideoWatchProgress,
  isYouTubeFrameVisible,
  shouldStartYouTubeMuted,
} from './ad-pool';
import {
  computeAdjustedCoinBalance,
  DEFAULT_COIN_PLANS,
  evaluateCoinPlanRedemption,
  evaluateWatchEligibility,
  normalizeRewardVideo,
  normalizeWatchEarnConfig,
  resolveRewardVideoThumbnail,
  sanitizeThumbnailUrl,
} from './watch-earn';

test('normalizeWatchEarnConfig returns defaults and applies developer custom coin prices', () => {
  const defaults = normalizeWatchEarnConfig(null);
  assert.equal(defaults.enabled, true);
  assert.equal(defaults.plans['1 Week Plan'].coins, 500);
  assert.equal(defaults.videos.length, 1);

  const custom = normalizeWatchEarnConfig({
    dailyWatchLimit: 15,
    plans: {
      ...DEFAULT_COIN_PLANS,
      'Daily Pass': {
        ...DEFAULT_COIN_PLANS['Daily Pass'],
        coins: 90,
      },
      '1 Week Plan': {
        ...DEFAULT_COIN_PLANS['1 Week Plan'],
        coins: 750,
        enabled: false,
      },
    },
  });

  assert.equal(custom.dailyWatchLimit, 15);
  assert.equal(custom.plans['Daily Pass'].coins, 90);
  assert.equal(custom.plans['1 Week Plan'].coins, 750);
  assert.equal(custom.plans['1 Week Plan'].enabled, false);
});

test('computeAdjustedCoinBalance sends and deducts coins while clamping at zero', () => {
  assert.deepEqual(computeAdjustedCoinBalance(100, 250), {
    nextCoins: 350,
    appliedDelta: 250,
  });
  assert.deepEqual(computeAdjustedCoinBalance(80, -150), {
    nextCoins: 0,
    appliedDelta: -80,
  });
  assert.deepEqual(computeAdjustedCoinBalance(undefined, 50), {
    nextCoins: 50,
    appliedDelta: 50,
  });
});

test('evaluateCoinPlanRedemption validates balance, disabled state, and expiry stacking', () => {
  const now = new Date('2026-12-08T10:00:00Z');
  const insufficient = evaluateCoinPlanRedemption({
    userCoins: 100,
    plan: DEFAULT_COIN_PLANS['Daily Pass'],
    now,
  });
  assert.equal(insufficient.canRedeem, false);
  assert.match(insufficient.reason || '', /50 more coins/);

  const valid = evaluateCoinPlanRedemption({
    userCoins: 400,
    plan: DEFAULT_COIN_PLANS['3 Days'],
    now,
  });
  assert.equal(valid.canRedeem, true);
  assert.equal(valid.remainingCoins, 80);
  assert.equal(
    valid.newExpiryDate.getTime(),
    now.getTime() + 3 * 24 * 60 * 60 * 1000
  );

  // Extends from existing future expiry when already active
  const existingExpiry = new Date('2026-12-10T10:00:00Z');
  const stacked = evaluateCoinPlanRedemption({
    userCoins: 600,
    plan: DEFAULT_COIN_PLANS['1 Week Plan'],
    currentExpiry: existingExpiry,
    now,
  });
  assert.equal(stacked.canRedeem, true);
  assert.equal(
    stacked.newExpiryDate.getTime(),
    existingExpiry.getTime() + 7 * 24 * 60 * 60 * 1000
  );
});

test('evaluateWatchEligibility resets daily count on new day and enforces limit', () => {
  const freshDay = evaluateWatchEligibility({
    todayKey: '2026-12-08',
    lastWatchDate: '2026-12-07',
    watchCountToday: 10,
    dailyLimit: 10,
  });
  assert.equal(freshDay.canWatch, true);
  assert.equal(freshDay.usedToday, 0);
  assert.equal(freshDay.remainingToday, 10);

  const capped = evaluateWatchEligibility({
    todayKey: '2026-12-08',
    lastWatchDate: '2026-12-08',
    watchCountToday: 10,
    dailyLimit: 10,
  });
  assert.equal(capped.canWatch, false);
  assert.equal(capped.remainingToday, 0);
});

test('resolveRewardVideoThumbnail resolves custom, bundled, YouTube, and direct MP4 thumbnails', () => {
  // Custom HTTPS thumbnail wins
  assert.deepEqual(
    resolveRewardVideoThumbnail({
      sourceType: 'url',
      videoUrl: 'https://example.com/ad.mp4',
      thumbnailUrl: 'https://cdn.example.com/poster.jpg',
    }),
    { kind: 'image', src: 'https://cdn.example.com/poster.jpg' }
  );

  // Bundled Stay Nest video maps automatically to its extracted poster JPEG
  assert.deepEqual(
    resolveRewardVideoThumbnail({
      sourceType: 'url',
      videoUrl: '/videos/stay-nest-kolkata-15s-ad.mp4',
      thumbnailUrl: '',
    }),
    { kind: 'image', src: '/videos/stay-nest-kolkata-15s-thumb.jpg' }
  );

  // YouTube link derives standard YouTube thumbnail URL
  assert.deepEqual(
    resolveRewardVideoThumbnail({
      sourceType: 'url',
      videoUrl: 'https://youtu.be/dQw4w9WgXcQ',
      thumbnailUrl: '',
    }),
    { kind: 'image', src: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg' }
  );

  // Arbitrary direct MP4 falls back to live video-frame preview
  assert.deepEqual(
    resolveRewardVideoThumbnail({
      sourceType: 'url',
      videoUrl: 'https://cdn.example.com/promo.mp4',
      thumbnailUrl: '',
    }),
    { kind: 'video-frame', src: 'https://cdn.example.com/promo.mp4' }
  );

  // Unsafe javascript: thumbnail is rejected
  assert.equal(sanitizeThumbnailUrl('javascript:alert(1)'), '');

  // Compact JPEG data URL from uploaded video is accepted
  const tinyDataUrl = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';
  assert.equal(sanitizeThumbnailUrl(tinyDataUrl), tinyDataUrl);

  // normalizeRewardVideo fills bundled thumbnail automatically
  const normalized = normalizeRewardVideo({
    title: 'Promo',
    sourceType: 'url',
    videoUrl: '/videos/stay-nest-kolkata-15s-ad.mp4',
  });
  assert.equal(normalized.thumbnailUrl, '/videos/stay-nest-kolkata-15s-thumb.jpg');
});

test('classifyAutoplayError distinguishes AbortError from NotAllowedError', () => {
  const abortErr = Object.assign(new Error('The play() request was interrupted by a new load request.'), {
    name: 'AbortError',
  });
  const notAllowedErr = Object.assign(new Error("play() failed because the user didn't interact"), {
    name: 'NotAllowedError',
  });
  const unknownErr = new Error('Decode failure');

  assert.equal(classifyAutoplayError(abortErr), 'retry-unmuted');
  assert.equal(classifyAutoplayError(notAllowedErr), 'mute-fallback');
  assert.equal(classifyAutoplayError(unknownErr), 'failed');
});

test('shouldStartYouTubeMuted starts muted on page-load prelaunch and iPad/iOS for instant autoplay', () => {
  assert.equal(shouldStartYouTubeMuted({ hasUserGesture: false, isAppleTouchDevice: false }), true);
  assert.equal(shouldStartYouTubeMuted({ hasUserGesture: true, isAppleTouchDevice: true }), true);
  assert.equal(shouldStartYouTubeMuted({ hasUserGesture: true, isAppleTouchDevice: false }), false);
});

test('isYouTubeFrameVisible hides YouTube chrome unless actively playing', () => {
  assert.equal(
    isYouTubeFrameVisible({ videoReady: true, isPlaying: true, isCompleted: false, hasError: false }),
    true
  );
  assert.equal(
    isYouTubeFrameVisible({ videoReady: true, isPlaying: false, isCompleted: false, hasError: false }),
    false
  );
  assert.equal(
    isYouTubeFrameVisible({ videoReady: true, isPlaying: true, isCompleted: true, hasError: false }),
    false
  );
  assert.equal(
    isYouTubeFrameVisible({ videoReady: false, isPlaying: true, isCompleted: false, hasError: false }),
    false
  );
});

test('computeFullVideoWatchProgress strictly requires full video end before unlocking coins', () => {
  const mid = computeFullVideoWatchProgress({ currentTime: 15, duration: 40 });
  assert.equal(mid.isComplete, false);
  assert.equal(mid.secondsLeft, 25);
  assert.equal(mid.progressPct, 38);

  const almost = computeFullVideoWatchProgress({ currentTime: 39.1, duration: 40 });
  assert.equal(almost.isComplete, false);
  assert.equal(almost.secondsLeft, 1);

  const finished = computeFullVideoWatchProgress({ currentTime: 39.8, duration: 40 });
  assert.equal(finished.isComplete, true);
  assert.equal(finished.secondsLeft, 0);
  assert.equal(finished.progressPct, 100);

  const byEnded = computeFullVideoWatchProgress({ currentTime: 30, duration: 40, ended: true });
  assert.equal(byEnded.isComplete, true);
  assert.equal(byEnded.progressPct, 100);
});


