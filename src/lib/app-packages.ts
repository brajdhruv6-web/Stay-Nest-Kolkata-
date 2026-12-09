'use client';

import {
  doc,
  setDoc,
  getDoc,
  deleteDoc,
  serverTimestamp,
  type Firestore,
} from 'firebase/firestore';
import type { AppPackageAttachment } from '@/lib/types';

// Safe Firestore chunked upload limit (~35 MB binary split into 450 KB raw / ~600 KB base64 docs)
export const MAX_DIRECT_PACKAGE_BYTES = 35 * 1024 * 1024;
const CHUNK_RAW_BYTES = 450 * 1024;

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  // Keep slice size <= 8192 so mobile browsers / Android WebViews never hit stack overflow
  const sliceSize = 0x2000;
  for (let i = 0; i < bytes.length; i += sliceSize) {
    const slice = bytes.subarray(i, Math.min(i + sliceSize, bytes.length));
    binary += String.fromCharCode.apply(null, Array.from(slice));
  }
  return btoa(binary);
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function hasZipMagicHeader(bytes: Uint8Array): boolean {
  // Both .apk and .ipa files are ZIP archives starting with PK\x03\x04
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

export function getPackageMimeType(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.apk')) {
    return 'application/vnd.android.package-archive';
  }
  if (lower.endsWith('.ipa')) {
    return 'application/octet-stream';
  }
  return 'application/octet-stream';
}

