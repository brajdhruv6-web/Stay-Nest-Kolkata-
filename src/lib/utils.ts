import { type ClassValue, clsx } from "clsx"
import { twMerge } from "tailwind-merge"
import { PlaceHolderImages } from "@/lib/placeholder-images";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function getImageUrl(idOrUrl: string): { url: string; hint: string; } | undefined {
  if (!idOrUrl) return undefined;

  if (idOrUrl.startsWith('http') || idOrUrl.startsWith('data:image') || idOrUrl.startsWith('/')) {
    return { url: idOrUrl, hint: 'property room image' };
  }

  const placeholder = PlaceHolderImages.find(p => p.id === idOrUrl);
  if (placeholder) {
    return { url: placeholder.imageUrl, hint: placeholder.imageHint };
  }
  
  return undefined;
}
