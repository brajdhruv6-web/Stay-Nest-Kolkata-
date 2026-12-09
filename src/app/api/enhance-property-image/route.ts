import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenAI, Type } from '@google/genai';

export const maxDuration = 30;

const STUDIO_FALLBACK_PRESETS: Record<
  string,
  {
    params: {
      exposure: number;
      contrast: number;
      warmth: number;
      saturation: number;
      shadowLift: number;
      highlightRecovery: number;
      sharpness: number;
      vignette: number;
    };
    roomHeadline: string;
    enhancementSummary: string;
  }
> = {
  'oyo-classic': {
    params: {
      exposure: 0.14,
      contrast: 1.14,
      warmth: 10,
      saturation: 1.16,
      shadowLift: 0.26,
      highlightRecovery: 0.14,
      sharpness: 0.38,
      vignette: 0.08,
    },
    roomHeadline: 'OYO Bright Classic Hospitality Finish',
    enhancementSummary:
      'Lifted interior shadows, brightened walls, warmed hospitality white balance, and sharpened room textures.',
  },
  'oyo-townhouse': {
    params: {
      exposure: 0.1,
      contrast: 1.2,
      warmth: 14,
      saturation: 1.22,
      shadowLift: 0.22,
      highlightRecovery: 0.18,
      sharpness: 0.42,
      vignette: 0.12,
    },
    roomHeadline: 'OYO Townhouse Boutique Finish',
    enhancementSummary:
      'Applied rich boutique contrast, warm ambient golden accents, and crisp architectural edge detail.',
  },
  'luxury-gold': {
    params: {
      exposure: 0.12,
      contrast: 1.18,
      warmth: 18,
      saturation: 1.24,
      shadowLift: 0.24,
      highlightRecovery: 0.16,
      sharpness: 0.36,
      vignette: 0.14,
    },
    roomHeadline: 'Luxury Golden Suite Finish',
    enhancementSummary:
      'Enhanced with warm golden-hour hotel lighting, plush tonal depth, and subtle editorial framing.',
  },
  'daylight-crisp': {
    params: {
      exposure: 0.18,
      contrast: 1.1,
      warmth: 2,
      saturation: 1.12,
      shadowLift: 0.3,
      highlightRecovery: 0.16,
      sharpness: 0.44,
      vignette: 0.05,
    },
    roomHeadline: 'Airy Daylight Studio Finish',
    enhancementSummary:
      'Balanced crisp neutral daylight whites, maximized room brightness, and sharpened interior surfaces.',
  },
};

