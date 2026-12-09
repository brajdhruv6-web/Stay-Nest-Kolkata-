
'use client';

import React, { useState, useEffect, type ReactNode } from 'react';
import { FirebaseProvider, useAuth, useFirestore } from '@/firebase/provider';
import { initializeFirebase } from '@/firebase';
import { getRedirectResult, signOut } from 'firebase/auth';
import { doc, getDoc, setDoc, updateDoc, deleteField } from 'firebase/firestore';
import type { UserProfile } from './auth/use-user';
import { useToast } from '@/hooks/use-toast';
import { FirebaseErrorListener } from '@/components/FirebaseErrorListener';
import type { FirebaseApp } from 'firebase/app';
import type { Auth } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import { logUserActivity } from '@/lib/firebase/auth';
import { evaluateAccountAccess } from '@/lib/account-status';

function AuthHandler({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const firestore = useFirestore();
  const { toast } = useToast();

  useEffect(() => {
    if (!auth || !firestore) return;

    getRedirectResult(auth)
      .then(async (result) => {
        if (!result) return;
        
        const user = result.user;
        const userDocRef = doc(firestore, 'users', user.uid);
        const userDoc = await getDoc(userDocRef);
        let userProfile: UserProfile | null = null;

        if (!userDoc.exists()) {
          toast({ title: 'Welcome!', description: 'Finalizing your sign-up...' });
          const intendedRole = sessionStorage.getItem('intendedRole') || 'student';
          sessionStorage.removeItem('intendedRole');

          userProfile = {
            uid: user.uid,
            email: user.email!,
            name: user.displayName || 'Google User',
            role: intendedRole as 'student' | 'landlord',
            status: 'active',
          };
          await setDoc(userDocRef, userProfile);
        } else {
          userProfile = userDoc.data() as UserProfile;
        }

        const now = new Date();
        // --- STATUS CHECKING LOGIC ---
        const access = evaluateAccountAccess(userProfile, now);
        if (!access.allowed) {
          await signOut(auth);
          toast({ variant: 'destructive', title: 'Sign-in Failed', description: access.reason });
          return;
        }
        if (access.shouldAutoRecover) {
          const recoveryPayload =
            userProfile.status === 'deleted'
              ? { status: 'active' as const, deletedUntil: deleteField() }
              : { status: 'active' as const, frozenUntil: deleteField() };
          await updateDoc(userDocRef, recoveryPayload).catch(() => undefined);
          userProfile = { ...userProfile, status: 'active', frozenUntil: undefined, deletedUntil: undefined };
        }
        // --- END STATUS CHECKING LOGIC ---

        toast({ title: 'Welcome!', description: 'You are now signed in.' });
        await logUserActivity(firestore, userProfile);
      })
      .catch((error) => {
        console.error('Google Sign-in failed after redirect', error);
        toast({
          variant: 'destructive',
          title: 'Google Sign-in failed',
          description: error.message || 'An unexpected error occurred.',
        });
      });
  }, [auth, firestore, toast]);

  return <>{children}</>;
}


interface FirebaseServices {
    firebaseApp: FirebaseApp;
    auth: Auth;
    firestore: Firestore;
}

export function FirebaseClientProvider({ children }: { children: ReactNode }) {
  const [services, setServices] = useState<FirebaseServices | null>(null);

  useEffect(() => {
    setServices(initializeFirebase());
  }, []);

  return (
    <FirebaseProvider
      firebaseApp={services?.firebaseApp}
      auth={services?.auth}
      firestore={services?.firestore}
    >
      {services ? (
        <>
          <FirebaseErrorListener />
          <AuthHandler>{children}</AuthHandler>
        </>
      ) : (
        children
      )}
    </FirebaseProvider>
  );
}
