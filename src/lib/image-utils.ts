'use client';

export interface OyoStudioParams {
  exposure: number; // -0.15 to 0.35
  contrast: number; // 0.95 to 1.35
  warmth: number; // -15 to 30
  saturation: number; // 0.9 to 1.4
  shadowLift: number; // 0 to 0.45
  highlightRecovery: number; // 0 to 0.35
  sharpness: number; // 0 to 0.65
  vignette: number; // 0 to 0.25
}

export type OyoPresetKey = 'oyo-classic' | 'oyo-townhouse' | 'luxury-gold' | 'daylight-crisp';

export const OYO_PRESETS: Record<
  OyoPresetKey,
  { label: string; subtitle: string; params: OyoStudioParams }
> = {
  'oyo-classic': {
    label: 'OYO Bright Classic',
    subtitle: 'Crisp bright walls, lifted shadows & clean bedding tones',
    params: {
      exposure: 0.16,
      contrast: 1.14,
      warmth: 9,
      saturation: 1.16,
      shadowLift: 0.26,
      highlightRecovery: 0.16,
      sharpness: 0.38,
      vignette: 0.08,
    },
  },
  'oyo-townhouse': {
    label: 'Townhouse Boutique',
    subtitle: 'Warm boutique ambiance with rich modern contrast',
    params: {
      exposure: 0.1,
      contrast: 1.2,
      warmth: 16,
      saturation: 1.2,
      shadowLift: 0.2,
      highlightRecovery: 0.18,
      sharpness: 0.42,
      vignette: 0.14,
    },
  },
  'luxury-gold': {
    label: 'Golden Suite VIP',
    subtitle: 'Warm golden-hour glow for high-converting luxury listings',
    params: {
      exposure: 0.12,
      contrast: 1.18,
      warmth: 22,
      saturation: 1.22,
      shadowLift: 0.22,
      highlightRecovery: 0.15,
      sharpness: 0.36,
      vignette: 0.16,
    },
  },
  'daylight-crisp': {
    label: 'Daylight Studio',
    subtitle: 'Fresh neutral daylight balance with ultra-clean clarity',
    params: {
      exposure: 0.18,
      contrast: 1.12,
      warmth: -2,
      saturation: 1.12,
      shadowLift: 0.3,
      highlightRecovery: 0.2,
      sharpness: 0.45,
      vignette: 0.06,
    },
  },
};

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(new Error('Could not decode image file.'));
    img.src = src;
  });
}

/**
 * Compresses and resizes a landlord's uploaded File to a compact JPEG Data URL
 * (~40-85KB) so it saves reliably in Firestore without hitting document size limits.
 */
export async function compressImageFile(
  file: File,
  maxWidth = 960,
  quality = 0.74
): Promise<string> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected image file.'));
    reader.readAsDataURL(file);
  });

  return compressDataUrl(rawDataUrl, maxWidth, quality);
}

export async function compressDataUrl(
  dataUrl: string,
  maxWidth = 960,
  quality = 0.74
): Promise<string> {
  const img = await loadImage(dataUrl);
  const scale = img.width > maxWidth ? maxWidth / img.width : 1;
  const targetW = Math.max(1, Math.round(img.width * scale));
  const targetH = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context unavailable.');

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, targetW, targetH);

  return canvas.toDataURL('image/jpeg', quality);
}

/**
 * Pixel-level OYO Hospitality HDR Studio Image Processor:
 * Applies auto-levels shadow lift, highlight roll-off, warm hospitality white balance,
 * S-curve contrast, vibrance, 3x3 unsharp-mask clarity, and gentle studio vignette.
 */
