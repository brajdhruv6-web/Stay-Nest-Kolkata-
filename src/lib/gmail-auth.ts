'use client';

import {
  Auth,
  getAuth,
  GoogleAuthProvider,
  linkWithPopup,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
} from 'firebase/auth';
import { doc, Firestore, setDoc } from 'firebase/firestore';

export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';

interface GmailSessionState {
  accessToken: string | null;
  email: string | null;
  connectedAt: number | null;
}

// Security: OAuth access tokens are kept strictly in JavaScript memory (never localStorage/sessionStorage).
let sessionState: GmailSessionState = {
  accessToken: null,
  email: null,
  connectedAt: null,
};

let authListenerAttached = false;
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch (err) {
      console.error('Gmail session listener error:', err);
    }
  });
}

export function attachGmailAuthCleanup(auth: Auth | null | undefined) {
  if (!auth || authListenerAttached) return;
  authListenerAttached = true;
  onAuthStateChanged(auth, (firebaseUser) => {
    if (!firebaseUser && sessionState.accessToken) {
      clearGmailAccessToken();
    }
  });
}

export function subscribeGmailSession(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getGmailSession(): GmailSessionState {
  return sessionState;
}

export function getGmailAccessToken(): string | null {
  // Google OAuth access tokens typically expire after ~55-60 minutes
  if (
    sessionState.accessToken &&
    sessionState.connectedAt &&
    Date.now() - sessionState.connectedAt > 55 * 60 * 1000
  ) {
    clearGmailAccessToken();
    return null;
  }
  return sessionState.accessToken;
}

export function clearGmailAccessToken() {
  sessionState = {
    accessToken: null,
    email: null,
    connectedAt: null,
  };
  notifyListeners();
}

function createGmailProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.addScope(GMAIL_SEND_SCOPE);
  provider.setCustomParameters({
    prompt: 'consent select_account',
  });
  return provider;
}

/**
 * Connects the user's Google account with gmail.send permission using the
 * existing Firebase Auth instance. Preserves the current Firebase UID via
 * linkWithPopup / reauthenticateWithPopup when possible, falling back to
 * signInWithPopup when needed.
 */
export async function connectGmailWithPermission(
  authParam?: Auth | null,
  firestore?: Firestore | null
): Promise<{
  accessToken: string;
  email: string | null;
}> {
  const auth = authParam || getAuth();
  if (!auth) {
    throw new Error('Firebase Auth is not initialized yet. Please refresh and try again.');
  }

  attachGmailAuthCleanup(auth);
  const provider = createGmailProvider();
  const currentUser = auth.currentUser;
  const wasDeveloperAccount = currentUser?.email === 'developer@staynestkolkata.app';

  let result;
  if (currentUser) {
    const alreadyHasGoogle = currentUser.providerData.some(
      (p) => p.providerId === 'google.com'
    );

    if (alreadyHasGoogle) {
      try {
        result = await reauthenticateWithPopup(currentUser, provider);
      } catch (err: any) {
        if (
          err?.code === 'auth/user-mismatch' ||
          err?.code === 'auth/credential-already-in-use'
        ) {
          result = await signInWithPopup(auth, provider);
        } else {
          throw err;
        }
      }
    } else {
      try {
        result = await linkWithPopup(currentUser, provider);
      } catch (err: any) {
        if (
          err?.code === 'auth/credential-already-in-use' ||
          err?.code === 'auth/email-already-in-use' ||
          err?.code === 'auth/provider-already-linked' ||
          err?.code === 'auth/account-exists-with-different-credential' ||
          err?.code === 'auth/operation-not-allowed' ||
          err?.code === 'auth/requires-recent-login'
        ) {
          result = await signInWithPopup(auth, provider);
        } else {
          throw err;
        }
      }
    }
  } else {
    result = await signInWithPopup(auth, provider);
  }

  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken;

  if (!accessToken) {
    throw new Error(
      'Google did not return a Gmail sending token. Please approve Gmail permission and try again.'
    );
  }

  const googleProviderInfo = result.user.providerData.find(
    (p) => p.providerId === 'google.com'
  );
  const email = googleProviderInfo?.email || result.user.email || null;

  // Ensure owner developer account retains developer profile if signInWithPopup switched UIDs
  if (
    firestore &&
    (wasDeveloperAccount || email?.toLowerCase() === 'brajdhruv6@gmail.com') &&
    result.user.uid
  ) {
    try {
      await setDoc(
        doc(firestore, 'users', result.user.uid),
        {
          uid: result.user.uid,
          email: (email || result.user.email || '').toLowerCase(),
          name: result.user.displayName || 'Developer',
          role: 'developer',
          status: 'active',
          emailVerified: true,
          contactVerified: true,
          authProvider: 'google',
        },
        { merge: true }
      );
    } catch {
      // non-fatal if non-owner Gmail was picked
    }
  }

  sessionState = {
    accessToken,
    email,
    connectedAt: Date.now(),
  };
  notifyListeners();

  return { accessToken, email };
}
