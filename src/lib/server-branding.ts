import firebaseConfig from '../../firebase-applet-config.json';

interface CachedBranding {
  ceoNames: string | null;
  fetchedAt: number;
}

let serverCache: CachedBranding | null = null;
const CACHE_TTL_MS = 20_000;

/**
 * Fetches the live CEO names from Firestore on the server so SSR HTML
 * renders the latest CEO names immediately with zero flash of old defaults.
 */
export async function fetchLiveCeoNames(): Promise<string | null> {
  if (serverCache && Date.now() - serverCache.fetchedAt < CACHE_TTL_MS) {
    return serverCache.ceoNames;
  }

  const config = firebaseConfig as { projectId?: string; firestoreDatabaseId?: string };
  const projectId = config.projectId;
  const databaseId = config.firestoreDatabaseId || '(default)';
  if (!projectId) return null;

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents/app_settings/branding`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);

  try {
    const res = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });

    if (!res.ok) {
      return null;
    }

    const json = await res.json();
    const rawName = json?.fields?.ceoNames?.stringValue;
    const resolved =
      typeof rawName === 'string' && rawName.trim().length > 0 ? rawName.trim() : null;
    serverCache = { ceoNames: resolved, fetchedAt: Date.now() };
    return resolved;
  } catch (error: any) {
    // Gracefully fall back to client Firestore listener on timeout/abort without noisy dev overlay
    if (error?.name !== 'AbortError') {
      console.warn('Server branding fetch unavailable, using client listener:', error?.message || error);
    }
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