export async function POST(req: NextRequest) {
  let stylePreset = 'oyo-classic';
  try {
    const body = await req.json();
    const { imageDataUrl, stylePreset: incomingPreset = 'oyo-classic' } = body as {
      imageDataUrl?: string;
      stylePreset?: string;
    };
    stylePreset = incomingPreset;

    if (!imageDataUrl || !imageDataUrl.startsWith('data:image/')) {
      return NextResponse.json(
        { error: 'Please provide a valid uploaded property image.' },
        { status: 400 }
      );
    }

    const commaIndex = imageDataUrl.indexOf(',');
    if (commaIndex === -1) {
      return NextResponse.json({ error: 'Malformed image data URL.' }, { status: 400 });
    }

    const fallback = STUDIO_FALLBACK_PRESETS[stylePreset] || STUDIO_FALLBACK_PRESETS['oyo-classic'];
    const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENAI_API_KEY;
    if (!apiKey) {
      return NextResponse.json({
        ...fallback,
        engine: 'oyo-studio-auto',
      });
    }

    const header = imageDataUrl.slice(0, commaIndex);
    const base64Data = imageDataUrl.slice(commaIndex + 1);
    const mimeMatch = header.match(/data:(image\/[a-zA-Z0-9.+-]+);base64/);
    const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const styleDescriptions: Record<string, string> = {
      'oyo-classic':
        'OYO Bright Classic hotel room look: clean bright exposure, crisp whites, lifted shadows, warm welcoming interior tone, high architectural clarity.',
      'oyo-townhouse':
        'OYO Townhouse boutique aesthetic: modern warm amber accents, rich deep contrast, cozy editorial lighting, crisp textures.',
      'luxury-gold':
        'Luxury Golden Suite aesthetic: rich golden hour warmth, plush contrast, vibrant warm wood and fabric tones, subtle vignette.',
      'daylight-crisp':
        'Airy Daylight Studio look: neutral cool-bright daylight balance, ultra-clean bright walls, crisp sharpness, fresh minimalist hospitality vibe.',
    };

    const styleGuidance = styleDescriptions[stylePreset] || styleDescriptions['oyo-classic'];

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [
          {
            inlineData: {
              data: base64Data,
              mimeType,
            },
          },
          {
            text: `You are an expert hospitality & OYO real-estate photo editor. Analyze this real room/property photo uploaded by a landlord (check its brightness, shadows, white balance, color cast, contrast, and sharpness) and compute precise studio color-grading parameters to transform it into a bright, inviting, premium hotel listing photograph matching this style: ${styleGuidance}

Return strictly valid JSON with numeric studio grading values within these exact safe bounds:
- exposure: -0.10 to 0.30 (lift dark rooms positively, pull down overexposed rooms slightly)
- contrast: 1.02 to 1.28
- warmth: -8 to 24 (positive adds warm hospitality golden glow, negative cools yellow cast)
- saturation: 1.04 to 1.32
- shadowLift: 0.05 to 0.42 (brightens dark corners and under-bed shadows)
- highlightRecovery: 0.05 to 0.28 (preserves bright windows/lights)
- sharpness: 0.18 to 0.55 (makes walls, bedding, and furniture crisp)
- vignette: 0.04 to 0.20
- roomHeadline: a short 4-7 word OYO-style room caption
- enhancementSummary: 1 concise sentence explaining the exact photo improvements applied.`,
          },
        ],
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            exposure: { type: Type.NUMBER },
            contrast: { type: Type.NUMBER },
            warmth: { type: Type.NUMBER },
            saturation: { type: Type.NUMBER },
            shadowLift: { type: Type.NUMBER },
            highlightRecovery: { type: Type.NUMBER },
            sharpness: { type: Type.NUMBER },
            vignette: { type: Type.NUMBER },
            roomHeadline: { type: Type.STRING },
            enhancementSummary: { type: Type.STRING },
          },
          required: [
            'exposure',
            'contrast',
            'warmth',
            'saturation',
            'shadowLift',
            'highlightRecovery',
            'sharpness',
            'vignette',
            'roomHeadline',
            'enhancementSummary',
          ],
        },
      },
    });

    const rawText = response.text;
    if (!rawText) {
      return NextResponse.json({
        ...fallback,
        engine: 'oyo-studio-auto',
      });
    }

    const parsed = JSON.parse(rawText);

    const clamp = (val: unknown, min: number, max: number, defaultVal: number) => {
      const n = typeof val === 'number' && !Number.isNaN(val) ? val : defaultVal;
      return Math.min(max, Math.max(min, n));
    };

    return NextResponse.json({
      params: {
        exposure: clamp(parsed.exposure, -0.1, 0.3, 0.14),
        contrast: clamp(parsed.contrast, 1.02, 1.28, 1.14),
        warmth: clamp(parsed.warmth, -8, 24, 10),
        saturation: clamp(parsed.saturation, 1.04, 1.32, 1.16),
        shadowLift: clamp(parsed.shadowLift, 0.05, 0.42, 0.24),
        highlightRecovery: clamp(parsed.highlightRecovery, 0.05, 0.28, 0.14),
        sharpness: clamp(parsed.sharpness, 0.18, 0.55, 0.36),
        vignette: clamp(parsed.vignette, 0.04, 0.2, 0.1),
      },
      roomHeadline: String(parsed.roomHeadline || 'Bright Hospitality Room').slice(0, 80),
      enhancementSummary: String(
        parsed.enhancementSummary || 'Balanced room lighting, lifted shadows, and sharpened interior details.'
      ).slice(0, 220),
      engine: 'oyo-studio-vision',
    });
  } catch (error: any) {
    console.error('AI OYO image enhancement route error:', error);
    const fallback = STUDIO_FALLBACK_PRESETS[stylePreset] || STUDIO_FALLBACK_PRESETS['oyo-classic'];
    return NextResponse.json({
      ...fallback,
      engine: 'oyo-studio-auto',
    });
  }
}
