
'use client';

import React, { DependencyList, createContext, useContext, ReactNode, useMemo, useState, useEffect } from 'react';
import { FirebaseApp } from 'firebase/app';
import { Firestore, doc, onSnapshot, FirestoreError, Timestamp, updateDoc, deleteField } from 'firebase/firestore';
import { Auth, User as FirebaseUser, onAuthStateChanged, signOut as firebaseSignOut } from 'firebase/auth';
import { evaluateAccountAccess } from '@/lib/account-status';

// --- Consolidated Interfaces ---
export interface UserProfile {
  uid: string;
  email: string;
  name: string;
  phoneNumber?: string;
  role: 'student' | 'landlord' | 'developer';
  subscriptionPlan?: 'Daily Pass' | '3 Days' | '1 Week Plan' | 'Book Now Pass';
  subscriptionExpires?: Timestamp;
  bookNowExpires?: Timestamp;
  status?: 'active' | 'deleted' | 'frozen';
  frozenUntil?: Timestamp;
  deletedUntil?: Timestamp;
  isTrusted?: boolean;
  trustedExpires?: Timestamp;
  isTester?: boolean;
  testerAccessExpires?: Timestamp;
  wishlist?: string[];
  lastCheckedMessages?: Timestamp;
  lastAppVersion?: string;
  emailVerified?: boolean;
  phoneVerified?: boolean;
  contactVerified?: boolean;
  authProvider?: 'password' | 'google' | 'developer';
  freeWeekClaimedAt?: Timestamp;
  securityQuestion?: string;
  coins?: number;
  totalCoinsEarned?: number;
  lastWatchEarnDate?: string;
  watchEarnCountToday?: number;
  lastDailyCheckIn?: string;
  checkInStreak?: number;
}

export interface User extends FirebaseUser {
  profile: UserProfile | null;
}

const OWNER_DEVELOPER_EMAIL = 'brajdhruv6@gmail.com';

/**
 * Attaches the Firestore UserProfile to a FirebaseUser while preserving all
 * FirebaseUser prototype methods (getIdToken, reload, etc.) and creating a fresh
 * object reference for React state updates.
 */
function attachProfileToUser(firebaseUser: FirebaseUser, profile: UserProfile): User {
  const enriched = Object.create(Object.getPrototypeOf(firebaseUser));
  Object.assign(enriched, firebaseUser, {
    profile,
    getIdToken: (forceRefresh?: boolean) => firebaseUser.getIdToken(forceRefresh),
    getIdTokenResult: (forceRefresh?: boolean) => firebaseUser.getIdTokenResult(forceRefresh),
    reload: () => firebaseUser.reload(),
    delete: () => firebaseUser.delete(),
    toJSON: () => firebaseUser.toJSON(),
  });
  return enriched as User;
}

interface FirebaseProviderProps {
  children: ReactNode;
  firebaseApp?: FirebaseApp | null;
  firestore?: Firestore | null;
  auth?: Auth | null;
}

// The shape of the context provided to the app
export interface FirebaseContextState {
  areServicesAvailable: boolean;
  firebaseApp: FirebaseApp | null;
  firestore: Firestore | null;
  auth: Auth | null;
  user: User | null; // This is now the rich user object with the profile
  isUserLoading: boolean;
  userError: Error | null;
}

// React Context
export const FirebaseContext = createContext<FirebaseContextState | undefined>(undefined);

/**
 * FirebaseProvider is now the single source of truth for Firebase services
 * and the user's authentication state, including their profile data.
 */
