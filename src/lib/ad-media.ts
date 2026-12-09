'use client';

import {
  deleteDoc,
  doc,
  Firestore,
  getDoc,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import type { AdVideoAttachment } from './ad-pool';

export * from './ad-pool';

export const AD_VIDEO_CHUNK_BYTES = 450 * 1024; // ~600 KB base64 per doc (well under 1 MB Firestore limit)
export const MAX_AD_VIDEO_BYTES = 25 * 1024 * 1024; // 25 MB max direct device upload

export const ALLOWED_AD_VIDEO_EXTENSIONS = ['.mp4', '.webm', '.mov', '.m4v', '.ogv'];
export const ALLOWED_AD_VIDEO_MIMES = [
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/ogg',
  'video/x-m4v',
];

export function formatVideoBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

function base64ToUint8(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function validateAdVideoFile(file: File): { valid: boolean; error?: string } {
  const lowerName = file.name.toLowerCase();
  const hasAllowedExt = ALLOWED_AD_VIDEO_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  const hasAllowedMime = file.type ? ALLOWED_AD_VIDEO_MIMES.includes(file.type.toLowerCase()) : false;

  if (!hasAllowedExt && !hasAllowedMime) {
    return {
      valid: false,
      error: 'Please upload a valid video file (MP4, WebM, MOV, or OGG).',
    };
  }
  if (file.size === 0) {
    return { valid: false, error: 'The selected video file is empty.' };
  }
  if (file.size > MAX_AD_VIDEO_BYTES) {
    return {
      valid: false,
      error: `Video is too large (${formatVideoBytes(file.size)}). Maximum direct upload size is ${formatVideoBytes(MAX_AD_VIDEO_BYTES)}. For larger videos, paste a direct video URL instead.`,
    };
  }
  return { valid: true };
}

/**
 * Splits a device-uploaded ad video into ~450 KB binary chunks and stores them
 * in Firestore `ad_video_chunks/{videoId}_chunk_{index}` in parallel batches of 4.
 */
export async function uploadAdVideoFile(
  firestore: Firestore,
  file: File,
  onProgress?: (percent: number) => void
): Promise<AdVideoAttachment> {
  const validation = validateAdVideoFile(file);
  if (!validation.valid) {
    throw new Error(validation.error || 'Invalid video file.');
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const totalChunks = Math.ceil(bytes.length / AD_VIDEO_CHUNK_BYTES);
  const videoId = `ad_vid_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const mimeType =
    file.type ||
    (file.name.toLowerCase().endsWith('.webm')
      ? 'video/webm'
      : file.name.toLowerCase().endsWith('.mov')
      ? 'video/quicktime'
      : 'video/mp4');

  const BATCH_SIZE = 4;
  let completed = 0;

  for (let start = 0; start < totalChunks; start += BATCH_SIZE) {
    const batchPromises: Promise<void>[] = [];
    const end = Math.min(start + BATCH_SIZE, totalChunks);

    for (let i = start; i < end; i++) {
      const slice = bytes.subarray(i * AD_VIDEO_CHUNK_BYTES, (i + 1) * AD_VIDEO_CHUNK_BYTES);
      const base64Data = uint8ToBase64(slice);
      const chunkDocRef = doc(firestore, 'ad_video_chunks', `${videoId}_chunk_${i}`);

      batchPromises.push(
        setDoc(chunkDocRef, {
          videoId,
          index: i,
          totalChunks,
          fileName: file.name,
          mimeType,
          data: base64Data,
          createdAt: serverTimestamp(),
        }).then(() => {
          completed += 1;
          onProgress?.(Math.round((completed / totalChunks) * 100));
        })
      );
    }

    await Promise.all(batchPromises);
  }

  return {
    videoId,
    fileName: file.name,
    fileSize: file.size,
    mimeType,
    totalChunks,
    uploadedAt: Date.now(),
  };
}

/**
 * Downloads chunked ad video from Firestore and returns a playable Blob Object URL.
 * Caller is responsible for calling URL.revokeObjectURL() on cleanup.
 */
export async function loadAdVideoBlobUrl(
  firestore: Firestore,
  attachment: AdVideoAttachment,
  onProgress?: (percent: number) => void
): Promise<string> {
  const totalChunks = attachment.totalChunks;
  if (!totalChunks || totalChunks < 1) {
    throw new Error('Uploaded ad video metadata is incomplete.');
  }

  const orderedParts: Uint8Array[] = new Array(totalChunks);
  const BATCH_SIZE = 6;
  let completed = 0;

  for (let start = 0; start < totalChunks; start += BATCH_SIZE) {
    const end = Math.min(start + BATCH_SIZE, totalChunks);
    const promises: Promise<void>[] = [];

    for (let i = start; i < end; i++) {
      const chunkRef = doc(firestore, 'ad_video_chunks', `${attachment.videoId}_chunk_${i}`);
      promises.push(
        getDoc(chunkRef).then((snap) => {
          if (!snap.exists()) {
            throw new Error(`Missing ad video chunk ${i + 1}/${totalChunks}.`);
          }
          const data = snap.data()?.data as string | undefined;
          if (!data) {
            throw new Error(`Empty ad video chunk ${i + 1}/${totalChunks}.`);
          }
          orderedParts[i] = base64ToUint8(data);
          completed += 1;
          onProgress?.(Math.round((completed / totalChunks) * 100));
        })
      );
    }

    await Promise.all(promises);
  }

  const blob = new Blob(orderedParts, {
    type: attachment.mimeType || 'video/mp4',
  });
  return URL.createObjectURL(blob);
}

/**
 * Deletes previously uploaded video chunks when replacing or removing an uploaded ad video.
 */
export async function deleteAdVideoChunks(
  firestore: Firestore,
  attachment: AdVideoAttachment | null | undefined
): Promise<void> {
  if (!attachment?.videoId || !attachment.totalChunks) return;
  const BATCH_SIZE = 6;
  for (let start = 0; start < attachment.totalChunks; start += BATCH_SIZE) {
    const end = Math.min(start + BATCH_SIZE, attachment.totalChunks);
    const promises: Promise<void>[] = [];
    for (let i = start; i < end; i++) {
      promises.push(
        deleteDoc(doc(firestore, 'ad_video_chunks', `${attachment.videoId}_chunk_${i}`)).catch(
          () => undefined
        )
      );
    }
    await Promise.all(promises);
  }
}

/**
 * Synchronously primes browser audio inside a user click/tap handler so mobile Safari
 * and Chrome allow unmuted <video> playback even when the player mounts right after.
 */
export function primeBrowserAudioPlayback(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
    const buffer = ctx.createBuffer(1, 1, 22050);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start(0);
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 150);
  } catch {
    // Ignore audio context restrictions on headless/unsupported browsers
  }
}

/**
 * Captures a compact 480x270 JPEG thumbnail data URL from a locally selected video File
 * so developer-uploaded reward ads immediately show a crisp thumbnail on Watch & Earn.
 */
export async function captureVideoFileThumbnail(file: File): Promise<string> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return '';
  return new Promise<string>((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const vid = document.createElement('video');
    let settled = false;

    const finish = (result: string) => {
      if (settled) return;
      settled = true;
      vid.pause();
      vid.removeAttribute('src');
      vid.load();
      URL.revokeObjectURL(objectUrl);
      resolve(result);
    };

    const timeout = window.setTimeout(() => finish(''), 5000);

    vid.muted = true;
    vid.playsInline = true;
    vid.preload = 'auto';
    vid.src = objectUrl;

    vid.onloadedmetadata = () => {
      const targetTime =
        vid.duration && Number.isFinite(vid.duration) && vid.duration > 0
          ? Math.min(1.5, Math.max(0.2, vid.duration * 0.2))
          : 0.5;
      try {
        vid.currentTime = targetTime;
      } catch {
        window.clearTimeout(timeout);
        finish('');
      }
    };

    vid.onseeked = () => {
      window.clearTimeout(timeout);
      try {
        const width = 480;
        const aspect =
          vid.videoWidth && vid.videoHeight ? vid.videoHeight / vid.videoWidth : 9 / 16;
        const height = Math.max(160, Math.min(360, Math.round(width * aspect)));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish('');
          return;
        }
        ctx.drawImage(vid, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
        finish(dataUrl.length <= 160_000 ? dataUrl : '');
      } catch {
        finish('');
      }
    };

    vid.onerror = () => {
      window.clearTimeout(timeout);
      finish('');
    };
  });
}

