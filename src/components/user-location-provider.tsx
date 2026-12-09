'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  calculateDistanceKm,
  findNearestLocalAreaName,
  KOLKATA_CENTER,
  type Coordinates,
  type KolkataLocality,
} from '@/lib/geo';

export type LocationStatus = 'locating' | 'live' | 'approximate' | 'manual' | 'denied';

export interface UserLocationState {
  coords: Coordinates | null;
  locationName: string;
  area: string;
  city: string;
  status: LocationStatus;
  accuracyMeters: number | null;
  lastUpdatedAt: number | null;
  errorMessage: string | null;
  refreshLocation: () => void;
  setManualLocality: (locality: KolkataLocality) => void;
}

const UserLocationContext = createContext<UserLocationState | null>(null);

export function UserLocationProvider({ children }: { children: ReactNode }) {
  const [coords, setCoords] = useState<Coordinates | null>(null);
  const [locationName, setLocationName] = useState<string>('Detecting location...');
  const [area, setArea] = useState<string>('');
  const [city, setCity] = useState<string>('');
  const [status, setStatus] = useState<LocationStatus>('locating');
  const [accuracyMeters, setAccuracyMeters] = useState<number | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const watchIdRef = useRef<number | null>(null);
  const lastGeocodedCoordsRef = useRef<Coordinates | null>(null);
  const manualOverrideRef = useRef<boolean>(false);
  const geocodeReqIdRef = useRef<number>(0);

  const reverseGeocode = useCallback(async (lat: number, lng: number, nextStatus: LocationStatus) => {
    const reqId = ++geocodeReqIdRef.current;
    try {
      const res = await fetch(
        `/api/location/geocode?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`,
        { cache: 'no-store' }
      );
      if (reqId !== geocodeReqIdRef.current) return;
      if (res.ok) {
        const data = await res.json();
        const resolvedName =
          typeof data?.locationName === 'string' && data.locationName.trim()
            ? data.locationName.trim()
            : findNearestLocalAreaName(lat, lng);
        setLocationName(resolvedName);
        setArea(data?.area || resolvedName.split(',')[0] || '');
        setCity(data?.city || 'Kolkata');
        setStatus(nextStatus);
        setLastUpdatedAt(Date.now());
        lastGeocodedCoordsRef.current = { lat, lng };
        return;
      }
    } catch {
      // Fallback below
    }

    if (reqId !== geocodeReqIdRef.current) return;
    const fallbackName = findNearestLocalAreaName(lat, lng);
    setLocationName(fallbackName);
    setArea(fallbackName.split(',')[0] || fallbackName);
    setCity(fallbackName.split(',')[1]?.trim() || 'Kolkata');
    setStatus(nextStatus);
    setLastUpdatedAt(Date.now());
    lastGeocodedCoordsRef.current = { lat, lng };
  }, []);

  const fallbackToApproximateLocation = useCallback(async (reason: string) => {
    setErrorMessage(reason);

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      try {
        const res = await fetch('https://get.geojs.io/v1/ip/geo.json', {
          signal: controller.signal,
          cache: 'no-store',
        });
        if (res.ok) {
          const data = await res.json();
          const lat = Number(data?.latitude);
          const lng = Number(data?.longitude);
          if (Number.isFinite(lat) && Number.isFinite(lng)) {
            setCoords({ lat, lng });
            setAccuracyMeters(null);
            await reverseGeocode(lat, lng, 'approximate');
            return;
          }
        }
      } finally {
        clearTimeout(timer);
      }
    } catch {
      // Fall back cleanly to default center below
    }

    setCoords(KOLKATA_CENTER);
    setLocationName('Near Central Kolkata');
    setArea('Central Kolkata');
    setCity('Kolkata');
    setStatus('denied');
    setLastUpdatedAt(Date.now());
  }, [reverseGeocode]);

  const handlePositionSuccess = useCallback(
    (position: GeolocationPosition) => {
      if (manualOverrideRef.current) return;
      const lat = position.coords.latitude;
      const lng = position.coords.longitude;
      const accuracy = Number.isFinite(position.coords.accuracy)
        ? Math.round(position.coords.accuracy)
        : null;

      setCoords({ lat, lng });
      setAccuracyMeters(accuracy);
      setErrorMessage(null);

      // Re-geocode if first fix or user moved more than 50 meters
      const prev = lastGeocodedCoordsRef.current;
      const movedKm = prev ? calculateDistanceKm(prev.lat, prev.lng, lat, lng) : Infinity;
      if (!prev || movedKm >= 0.05) {
        void reverseGeocode(lat, lng, 'live');
      } else {
        setStatus('live');
        setLastUpdatedAt(Date.now());
      }
    },
    [reverseGeocode]
  );

  const attachWatchPosition = useCallback(() => {
    if (watchIdRef.current !== null || typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      return;
    }
    watchIdRef.current = navigator.geolocation.watchPosition(
      handlePositionSuccess,
      () => {
        // Keep the existing successful fix if an intermittent watch error occurs
      },
      {
        enableHighAccuracy: true,
        maximumAge: 10000,
        timeout: 15000,
      }
    );
  }, [handlePositionSuccess]);

  const startLiveTracking = useCallback(() => {
    manualOverrideRef.current = false;
    lastGeocodedCoordsRef.current = null;
    setStatus('locating');
    setErrorMessage(null);

    if (typeof window === 'undefined' || !('geolocation' in navigator)) {
      void fallbackToApproximateLocation('Location access is not supported by this browser.');
      return;
    }

    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }

    // Step 1: Try high-accuracy GPS first
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        handlePositionSuccess(pos);
        attachWatchPosition();
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          void fallbackToApproximateLocation(
            'GPS permission blocked. Enable location in browser or pick your area.'
          );
          return;
        }
        // Step 2: If high-accuracy GPS timed out indoors, retry network/Wi-Fi triangulation before IP fallback
        navigator.geolocation.getCurrentPosition(
          (fallbackPos) => {
            handlePositionSuccess(fallbackPos);
            attachWatchPosition();
          },
          () => {
            void fallbackToApproximateLocation(
              'Could not lock live GPS signal right now. Using nearby area.'
            );
          },
          {
            enableHighAccuracy: false,
            maximumAge: 30000,
            timeout: 7000,
          }
        );
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 9000,
      }
    );
  }, [attachWatchPosition, fallbackToApproximateLocation, handlePositionSuccess]);

  useEffect(() => {
    startLiveTracking();
    const handleVisibilityChange = () => {
      if (
        document.visibilityState === 'visible' &&
        !manualOverrideRef.current &&
        watchIdRef.current === null
      ) {
        startLiveTracking();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (watchIdRef.current !== null && typeof navigator !== 'undefined' && 'geolocation' in navigator) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [startLiveTracking]);

  const setManualLocality = useCallback((locality: KolkataLocality) => {
    manualOverrideRef.current = true;
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setCoords({ lat: locality.lat, lng: locality.lng });
    setLocationName(locality.name);
    setArea(locality.name.split(',')[0] || locality.name);
    setCity(locality.name.split(',')[1]?.trim() || 'Kolkata');
    setStatus('manual');
    setAccuracyMeters(null);
    setErrorMessage(null);
    setLastUpdatedAt(Date.now());
  }, []);

  return (
    <UserLocationContext.Provider
      value={{
        coords,
        locationName,
        area,
        city,
        status,
        accuracyMeters,
        lastUpdatedAt,
        errorMessage,
        refreshLocation: startLiveTracking,
        setManualLocality,
      }}
    >
      {children}
    </UserLocationContext.Provider>
  );
}

export function useUserLocation(): UserLocationState {
  const ctx = useContext(UserLocationContext);
  if (!ctx) {
    return {
      coords: null,
      locationName: 'Detecting location...',
      area: '',
      city: '',
      status: 'locating',
      accuracyMeters: null,
      lastUpdatedAt: null,
      errorMessage: null,
      refreshLocation: () => {},
      setManualLocality: () => {},
    };
  }
  return ctx;
}
