'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import {
  APIProvider,
  Map as GoogleMap,
  AdvancedMarker,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { collection } from 'firebase/firestore';
import { AlertTriangle, Building2, ExternalLink, Globe, Hotel, MapPin, Star, X } from 'lucide-react';
import { useFirestore, useCollection, useMemoFirebase } from '@/firebase';
import { useUserLocation } from '@/components/user-location-provider';
import { mockProperties } from '@/lib/mock-data';
import type { Property } from '@/lib/types';
import {
  calculateDistanceKm,
  formatDistanceLabel,
  getPropertyAvailability,
  KOLKATA_CENTER,
  resolvePropertyCoordinates,
  type Coordinates,
  type PropertyAvailabilitySummary,
} from '@/lib/geo';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn, getImageUrl } from '@/lib/utils';

const INDIA_CENTER: Coordinates = { lat: 22.5726, lng: 82.8 };
const INDIA_ZOOM = 5;

interface MappedPropertyItem {
  property: Property;
  coords: Coordinates;
  distanceKm: number | null;
  availability: PropertyAvailabilitySummary;
}

function formatCompactPrice(price: number | undefined): string {
  const n = Number(price || 0);
  if (!Number.isFinite(n) || n <= 0) return '₹—';
  if (n >= 100000) return `₹${(n / 100000).toFixed(1)}L`;
  if (n >= 1000) {
    const k = n / 1000;
    return `₹${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  }
  return `₹${Math.round(n)}`;
}

/**
 * Deterministically fans out markers that share identical locality coordinates
 * so every property remains individually clickable at its location on the 3D map.
 */
function spreadOverlappingProperties(
  items: Array<{
    property: Property;
    rawCoords: Coordinates;
    distanceKm: number | null;
    availability: PropertyAvailabilitySummary;
  }>
): MappedPropertyItem[] {
  const bucketCounts: Record<string, number> = {};
  const bucketSeen: Record<string, number> = {};

  for (const item of items) {
    const key = `${item.rawCoords.lat.toFixed(4)},${item.rawCoords.lng.toFixed(4)}`;
    bucketCounts[key] = (bucketCounts[key] || 0) + 1;
  }

  return items.map((item) => {
    const key = `${item.rawCoords.lat.toFixed(4)},${item.rawCoords.lng.toFixed(4)}`;
    const total = bucketCounts[key] || 1;
    const idx = bucketSeen[key] || 0;
    bucketSeen[key] = idx + 1;

    if (total <= 1) {
      return {
        property: item.property,
        coords: item.rawCoords,
        distanceKm: item.distanceKm,
        availability: item.availability,
      };
    }

    const angle = (2 * Math.PI * idx) / total;
    const ring = Math.floor(idx / 8) + 1;
    const radiusDeg = 0.0014 * ring;
    return {
      property: item.property,
      coords: {
        lat: item.rawCoords.lat + Math.sin(angle) * radiusDeg,
        lng: item.rawCoords.lng + Math.cos(angle) * radiusDeg,
      },
      distanceKm: item.distanceKm,
      availability: item.availability,
    };
  });
}

function hasWebGL2Support(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2'));
  } catch {
    return false;
  }
}

/**
 * Native Google Maps Photorealistic 3D Map (`Map3DElement` + `Marker3DInteractiveElement`).
 * Imperatively mounted to avoid React custom-element property serialization issues.
 */
function Photorealistic3DCanvas({
  properties,
  userCoords,
  locationName,
  selectedId,
  onSelectProperty,
  onFallbackTo2D,
}: {
  properties: MappedPropertyItem[];
  userCoords: Coordinates | null;
  locationName: string;
  selectedId: string | null;
  onSelectProperty: (item: MappedPropertyItem | null) => void;
  onFallbackTo2D: () => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const map3DRef = useRef<any>(null);
  const onSelectRef = useRef(onSelectProperty);
  const onFallbackRef = useRef(onFallbackTo2D);
  onSelectRef.current = onSelectProperty;
  onFallbackRef.current = onFallbackTo2D;

  const maps3dLib = useMapsLibrary('maps3d') as any;
  const markerLib = useMapsLibrary('marker') as any;

  useEffect(() => {
    if (!containerRef.current || !maps3dLib?.Map3DElement) return;
    const container = containerRef.current;

    try {
      const { Map3DElement, MapMode, GestureHandling } = maps3dLib;
      const map3D = new Map3DElement({
        center: { lat: INDIA_CENTER.lat, lng: INDIA_CENTER.lng, altitude: 0 },
        range: 2400000,
        tilt: 45,
        heading: 0,
        mode: MapMode?.HYBRID ?? 'HYBRID',
        gestureHandling: GestureHandling?.GREEDY ?? 'GREEDY',
        internalUsageAttributionIds: ['gmp_mcp_codeassist_v1_aistudio'],
      });
      map3D.style.width = '100%';
      map3D.style.height = '100%';
      map3D.style.display = 'block';

      const handleMapClick = () => {
        onSelectRef.current(null);
      };
      map3D.addEventListener('gmp-click', handleMapClick);

      container.innerHTML = '';
      container.appendChild(map3D);
      map3DRef.current = map3D;

      return () => {
        map3D.removeEventListener('gmp-click', handleMapClick);
        if (container.contains(map3D)) {
          container.removeChild(map3D);
        }
        map3DRef.current = null;
      };
    } catch (err) {
      console.warn('3D Map unavailable on this device, using angled 3D satellite fallback:', err);
      onFallbackRef.current();
    }
  }, [maps3dLib]);

  // Render all properties directly at their coordinates on the 3D map
  useEffect(() => {
    const map3D = map3DRef.current;
    if (!map3D || !maps3dLib?.Marker3DInteractiveElement || !markerLib?.PinElement) return;

    const { Marker3DInteractiveElement, AltitudeMode } = maps3dLib;
    const { PinElement } = markerLib;
    const altitudeMode = AltitudeMode?.RELATIVE_TO_GROUND ?? 'RELATIVE_TO_GROUND';
    const createdNodes: HTMLElement[] = [];

    if (userCoords) {
      const userPin = new PinElement({
        background: '#0ea5e9',
        borderColor: '#ffffff',
        glyphColor: '#ffffff',
        glyphText: 'You',
        scale: 1.05,
      });
      const userMarker = new Marker3DInteractiveElement({
        position: { lat: userCoords.lat, lng: userCoords.lng, altitude: 30 },
        altitudeMode,
        extruded: true,
        title: `Your Location: ${locationName}`,
        label: `You · ${locationName.split(',')[0]}`,
      });
      userMarker.append(userPin);
      map3D.append(userMarker);
      createdNodes.push(userMarker);
    }

    for (const item of properties) {
      const isSelected = selectedId === item.property.id;
      const pinBg = isSelected
        ? '#f59e0b'
        : item.availability.isBooked
        ? '#e11d48'
        : item.availability.isPreBooked || item.availability.isUpcoming
        ? '#d97706'
        : '#10b981';

      const pin = new PinElement({
        background: pinBg,
        borderColor: '#ffffff',
        glyphColor: '#ffffff',
        glyphText: formatCompactPrice(item.property.price),
        scale: isSelected ? 1.25 : 1.0,
      });

      const marker = new Marker3DInteractiveElement({
        position: { lat: item.coords.lat, lng: item.coords.lng, altitude: 45 },
        altitudeMode,
        extruded: true,
        title: `${item.property.title} — ${item.property.location} (${formatCompactPrice(item.property.price)}/mo)`,
        label: `${formatCompactPrice(item.property.price)} · ${item.property.title.slice(0, 20)}`,
      });
      marker.append(pin);

      marker.addEventListener('gmp-click', (ev: Event) => {
        ev.stopPropagation?.();
        onSelectRef.current(item);
        if (typeof map3D.flyCameraTo === 'function') {
          map3D.flyCameraTo({
            endCamera: {
              center: { lat: item.coords.lat, lng: item.coords.lng, altitude: 40 },
              range: 850,
              tilt: 60,
              heading: 20,
            },
            durationMillis: 1200,
          });
        }
      });

      map3D.append(marker);
      createdNodes.push(marker);
    }

    return () => {
      for (const node of createdNodes) {
        if (node.parentNode === map3D) {
          map3D.removeChild(node);
        }
      }
    };
  }, [properties, userCoords, locationName, selectedId, maps3dLib, markerLib]);

  return (
    <div
      ref={containerRef}
      data-testid="google-map-3d-canvas"
      className="h-full w-full"
    />
  );
}

function FallbackCameraFlyer({ target }: { target: Coordinates | null }) {
  const map = useMap();
  useEffect(() => {
    if (!map || !target) return;
    map.panTo(target);
    map.setZoom(16);
    map.setTilt(45);
  }, [map, target]);
  return null;
}

/**
 * Fallback angled satellite view when WebGL2 / maps3d is unavailable on the device.
 */
function SatelliteFallbackCanvas({
  properties,
  userCoords,
  locationName,
  selectedItem,
  onSelectProperty,
}: {
  properties: MappedPropertyItem[];
  userCoords: Coordinates | null;
  locationName: string;
  selectedItem: MappedPropertyItem | null;
  onSelectProperty: (item: MappedPropertyItem | null) => void;
}) {
  return (
    <div className="h-full w-full" data-testid="google-map-canvas">
      <GoogleMap
        mapId="DEMO_MAP_ID"
        defaultCenter={INDIA_CENTER}
        defaultZoom={INDIA_ZOOM}
        mapTypeId="hybrid"
        tilt={45}
        heading={0}
        gestureHandling="greedy"
        disableDefaultUI={true}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        onClick={() => onSelectProperty(null)}
        style={{ width: '100%', height: '100%' }}
      >
        <FallbackCameraFlyer target={selectedItem?.coords ?? null} />

        {userCoords && (
          <AdvancedMarker
            position={userCoords}
            zIndex={1200}
            title={`Your Location: ${locationName}`}
          >
            <div className="relative flex flex-col items-center">
              <div className="rounded-md border border-sky-300/80 bg-slate-950/90 px-2 py-0.5 text-[10px] font-bold text-sky-200 shadow-lg whitespace-nowrap">
                You · {locationName.split(',')[0]}
              </div>
              <div className="relative mt-1 flex h-5 w-5 items-center justify-center">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-sky-400 opacity-65" />
                <span className="relative inline-flex h-3.5 w-3.5 rounded-full border-2 border-white bg-sky-500 shadow-md" />
              </div>
            </div>
          </AdvancedMarker>
        )}

        {properties.map((item) => {
          const isSelected = selectedItem?.property.id === item.property.id;
          const dotClass = item.availability.isBooked
            ? 'bg-rose-500'
            : item.availability.isPreBooked || item.availability.isUpcoming
            ? 'bg-amber-400'
            : 'bg-emerald-400';

          return (
            <AdvancedMarker
              key={item.property.id}
              position={item.coords}
              zIndex={isSelected ? 1000 : 100}
              title={`${item.property.title} — ${formatCompactPrice(item.property.price)}/mo`}
              onClick={() => onSelectProperty(item)}
            >
              <div
                className={cn(
                  'group relative flex flex-col items-center transition-all duration-200 cursor-pointer select-none',
                  isSelected ? 'scale-110 -translate-y-1.5' : 'hover:scale-105 hover:-translate-y-1'
                )}
              >
                <div
                  className={cn(
                    'flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-bold shadow-[0_10px_24px_rgba(0,0,0,0.65)] transition-all',
                    isSelected
                      ? 'border-amber-300 bg-gradient-to-br from-amber-400 via-yellow-300 to-amber-500 text-slate-950 ring-2 ring-amber-300/60'
                      : 'border-white/25 bg-gradient-to-br from-slate-900/95 via-slate-800/95 to-slate-950/95 text-white group-hover:border-amber-300/80'
                  )}
                >
                  <span className={cn('h-2 w-2 flex-shrink-0 rounded-full', dotClass)} />
                  {item.property.type === 'Hotel' ? (
                    <Hotel className="h-3 w-3 flex-shrink-0 opacity-85" />
                  ) : (
                    <Building2 className="h-3 w-3 flex-shrink-0 opacity-85" />
                  )}
                  <span className="whitespace-nowrap">
                    {formatCompactPrice(item.property.price)}
                  </span>
                </div>
                <div
                  className={cn(
                    'h-3.5 w-1 rounded-b-full',
                    isSelected
                      ? 'bg-gradient-to-b from-amber-400 to-amber-600'
                      : 'bg-gradient-to-b from-slate-300/90 to-slate-600/80'
                  )}
                />
                <div className="h-1.5 w-4 rounded-full bg-black/55 blur-[1px]" />
              </div>
            </AdvancedMarker>
          );
        })}
      </GoogleMap>
    </div>
  );
}

export function IndiaPropertyMap({ apiKey }: { apiKey: string }) {
  const firestore = useFirestore();
  const { coords: userCoords, locationName } = useUserLocation();

  const propertiesCollection = useMemoFirebase(() => {
    if (!firestore) return null;
    return collection(firestore, 'properties');
  }, [firestore]);

  const { data: firestoreProperties } = useCollection<Property>(propertiesCollection);

  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(null);
  const [useNative3D, setUseNative3D] = useState<boolean>(false);
  const [mapLoadError, setMapLoadError] = useState<string | null>(null);

  useEffect(() => {
    setUseNative3D(hasWebGL2Support());
  }, []);

  useEffect(() => {
    if (!apiKey || typeof window === 'undefined') return;
    const win = window as Window & { gm_authFailure?: () => void };
    const prevAuthFailure = win.gm_authFailure;
    win.gm_authFailure = () => {
      prevAuthFailure?.();
      setMapLoadError(
        'Unable to load Google Maps. Please check your Google Maps API key, enabled Maps JavaScript API, and billing settings.'
      );
    };
    return () => {
      win.gm_authFailure = prevAuthFailure;
    };
  }, [apiKey]);

  const effectiveUserCoords = userCoords || KOLKATA_CENTER;

  const allMappedProperties = useMemo(() => {
    const fsProps = firestoreProperties || [];
    const merged = [
      ...fsProps,
      ...mockProperties.filter((m) => !fsProps.some((f) => f.id === m.id)),
    ];

    const withCoords = merged.map((property) => {
      const resolved = resolvePropertyCoordinates(property) || KOLKATA_CENTER;
      const distanceKm = calculateDistanceKm(
        effectiveUserCoords.lat,
        effectiveUserCoords.lng,
        resolved.lat,
        resolved.lng
      );
      const availability = getPropertyAvailability(property);
      return { property, rawCoords: resolved, distanceKm, availability };
    });

    return spreadOverlappingProperties(withCoords);
  }, [firestoreProperties, effectiveUserCoords.lat, effectiveUserCoords.lng]);

  const selectedItem = useMemo(
    () =>
      allMappedProperties.find((item) => item.property.id === selectedPropertyId) || null,
    [allMappedProperties, selectedPropertyId]
  );

  const handleSelectProperty = useCallback((item: MappedPropertyItem | null) => {
    setSelectedPropertyId(item ? item.property.id : null);
  }, []);

  const handleFallbackTo2D = useCallback(() => {
    setUseNative3D(false);
  }, []);

  return (
    <div
      data-testid="india-3d-map-page"
      className="relative h-[calc(100dvh-4rem)] min-h-[540px] w-full overflow-hidden bg-slate-950"
    >
      {/* Standard Production Map Error Alert */}
      {mapLoadError && (
        <div
          role="alert"
          className="absolute inset-x-4 top-4 z-40 mx-auto flex max-w-xl items-start gap-2.5 rounded-xl border border-amber-400/40 bg-slate-950/92 px-4 py-3 text-xs text-amber-100 shadow-2xl backdrop-blur-md sm:text-sm"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-400" />
          <p className="flex-1">{mapLoadError}</p>
          <button
            type="button"
            onClick={() => setMapLoadError(null)}
            aria-label="Dismiss map error"
            className="rounded p-0.5 text-amber-200/80 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Pure Full-Screen 3D Satellite Map of India with All Properties at Their Locations */}
      {apiKey ? (
        <APIProvider
          apiKey={apiKey}
          version="beta"
          language="en"
          region="IN"
          libraries={['maps3d', 'marker']}
          onError={(err) => {
            console.error('Google Maps failed to load:', err);
            setMapLoadError(
              'Unable to load Google Maps. Please check your network connection or API key configuration.'
            );
          }}
        >
          {useNative3D ? (
            <Photorealistic3DCanvas
              properties={allMappedProperties}
              userCoords={userCoords}
              locationName={locationName}
              selectedId={selectedPropertyId}
              onSelectProperty={handleSelectProperty}
              onFallbackTo2D={handleFallbackTo2D}
            />
          ) : (
            <SatelliteFallbackCanvas
              properties={allMappedProperties}
              userCoords={userCoords}
              locationName={locationName}
              selectedItem={selectedItem}
              onSelectProperty={handleSelectProperty}
            />
          )}
        </APIProvider>
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-b from-slate-900 via-slate-950 to-black px-6 text-center text-white">
          <div className="max-w-md rounded-2xl border border-amber-400/30 bg-slate-900/85 p-6 shadow-2xl">
            <Globe className="mx-auto mb-3 h-10 w-10 text-amber-400" />
            <h2 className="font-headline text-xl font-bold">
              3D Satellite Map Ready
            </h2>
            <p className="mt-2 text-sm text-slate-300">
              Connect your Google Maps API key in the Google Maps Settings panel (or set{' '}
              <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs text-amber-200">
                NEXT_PUBLIC_GOOGLE_MAPS_API_KEY
              </code>
              ) to view all {allMappedProperties.length} properties on the live 3D satellite map.
            </p>
          </div>
        </div>
      )}

      {/* Minimal Floating Card ONLY when a user taps a property marker on the 3D map */}
      {selectedItem && (
        <div className="pointer-events-auto absolute bottom-4 left-1/2 z-30 w-[calc(100%-1.5rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-2xl border border-amber-300/40 bg-slate-950/92 text-white shadow-2xl backdrop-blur-xl">
          <div className="flex flex-col sm:flex-row">
            <div className="relative h-36 w-full flex-shrink-0 bg-slate-800 sm:h-auto sm:w-40">
              {getImageUrl(selectedItem.property.images?.[0])?.url ? (
                <Image
                  src={getImageUrl(selectedItem.property.images?.[0])!.url}
                  alt={selectedItem.property.title}
                  fill
                  className="object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center">
                  <Building2 className="h-8 w-8 text-slate-500" />
                </div>
              )}
              <span className="absolute left-2 top-2 rounded-md bg-slate-950/85 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-300">
                {selectedItem.property.type}
              </span>
            </div>
            <div className="flex min-w-0 flex-1 flex-col justify-between p-3.5">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="line-clamp-1 font-headline text-base font-bold text-white">
                    {selectedItem.property.title}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setSelectedPropertyId(null)}
                    aria-label="Close selected property card"
                    className="rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-300">
                  <MapPin className="h-3.5 w-3.5 flex-shrink-0 text-amber-400" />
                  <span className="truncate">{selectedItem.property.location}</span>
                </p>

                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                  <Badge
                    variant="secondary"
                    className={cn(
                      'border-0 text-[11px] font-semibold',
                      selectedItem.availability.isBooked
                        ? 'bg-rose-500/20 text-rose-300'
                        : selectedItem.availability.isPreBooked ||
                          selectedItem.availability.isUpcoming
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-emerald-500/20 text-emerald-300'
                    )}
                  >
                    {selectedItem.availability.label}
                  </Badge>
                  {selectedItem.property.rating ? (
                    <span className="inline-flex items-center gap-1 text-amber-300">
                      <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                      {Number(selectedItem.property.rating).toFixed(1)}
                    </span>
                  ) : null}
                  {formatDistanceLabel(selectedItem.distanceKm) && (
                    <span className="text-slate-400">
                      · {formatDistanceLabel(selectedItem.distanceKm)}
                    </span>
                  )}
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2.5">
                <div className="whitespace-nowrap">
                  <span className="text-lg font-extrabold text-amber-300">
                    ₹{Number(selectedItem.property.price || 0).toLocaleString('en-IN')}
                  </span>
                  <span className="text-xs text-slate-400">/month</span>
                </div>
                <Link href={`/listings/${selectedItem.property.id}`}>
                  <Button size="sm" className="h-8 whitespace-nowrap px-3 text-xs font-semibold">
                    View Property
                    <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
                  </Button>
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