export async function uploadAppPackageFile(
  firestore: Firestore,
  file: File,
  slot: 'android' | 'ios' | 'update',
  onProgress?: (percent: number) => void
): Promise<AppPackageAttachment> {
  if (file.size === 0) {
    throw new Error('The selected file is empty.');
  }
  if (file.size > MAX_DIRECT_PACKAGE_BYTES) {
    throw new Error(
      `Direct attachment supports files up to 35 MB (your file is ${(file.size / (1024 * 1024)).toFixed(1)} MB). For larger APK/IPA builds, host the file on GitHub Releases or Firebase Hosting and paste its direct download URL above.`
    );
  }

  const buffer = await file.arrayBuffer();
  const allBytes = new Uint8Array(buffer);

  const rawName = (file.name || '').trim();
  const lowerName = rawName.toLowerCase();
  const isApkExt = lowerName.endsWith('.apk');
  const isIpaExt = lowerName.endsWith('.ipa');
  const isZipArchive = hasZipMagicHeader(allBytes);

  if (slot === 'ios' && !isIpaExt && !isApkExt && !isZipArchive) {
    throw new Error('Please choose a valid .ipa package file for iOS.');
  }
  if ((slot === 'android' || slot === 'update') && !isApkExt && !isZipArchive) {
    throw new Error('Please choose a valid Android .apk file.');
  }

  // Ensure downloaded filename always carries the proper .apk or .ipa extension even if Android picker renamed it
  let finalFileName = rawName;
  if (slot === 'ios') {
    if (!finalFileName) {
      finalFileName = 'StayNestKolkata-v2.0.ipa';
    } else if (!lowerName.endsWith('.ipa') && !lowerName.endsWith('.apk')) {
      finalFileName = `${finalFileName}.ipa`;
    }
  } else {
    if (!finalFileName) {
      finalFileName = 'StayNestKolkata-v2.0.apk';
    } else if (!lowerName.endsWith('.apk')) {
      finalFileName = `${finalFileName.replace(/\.zip$/i, '')}.apk`;
    }
  }

  const totalChunks = Math.ceil(allBytes.length / CHUNK_RAW_BYTES);
  const packageId = `${slot}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const mimeType = getPackageMimeType(finalFileName);

  // Upload in parallel batches of 4 for fast, reliable mobile uploads
  const batchSize = 4;
  let uploadedCount = 0;

  for (let start = 0; start < totalChunks; start += batchSize) {
    const indices: number[] = [];
    for (let i = start; i < Math.min(start + batchSize, totalChunks); i++) {
      indices.push(i);
    }

    await Promise.all(
      indices.map(async (index) => {
        const byteStart = index * CHUNK_RAW_BYTES;
        const byteEnd = Math.min(byteStart + CHUNK_RAW_BYTES, allBytes.length);
        const slice = allBytes.subarray(byteStart, byteEnd);
        const base64Data = uint8ArrayToBase64(slice);

        const chunkRef = doc(firestore, 'app_package_chunks', `${packageId}_chunk_${index}`);
        await setDoc(chunkRef, {
          packageId,
          index,
          totalChunks,
          fileName: finalFileName,
          mimeType,
          data: base64Data,
          createdAt: serverTimestamp(),
        });

        uploadedCount += 1;
        onProgress?.(Math.round((uploadedCount / totalChunks) * 100));
      })
    );
  }

  return {
    packageId,
    fileName: finalFileName,
    sizeBytes: file.size,
    chunkCount: totalChunks,
    mimeType,
    uploadedAt: new Date().toISOString(),
  };
}

export async function deleteAppPackageChunks(
  firestore: Firestore,
  attachment?: AppPackageAttachment | null
): Promise<void> {
  if (!attachment?.packageId || !attachment.chunkCount) return;
  const tasks: Promise<void>[] = [];
  for (let i = 0; i < attachment.chunkCount; i++) {
    const ref = doc(firestore, 'app_package_chunks', `${attachment.packageId}_chunk_${i}`);
    tasks.push(
      deleteDoc(ref).catch((err) => {
        console.error(`Failed to delete chunk ${i} for package ${attachment.packageId}:`, err);
      })
    );
  }
  await Promise.all(tasks);
}

export async function downloadAppPackageFile(
  firestore: Firestore,
  attachment: AppPackageAttachment,
  onProgress?: (percent: number) => void
): Promise<void> {
  if (!attachment.packageId || !attachment.chunkCount) {
    throw new Error('Attached package metadata is incomplete.');
  }

  const parts: BlobPart[] = new Array(attachment.chunkCount);
  let completed = 0;
  const batchSize = 4;

  for (let start = 0; start < attachment.chunkCount; start += batchSize) {
    const indices: number[] = [];
    for (let i = start; i < Math.min(start + batchSize, attachment.chunkCount); i++) {
      indices.push(i);
    }

    await Promise.all(
      indices.map(async (index) => {
        const chunkRef = doc(
          firestore,
          'app_package_chunks',
          `${attachment.packageId}_chunk_${index}`
        );
        const snap = await getDoc(chunkRef);
        if (!snap.exists()) {
          throw new Error(`Package file chunk ${index + 1} could not be found.`);
        }
        const chunkData = snap.data()?.data;
        if (typeof chunkData !== 'string') {
          throw new Error(`Package file chunk ${index + 1} is corrupted.`);
        }
        parts[index] = base64ToUint8Array(chunkData) as BlobPart;
        completed += 1;
        onProgress?.(Math.round((completed / attachment.chunkCount) * 100));
      })
    );
  }

  const fileName = attachment.fileName || 'StayNestKolkata-v2.0.apk';
  const blob = new Blob(parts, {
    type: attachment.mimeType || getPackageMimeType(fileName),
  });
  const blobUrl = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = fileName;
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  // Give mobile browsers & Android Download Manager plenty of time to finish reading the Blob URL
  window.setTimeout(() => {
    URL.revokeObjectURL(blobUrl);
  }, 60000);
}

export function normalizeExternalUrl(rawUrl: string | null | undefined): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  if (/^(javascript|data|vbscript):/i.test(trimmed)) return '';
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('/')) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

export function triggerDirectUrlDownload(url: string, suggestedFileName?: string): void {
  const normalized = normalizeExternalUrl(url);
  if (!normalized) return;
  const isDirectPackage = /\.(apk|ipa)(\?.*)?$/i.test(normalized);

  const link = document.createElement('a');
  link.href = normalized;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  if (isDirectPackage) {
    link.download = suggestedFileName || normalized.split('/').pop()?.split('?')[0] || 'StayNestKolkata.apk';
  }
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