export const FirebaseProvider: React.FC<FirebaseProviderProps> = ({
  children,
  firebaseApp,
  firestore,
  auth,
}) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    if (!auth || !firestore) {
      setUser(null);
      setLoading(false);
      setError(null);
      return;
    }

    setLoading(true);
    let unsubProfile: (() => void) | null = null;
    let missingProfileTimer: ReturnType<typeof setTimeout> | null = null;

    const clearMissingTimer = () => {
      if (missingProfileTimer) {
        clearTimeout(missingProfileTimer);
        missingProfileTimer = null;
      }
    };

    const unsubscribeAuth = onAuthStateChanged(auth, (firebaseUser) => {
      unsubProfile?.(); // Unsubscribe from previous profile listener
      unsubProfile = null;
      clearMissingTimer();

      if (firebaseUser) {
        const userDocRef = doc(firestore, 'users', firebaseUser.uid);
        unsubProfile = onSnapshot(userDocRef, (docSnap) => {
          if (docSnap.exists()) {
            clearMissingTimer();
            const rawProfile = docSnap.data() as UserProfile;
            const isVerifiedOwnerDev =
              firebaseUser.email?.toLowerCase() === OWNER_DEVELOPER_EMAIL &&
              Boolean(firebaseUser.emailVerified);
            const profile: UserProfile = isVerifiedOwnerDev
              ? { ...rawProfile, role: 'developer', status: 'active' }
              : rawProfile;
            const now = new Date();
            const access = evaluateAccountAccess(profile, now);

            if (!access.allowed) {
              sessionStorage.setItem('signout_reason', access.reason);
              firebaseSignOut(auth).catch((err) => {
                console.error('FirebaseProvider: Failed to sign out user:', err);
              });
              setUser(null);
            } else if (access.shouldAutoRecover) {
              const recoveryPayload =
                profile.status === 'deleted'
                  ? { status: 'active' as const, deletedUntil: deleteField() }
                  : { status: 'active' as const, frozenUntil: deleteField() };
              updateDoc(docSnap.ref, recoveryPayload).catch((err) => {
                console.error('FirebaseProvider: Failed to auto-recover expired account restriction:', err);
              });
              const { frozenUntil: _f, deletedUntil: _d, ...restProfile } = profile;
              setUser(attachProfileToUser(firebaseUser, { ...restProfile, status: 'active' }));
            } else {
              setUser(attachProfileToUser(firebaseUser, profile));
            }
            setLoading(false);
          } else {
            // Keep verified owner developer signed in smoothly (e.g. after connecting Personal Gmail OAuth in Admin)
            if (
              firebaseUser.email?.toLowerCase() === OWNER_DEVELOPER_EMAIL &&
              firebaseUser.emailVerified
            ) {
              clearMissingTimer();
              setUser(
                attachProfileToUser(firebaseUser, {
                  uid: firebaseUser.uid,
                  email: firebaseUser.email,
                  name: firebaseUser.displayName || 'Developer',
                  role: 'developer',
                  status: 'active',
                  emailVerified: true,
                  contactVerified: true,
                  authProvider: 'google',
                })
              );
              setLoading(false);
              return;
            }

            // Avoid signing out newly registered users or Google users completing name onboarding
            const isSigningUp =
              typeof window !== 'undefined' &&
              (sessionStorage.getItem('signup_in_progress') === 'true' ||
                sessionStorage.getItem('google_onboarding_pending') === 'true');
            const creationTimeMs = firebaseUser.metadata?.creationTime
              ? new Date(firebaseUser.metadata.creationTime).getTime()
              : 0;
            const isFreshAccount = creationTimeMs > 0 && Date.now() - creationTimeMs < 20000;

            if (isSigningUp || isFreshAccount) {
              if (
                typeof window !== 'undefined' &&
                sessionStorage.getItem('google_onboarding_pending') === 'true'
              ) {
                setUser(null);
                setLoading(false);
              }
              return;
            }

            clearMissingTimer();
            missingProfileTimer = setTimeout(() => {
              const stillSigningUp =
                typeof window !== 'undefined' &&
                (sessionStorage.getItem('signup_in_progress') === 'true' ||
                  sessionStorage.getItem('google_onboarding_pending') === 'true');
              if (stillSigningUp) return;

              sessionStorage.setItem('signout_reason', 'Your user profile could not be found.');
              firebaseSignOut(auth).catch((err) => {
                console.error('FirebaseProvider: Failed to sign out missing-profile user:', err);
              });
              setUser(null);
              setLoading(false);
            }, 3500);
          }
        }, (err: FirestoreError) => {
          clearMissingTimer();
          console.error("FirebaseProvider: Profile snapshot error:", err);
          setError(err);
          setUser(null);
          setLoading(false);
        });
      } else {
        // No firebaseUser
        setUser(null);
        setLoading(false);
      }
    }, (err) => {
      console.error("FirebaseProvider: onAuthStateChanged error:", err);
      setError(err);
      setLoading(false);
    });

    return () => {
      clearMissingTimer();
      unsubscribeAuth();
      unsubProfile?.();
    };
  }, [auth, firestore]);

  const contextValue = useMemo((): FirebaseContextState => ({
    areServicesAvailable: !!(firebaseApp && firestore && auth),
    firebaseApp: firebaseApp ?? null,
    firestore: firestore ?? null,
    auth: auth ?? null,
    user,
    isUserLoading: loading,
    userError: error,
  }), [firebaseApp, firestore, auth, user, loading, error]);

  return (
    <FirebaseContext.Provider value={contextValue}>
      {children}
    </FirebaseContext.Provider>
  );
};

export const useFirebase = (): FirebaseContextState => {
  const context = useContext(FirebaseContext);
  if (context === undefined) {
    throw new Error('useFirebase must be used within a FirebaseProvider.');
  }
  return context;
};

export const useAuth = (): Auth | null => useFirebase().auth;
export const useFirestore = (): Firestore | null => useFirebase().firestore;
export const useFirebaseApp = (): FirebaseApp | null => useFirebase().firebaseApp;

type MemoFirebase <T> = T & {__memo?: boolean};

export function useMemoFirebase<T>(factory: () => T, deps: DependencyList): T | (MemoFirebase<T>) {
  const memoized = useMemo(factory, deps);
  if(typeof memoized !== 'object' || memoized === null) return memoized;
  (memoized as MemoFirebase<T>).__memo = true;
  return memoized;
}

    
