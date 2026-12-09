import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { mockProperties } from './mock-data';
import { PlaceHolderImages } from './placeholder-images';
import { KOLKATA_CENTER, calculateDistanceKm, resolvePropertyCoordinates } from './geo';

const imageMap = new Map(PlaceHolderImages.map((img) => [img.id, img.imageUrl]));

function resolveUrl(id: string): string {
  const url = imageMap.get(id);
  assert.ok(url, `Expected placeholder image mapping for "${id}"`);
  return url;
}

describe('mockProperties diverse hotel & PG room images', () => {
  it('maps every demo property image to an existing local room photograph', () => {
    const publicDir = path.join(process.cwd(), 'public');
    for (const prop of mockProperties) {
      assert.ok(prop.images.length >= 2, `Property ${prop.id} should have at least 2 images`);
      const primaryUrl = resolveUrl(prop.images[0]);
      const secondaryUrl = resolveUrl(prop.images[1]);
      assert.ok(
        primaryUrl.startsWith('/images/demo-rooms/'),
        `Expected local demo room photo for ${prop.id}, got ${primaryUrl}`
      );
      assert.notEqual(
        primaryUrl,
        secondaryUrl,
        `Property ${prop.id} primary and secondary images should be different`
      );
      const diskPath = path.join(publicDir, primaryUrl.replace(/^\//, ''));
      assert.ok(fs.existsSync(diskPath), `Missing image asset on disk: ${diskPath}`);
    }
  });

  it('gives the first 12 homepage-ordered demo properties 12 completely unique room photos', () => {
    const sorted = [...mockProperties].sort((a, b) => {
      const ca = resolvePropertyCoordinates(a);
      const cb = resolvePropertyCoordinates(b);
      const da = ca ? calculateDistanceKm(KOLKATA_CENTER.lat, KOLKATA_CENTER.lng, ca.lat, ca.lng) : Infinity;
      const db = cb ? calculateDistanceKm(KOLKATA_CENTER.lat, KOLKATA_CENTER.lng, cb.lat, cb.lng) : Infinity;
      return Math.abs(da - db) > 0.05 ? da - db : 0;
    });

    const first12Urls = sorted.slice(0, 12).map((p) => resolveUrl(p.images[0]));
    const uniqueCount = new Set(first12Urls).size;
    assert.equal(uniqueCount, 12, `Expected 12 unique room images in top 12 cards, got ${uniqueCount}`);
  });

  it('never repeats the same room photo within any 6-card sliding window on the homepage grid', () => {
    const sorted = [...mockProperties].sort((a, b) => {
      const ca = resolvePropertyCoordinates(a);
      const cb = resolvePropertyCoordinates(b);
      const da = ca ? calculateDistanceKm(KOLKATA_CENTER.lat, KOLKATA_CENTER.lng, ca.lat, ca.lng) : Infinity;
      const db = cb ? calculateDistanceKm(KOLKATA_CENTER.lat, KOLKATA_CENTER.lng, cb.lat, cb.lng) : Infinity;
      return Math.abs(da - db) > 0.05 ? da - db : 0;
    });

    for (let i = 0; i <= sorted.length - 6; i++) {
      const windowUrls = sorted.slice(i, i + 6).map((p) => resolveUrl(p.images[0]));
      assert.equal(
        new Set(windowUrls).size,
        6,
        `Duplicate room photo found in homepage 6-card window starting at index ${i}`
      );
    }
  });
});