export async function applyOyoStudioGrade(
  imageDataUrl: string,
  params: OyoStudioParams,
  maxWidth = 960,
  quality = 0.78
): Promise<string> {
  const img = await loadImage(imageDataUrl);
  const scale = img.width > maxWidth ? maxWidth / img.width : 1;
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);

  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;

  // Compute gentle auto-level bounds (2nd and 98th percentile luminance) to rescue dim/hazy photos
  const hist = new Uint32Array(256);
  const pixelCount = width * height;
  for (let i = 0; i < data.length; i += 4) {
    const lum = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
    hist[lum]++;
  }
  const lowTarget = Math.floor(pixelCount * 0.015);
  const highTarget = Math.floor(pixelCount * 0.985);
  let acc = 0;
  let minLum = 0;
  let maxLum = 255;
  for (let b = 0; b < 256; b++) {
    acc += hist[b];
    if (acc >= lowTarget) {
      minLum = b;
      break;
    }
  }
  acc = 0;
  for (let b = 0; b < 256; b++) {
    acc += hist[b];
    if (acc >= highTarget) {
      maxLum = b;
      break;
    }
  }
  const lumSpan = Math.max(40, maxLum - minLum);
  const stretchStrength = 0.35; // gentle stretch preserves natural room authenticity

  const expMul = Math.pow(2, params.exposure);
  const contrast = params.contrast;
  const sat = params.saturation;
  const warmthR = params.warmth * 0.85;
  const warmthG = params.warmth * 0.25;
  const warmthB = -params.warmth * 0.7;
  const shadowLift = params.shadowLift;
  const highlightRecovery = params.highlightRecovery;

  const clampByte = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

  // Pass 1: Tone curve, HDR shadows/highlights, warmth, vibrance
  for (let i = 0; i < data.length; i += 4) {
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];

    // Gentle auto-levels blend
    const sr = ((r - minLum) / lumSpan) * 255;
    const sg = ((g - minLum) / lumSpan) * 255;
    const sb = ((b - minLum) / lumSpan) * 255;
    r = r * (1 - stretchStrength) + clampByte(sr) * stretchStrength;
    g = g * (1 - stretchStrength) + clampByte(sg) * stretchStrength;
    b = b * (1 - stretchStrength) + clampByte(sb) * stretchStrength;

    // Normalize 0..1
    let rn = (r / 255) * expMul;
    let gn = (g / 255) * expMul;
    let bn = (b / 255) * expMul;

    // Shadow lift + Highlight roll-off
    const lum = 0.299 * rn + 0.587 * gn + 0.114 * bn;
    if (shadowLift > 0) {
      const shadowMask = Math.pow(Math.max(0, 1 - lum), 2.2);
      const boost = 1 + shadowLift * shadowMask * 1.15;
      rn *= boost;
      gn *= boost;
      bn *= boost;
    }
    if (highlightRecovery > 0 && lum > 0.65) {
      const hiMask = Math.min(1, (lum - 0.65) / 0.35);
      const damp = 1 - highlightRecovery * hiMask * 0.38;
      rn *= damp;
      gn *= damp;
      bn *= damp;
    }

    // Contrast around midpoint 0.5
    rn = (rn - 0.5) * contrast + 0.5;
    gn = (gn - 0.5) * contrast + 0.5;
    bn = (bn - 0.5) * contrast + 0.5;

    // Soft shoulder compression so bright hotel sheets/walls never clip harshly
    rn = rn > 0.92 ? 0.92 + (rn - 0.92) * 0.35 : rn;
    gn = gn > 0.92 ? 0.92 + (gn - 0.92) * 0.35 : gn;
    bn = bn > 0.92 ? 0.92 + (bn - 0.92) * 0.35 : bn;

    // Convert back to 0..255 + warmth
    r = rn * 255 + warmthR;
    g = gn * 255 + warmthG;
    b = bn * 255 + warmthB;

    // Vibrance-aware saturation
    const gray = 0.299 * r + 0.587 * g + 0.114 * b;
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const curSat = maxC > 0 ? (maxC - minC) / maxC : 0;
    const adaptiveSat = 1 + (sat - 1) * (1 - curSat * 0.45);
    r = gray + (r - gray) * adaptiveSat;
    g = gray + (g - gray) * adaptiveSat;
    b = gray + (b - gray) * adaptiveSat;

    data[i] = clampByte(r);
    data[i + 1] = clampByte(g);
    data[i + 2] = clampByte(b);
  }

  // Pass 2: 3x3 Unsharp Mask sharpening for crisp architectural & bedding details
  if (params.sharpness > 0.02 && width > 4 && height > 4) {
    const src = new Uint8ClampedArray(data);
    const amount = params.sharpness * 0.9;
    const rowStride = width * 4;

    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const idx = y * rowStride + x * 4;
        for (let c = 0; c < 3; c++) {
          const center = src[idx + c];
          const blur =
            (src[idx - rowStride - 4 + c] +
              src[idx - rowStride + c] * 2 +
              src[idx - rowStride + 4 + c] +
              src[idx - 4 + c] * 2 +
              center * 4 +
              src[idx + 4 + c] * 2 +
              src[idx + rowStride - 4 + c] +
              src[idx + rowStride + c] * 2 +
              src[idx + rowStride + 4 + c]) /
            16;
          data[idx + c] = clampByte(center + (center - blur) * amount);
        }
      }
    }
  }

  ctx.putImageData(imageData, 0, 0);

  // Pass 3: Subtle warm editorial vignette
  if (params.vignette > 0.01) {
    const cx = width / 2;
    const cy = height / 2;
    const outerR = Math.hypot(cx, cy);
    const grad = ctx.createRadialGradient(cx, cy, outerR * 0.48, cx, cy, outerR);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, `rgba(18, 12, 6, ${Math.min(0.32, params.vignette * 1.1)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  }

  return canvas.toDataURL('image/jpeg', quality);
}

export function estimateJsonSizeKB(value: unknown): number {
  try {
    const str = JSON.stringify(value);
    return Math.round((new Blob([str]).size / 1024) * 10) / 10;
  } catch {
    return 0;
  }
}
