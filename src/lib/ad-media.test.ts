import test from 'node:test';
import assert from 'node:assert/strict';
import {
  adItemToPlayerConfig,
  getPlayableActiveAds,
  normalizeAdConfig,
  parseAdVideoUrl,
  pickRandomMixedAd,
  type PrelaunchAdItem,
} from './ad-pool';

const sampleAds: PrelaunchAdItem[] = [
  {
    id: 'ad-1',
    enabled: true,
    sourceType: 'url',
    videoUrl: 'https://cdn.example.com/promo-1.mp4',
    videoAttachment: null,
    adLink: 'https://example.com/1',
    brandName: 'Brand One',
    headline: 'Headline One',
    ctaText: 'Explore 1',
    skipAfterSeconds: 5,
  },
  {
    id: 'ad-2',
    enabled: true,
    sourceType: 'url',
    videoUrl: 'https://youtu.be/dQw4w9WgXcQ',
    videoAttachment: null,
    adLink: '/pricing',
    brandName: 'Brand Two',
    headline: 'Headline Two',
    ctaText: 'Explore 2',
    skipAfterSeconds: 3,
  },
  {
    id: 'ad-3',
    enabled: false,
    sourceType: 'url',
    videoUrl: 'https://cdn.example.com/promo-3.mp4',
    videoAttachment: null,
    adLink: 'https://example.com/3',
    brandName: 'Paused Brand',
    headline: 'Paused Ad',
    ctaText: 'Paused',
    skipAfterSeconds: 5,
  },
  {
    id: 'ad-4',
    enabled: true,
    sourceType: 'upload',
    videoUrl: '',
    videoAttachment: {
      videoId: 'ad_vid_123',
      fileName: 'clip.mp4',
      fileSize: 1024000,
      mimeType: 'video/mp4',
      totalChunks: 3,
      uploadedAt: 1700000000000,
    },
    adLink: 'https://example.com/4',
    brandName: 'Uploaded Brand',
    headline: 'Uploaded Clip',
    ctaText: 'Open',
    skipAfterSeconds: 6,
  },
];

test('normalizeAdConfig migrates legacy single-ad document into 1-item ads pool', () => {
  const normalized = normalizeAdConfig({
    enabled: true,
    sourceType: 'url',
    videoUrl: 'https://cdn.example.com/legacy.mp4',
    adLink: '/pricing',
    brandName: 'Legacy Partner',
    headline: 'Legacy Promo',
    ctaText: 'View',
    skipAfterSeconds: 7,
    frequency: 'always',
  });

  assert.equal(normalized.enabled, true);
  assert.equal(normalized.frequency, 'always');
  assert.equal(normalized.mixMode, 'random');
  assert.equal(normalized.ads.length, 1);
  assert.equal(normalized.ads[0].id, 'legacy_primary_ad');
  assert.equal(normalized.ads[0].brandName, 'Legacy Partner');
  assert.equal(normalized.ads[0].skipAfterSeconds, 7);
});

test('getPlayableActiveAds filters out disabled and unplayable entries', () => {
  const playable = getPlayableActiveAds([
    ...sampleAds,
    {
      id: 'ad-broken',
      enabled: true,
      sourceType: 'url',
      videoUrl: 'javascript:alert(1)',
      videoAttachment: null,
      adLink: '',
      brandName: 'Bad',
      headline: 'Bad',
      ctaText: 'Bad',
      skipAfterSeconds: 5,
    },
  ]);

  assert.deepEqual(
    playable.map((a) => a.id),
    ['ad-1', 'ad-2', 'ad-4']
  );
});

test('pickRandomMixedAd avoids repeating the last played ad when 2+ active ads exist', () => {
  for (let r = 0; r < 10; r++) {
    const picked = pickRandomMixedAd(sampleAds, 'ad-1', () => r / 10);
    assert.ok(picked);
    assert.notEqual(picked.id, 'ad-1');
    assert.ok(picked.id === 'ad-2' || picked.id === 'ad-4');
  }
});

test('pickRandomMixedAd plays the only active ad when pool has 1 active item', () => {
  const singleOnly = [sampleAds[0], sampleAds[2]];
  const picked = pickRandomMixedAd(singleOnly, 'ad-1', () => 0.5);
  assert.equal(picked?.id, 'ad-1');
});

test('adItemToPlayerConfig maps selected pool item cleanly for PrelaunchAdPlayer', () => {
  const playerCfg = adItemToPlayerConfig(sampleAds[3], 'session');
  assert.equal(playerCfg.enabled, true);
  assert.equal(playerCfg.sourceType, 'upload');
  assert.equal(playerCfg.videoAttachment?.videoId, 'ad_vid_123');
  assert.equal(playerCfg.frequency, 'session');
  assert.equal(playerCfg.skipAfterSeconds, 6);
});

test('parseAdVideoUrl builds clean YouTube no-cookie URL with sound on and captions disabled', () => {
  const parsed = parseAdVideoUrl('https://youtu.be/dQw4w9WgXcQ');
  assert.equal(parsed.kind, 'youtube');
  if (parsed.kind === 'youtube') {
    assert.ok(parsed.embedUrl.startsWith('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?'));
    const url = new URL(parsed.embedUrl);
    assert.equal(url.searchParams.get('autoplay'), '1');
    assert.equal(url.searchParams.get('mute'), '0');
    assert.equal(url.searchParams.get('cc_load_policy'), '0');
    assert.equal(url.searchParams.get('iv_load_policy'), '3');
    assert.equal(url.searchParams.get('controls'), '0');
    assert.equal(url.searchParams.get('enablejsapi'), '1');
  }
});
