'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Camera, Loader2, Check, SlidersHorizontal, RotateCcw } from 'lucide-react';
import {
  applyOyoStudioGrade,
  OYO_PRESETS,
  type OyoPresetKey,
  type OyoStudioParams,
} from '@/lib/image-utils';
import { cn } from '@/lib/utils';

interface OyoPhotoStudioDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sourceImage: string | null;
  onApply: (enhancedDataUrl: string) => void;
}

export function OyoPhotoStudioDialog({
  open,
  onOpenChange,
  sourceImage,
  onApply,
}: OyoPhotoStudioDialogProps) {
  const [activePreset, setActivePreset] = useState<OyoPresetKey>('oyo-classic');
  const [enhancedImage, setEnhancedImage] = useState<string | null>(null);
  const [isAnalyzingAi, setIsAnalyzingAi] = useState(false);
  const [isRendering, setIsRendering] = useState(false);
  const [comparePosition, setComparePosition] = useState(50);
  const [aiHeadline, setAiHeadline] = useState<string | null>(null);
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const renderWithParams = useCallback(async (img: string, params: OyoStudioParams) => {
    setIsRendering(true);
    try {
      const output = await applyOyoStudioGrade(img, params);
      setEnhancedImage(output);
    } catch (err) {
      console.error('Failed to render OYO studio image:', err);
    } finally {
      setIsRendering(false);
    }
  }, []);

  const runAiOyoEnhance = useCallback(
    async (img: string, preset: OyoPresetKey) => {
      setIsAnalyzingAi(true);
      setAiError(null);
      try {
        const res = await fetch('/api/enhance-property-image', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ imageDataUrl: img, stylePreset: preset }),
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'AI photo analysis failed.');
        }

        setAiHeadline(data.roomHeadline || null);
        setAiSummary(data.enhancementSummary || null);
        await renderWithParams(img, data.params);
      } catch (err: any) {
        console.error('AI OYO enhance error:', err);
        setAiError(err?.message || 'AI vision could not analyze this photo. You can still apply any OYO Studio preset below.');
        // Apply selected local studio preset so landlord can still preview and edit cleanly
        await renderWithParams(img, OYO_PRESETS[preset].params);
      } finally {
        setIsAnalyzingAi(false);
      }
    },
    [renderWithParams]
  );

  useEffect(() => {
    if (open && sourceImage) {
      setActivePreset('oyo-classic');
      setComparePosition(50);
      setAiHeadline(null);
      setAiSummary(null);
      setAiError(null);
      setEnhancedImage(null);
      runAiOyoEnhance(sourceImage, 'oyo-classic');
    }
  }, [open, sourceImage, runAiOyoEnhance]);

  const handleSelectPreset = async (preset: OyoPresetKey) => {
    if (!sourceImage) return;
    setActivePreset(preset);
    setAiError(null);
    await renderWithParams(sourceImage, OYO_PRESETS[preset].params);
  };

  const handleApply = () => {
    if (!enhancedImage) return;
    onApply(enhancedImage);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-headline text-2xl flex items-center gap-2">
            <Camera className="h-5 w-5 text-amber-500" />
            AI OYO Hospitality Photo Studio
          </DialogTitle>
          <DialogDescription>
            Transforms your real room photograph into a bright, inviting OYO-style premium hotel listing photo.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Interactive Before / After Preview */}
          <div className="relative aspect-[16/10] w-full overflow-hidden rounded-lg border bg-muted select-none">
            {sourceImage && (
              <>
                {/* Enhanced (After) Layer */}
                <img
                  src={enhancedImage || sourceImage}
                  alt="AI OYO Enhanced room preview"
                  className="absolute inset-0 h-full w-full object-cover"
                />

                {/* Original (Before) Clipped Layer */}
                <div
                  className="absolute inset-0 overflow-hidden"
                  style={{ clipPath: `inset(0 ${100 - comparePosition}% 0 0)` }}
                >
                  <img
                    src={sourceImage}
                    alt="Original uploaded room photo"
                    className="h-full w-full object-cover"
                  />
                </div>

                {/* Vertical Split Divider */}
                <div
                  className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_8px_rgba(0,0,0,0.75)]"
                  style={{ left: `${comparePosition}%` }}
                >
                  <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-full bg-white text-slate-900 shadow-md text-[10px] font-bold">
                    ↔
                  </div>
                </div>

                <span className="pointer-events-none absolute top-3 left-3 rounded bg-black/70 px-2 py-0.5 text-[11px] font-semibold text-white">
                  Original
                </span>
                <span className="pointer-events-none absolute top-3 right-3 rounded bg-amber-500 px-2 py-0.5 text-[11px] font-bold text-amber-950 shadow">
                  OYO Enhanced
                </span>
              </>
            )}

            {(isAnalyzingAi || isRendering) && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/55 backdrop-blur-[2px] text-white gap-2">
                <Loader2 className="h-7 w-7 animate-spin text-amber-300" />
                <p className="text-sm font-medium">
                  {isAnalyzingAi ? 'AI analyzing room lighting & framing...' : 'Applying OYO studio grade...'}
                </p>
              </div>
            )}
          </div>

          {/* Compare Slider */}
          <div className="flex items-center gap-3 px-1">
            <span className="text-xs font-medium text-muted-foreground whitespace-nowrap">Original</span>
            <Slider
              value={[comparePosition]}
              onValueChange={([v]) => setComparePosition(v)}
              min={0}
              max={100}
              step={1}
              aria-label="Before and after comparison slider"
            />
            <span className="text-xs font-medium text-amber-600 dark:text-amber-400 whitespace-nowrap">Enhanced</span>
          </div>

          {/* AI Analysis Summary */}
          {aiHeadline && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
              <p className="font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                <SlidersHorizontal className="h-4 w-4" />
                {aiHeadline}
              </p>
              {aiSummary && <p className="mt-1 text-xs text-muted-foreground">{aiSummary}</p>}
            </div>
          )}

          {aiError && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
              {aiError}
            </div>
          )}

          {/* Style Presets */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Hospitality Studio Styles
              </p>
              {sourceImage && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 text-xs"
                  disabled={isAnalyzingAi || isRendering}
                  onClick={() => runAiOyoEnhance(sourceImage, activePreset)}
                >
                  <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                  Re-run AI Auto Enhance
                </Button>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(Object.keys(OYO_PRESETS) as OyoPresetKey[]).map((key) => {
                const preset = OYO_PRESETS[key];
                const isSelected = activePreset === key;
                return (
                  <button
                    key={key}
                    type="button"
                    disabled={isAnalyzingAi || isRendering}
                    onClick={() => handleSelectPreset(key)}
                    className={cn(
                      'rounded-lg border p-2.5 text-left transition-all',
                      isSelected
                        ? 'border-amber-500 bg-amber-500/10 ring-1 ring-amber-500'
                        : 'border-border hover:border-foreground/30 bg-card'
                    )}
                  >
                    <p className="text-xs font-semibold text-foreground">{preset.label}</p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground line-clamp-2">{preset.subtitle}</p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="goldShine"
            onClick={handleApply}
            disabled={!enhancedImage || isAnalyzingAi || isRendering}
          >
            <Check className="mr-1.5 h-4 w-4" />
            Use OYO Enhanced Photo
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
