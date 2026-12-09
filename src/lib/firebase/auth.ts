'use client';
import {
  Auth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword as firebaseSignInWithEmailAndPassword,
  signOut as firebaseSignOut,
  sendEmailVerification,
  sendPasswordResetEmail,
  updateProfile,
  type User as FirebaseAuthUser,
  type UserCredential,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  RecaptchaVerifier,
} from 'firebase/auth';
import {
  doc,
  setDoc,
  getDoc,
  updateDoc,
  deleteField,
  Firestore,
  collection,
  addDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { errorEmitter } from '@/firebase/error-emitter';
import { FirestorePermissionError } from '@/firebase/errors';
import type { UserProfile } from '@/firebase/auth/use-user';
import { evaluateAccountAccess } from '@/lib/account-status';
import { validateStrictEmail, validateStrictPhone } from '@/lib/strict-validation';
import {
  validateLoginEmail,
  validateSecurityQuestionInput,
} from '@/lib/security-questions';
import { sendRealEmailNotifications } from '@/lib/email-notifications';

export interface PendingGoogleUser {
  uid: string;
  email: string;
  suggestedName: string;
  photoURL?: string;
}

export async function logUserActivity(firestore: Firestore, userProfile: UserProfile) {
  if (!userProfile) return;

  let activityLogCollectionName: string;
  let logData: object;

  switch (userProfile.role) {
    case 'student':
      activityLogCollectionName = 'user_activity_logs';
      logData = {
        userId: userProfile.uid,
        userName: userProfile.name,
        userEmail: userProfile.email,
        timestamp: new Date(),
      };
      break;
    case 'landlord':
      if (typeof window !== 'undefined') {
        sessionStorage.setItem('landlordUsername', userProfile.name);
      }
      activityLogCollectionName = 'landlord_activity_logs';
      logData = { username: userProfile.email, timestamp: new Date() };
      break;
    case 'developer':
      activityLogCollectionName = 'developer_activity_logs';
      logData = { username: userProfile.email, timestamp: new Date() };
      break;
    default:
      return;
  }

  try {
    const activityLogsRef = collection(firestore, activityLogCollectionName);
    await addDoc(activityLogsRef, logData);
  } catch (error) {
    console.error(`Error initiating user activity logging for ${userProfile.role}:`, error);
  }
}

// Allowed developer security keys (primary key: devloper@22)
const DEVELOPER_SECURITY_KEYS = new Set(
  [
    'devloper@22',
    'devloperrentals@',
    process.env.NEXT_PUBLIC_DEVELOPER_ACCESS_KEY?.trim(),
  ].filter((k): k is string => Boolean(k && k.length > 0))
);

// Internal email & password for Firebase Auth so developer key changes never lock out existing accounts
const AUTH_EMAIL = 'developer@staynestkolkata.app';
const INTERNAL_DEV_AUTH_PASSWORD = 'devloper@22_staynest_auth';
const PROFILE_EMAIL = 'brajgorai@gmail.com';

export async function signInWithDeveloperKey(auth: Auth, firestore: Firestore, key: string) {
  const trimmedKey = String(key || '').trim();
  if (!DEVELOPER_SECURITY_KEYS.has(trimmedKey)) {
    throw new Error('The security key is incorrect.');
  }

  let userCredential: UserCredential | null = null;
  const candidatePasswords = Array.from(
    new Set([INTERNAL_DEV_AUTH_PASSWORD, trimmedKey, 'devloper@22', 'devloperrentals@'])
  );

  for (const pwd of candidatePasswords) {
    try {
      userCredential = await firebaseSignInWithEmailAndPassword(auth, AUTH_EMAIL, pwd);
      break;
    } catch (err: any) {
      const code = err?.code || '';
      if (
        code !== 'auth/invalid-credential' &&
        code !== 'auth/user-not-found' &&
        code !== 'auth/wrong-password'
      ) {
        console.error('Developer sign-in failed unexpectedly:', err);
        throw err;
      }
    }
  }

  if (!userCredential) {
    try {
      userCredential = await createUserWithEmailAndPassword(
        auth,
        AUTH_EMAIL,
        INTERNAL_DEV_AUTH_PASSWORD
      );
    } catch (creationError: any) {
      console.error('Developer account creation failed:', creationError);
      if (creationError?.code === 'auth/email-already-in-use') {
        throw new Error(
          'Developer auth account exists with a different password. Please contact support.'
        );
      }
      throw creationError;
    }
  }

  const user = userCredential.user;
  const userDocRef = doc(firestore, 'users', user.uid);
  const userDoc = await getDoc(userDocRef);

  let userProfile: UserProfile;
  if (!userDoc.exists()) {
    userProfile = {
      uid: user.uid,
      email: PROFILE_EMAIL,
      name: 'Universal Developer',
      role: 'developer',
      status: 'active',
      authProvider: 'developer',
      emailVerified: true,
      contactVerified: true,
    };
    await setDoc(userDocRef, userProfile);
  } else {
    const existing = userDoc.data() as UserProfile;
    userProfile = {
      ...existing,
      uid: user.uid,
      role: 'developer',
      status: 'active',
    };
    if (existing.role !== 'developer') {
      await setDoc(userDocRef, userProfile, { merge: true });
    }
  }

  await logUserActivity(firestore, userProfile);
  return { userCredential, userProfile };
}

export async function saveUserSecurityQuestion(
  firestore: Firestore,
  firebaseUser: FirebaseAuthUser,
  params: { question: string; answer: string }
): Promise<{ ok: boolean; question?: string; error?: string }> {
  const check = validateSecurityQuestionInput(params.question, params.answer);
  if (!check.valid) {
    return { ok: false, error: check.error || 'Please enter a valid security question and answer.' };
  }

  try {
    const idToken = await firebaseUser.getIdToken();
    const res = await fetch('/api/auth/security-question', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-firebase-id-token': idToken,
      },
      body: JSON.stringify({
        action: 'save',
        question: check.cleanQuestion,
        answer: check.cleanAnswer,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || 'Could not save security question.' };
    }

    // Persist the question label (never the answer!) in owner-private Firestore doc so profile displays it across restarts
    try {
      await setDoc(
        doc(firestore, 'users', firebaseUser.uid, 'notifications', 'account_security_question'),
        {
          userId: firebaseUser.uid,
          type: 'security_question_config',
          securityQuestion: check.cleanQuestion,
          updatedAt: serverTimestamp(),
          read: true,
        },
        { merge: true }
      );
    } catch (fsErr) {
      console.warn('Non-fatal Firestore security question sync error:', fsErr);
    }

    return { ok: true, question: check.cleanQuestion };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Could not save security question.' };
  }
}

export async function fetchUserSecurityQuestion(
  firestore: Firestore,
  firebaseUser: FirebaseAuthUser,
  profileSecurityQuestion?: string
): Promise<string | null> {
  // 1. Check owner-private Firestore doc first (survives server restarts)
  try {
    const cfgSnap = await getDoc(
      doc(firestore, 'users', firebaseUser.uid, 'notifications', 'account_security_question')
    );
    if (cfgSnap.exists()) {
      const q = cfgSnap.data()?.securityQuestion;
      if (typeof q === 'string' && q.trim().length > 0) {
        return q.trim();
      }
    }
  } catch {
    // fall through
  }

  // 2. Check server store
  try {
    const idToken = await firebaseUser.getIdToken();
    const res = await fetch('/api/auth/security-question', {
      method: 'GET',
      headers: { 'x-firebase-id-token': idToken },
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.ok && typeof data.question === 'string' && data.question.trim()) {
      return data.question.trim();
    }
  } catch {
    // fall through
  }

  return profileSecurityQuestion?.trim() || null;
}

export async function sendUserPasswordResetEmail(
  auth: Auth,
  email: string
): Promise<{ ok: boolean; error?: string }> {
  const emailCheck = validateLoginEmail(email);
  if (!emailCheck.valid) {
    return { ok: false, error: emailCheck.error || 'Please enter a valid email address.' };
  }

  try {
    await sendPasswordResetEmail(auth, emailCheck.normalized);
    return { ok: true };
  } catch (error: any) {
    console.error('sendPasswordResetEmail error:', error);
    const code = error?.code || '';
    if (code === 'auth/user-not-found') {
      return { ok: false, error: 'No account found with this email address. Please sign up first.' };
    }
    if (code === 'auth/invalid-email') {
      return { ok: false, error: 'Please enter a valid email address.' };
    }
    if (code === 'auth/too-many-requests') {
      return { ok: false, error: 'Too many reset requests. Please wait a few minutes and try again.' };
    }
    if (code === 'auth/network-request-failed') {
      return { ok: false, error: 'Network error. Check your internet connection and try again.' };
    }
    return { ok: false, error: error?.message || 'Could not send password reset email.' };
  }
}

export async function signUp(auth: Auth, firestore: Firestore, formData: any) {
  const emailCheck = validateStrictEmail(formData.email || '');
  if (!emailCheck.valid) {
    throw new Error(emailCheck.error || 'Please enter a valid email address.');
  }

  let phoneNumber: string | undefined;
  const rawPhone = String(formData.phoneNumber || '').trim();
  if (rawPhone.length > 0) {
    const phoneCheck = validateStrictPhone(rawPhone);
    if (!phoneCheck.valid) {
      throw new Error(phoneCheck.error || 'Please enter a valid 10-digit mobile number.');
    }
    phoneNumber = phoneCheck.e164;
  }

  const email = emailCheck.normalized;
  const password = String(formData.password || '');
  const name = String(formData.name || '').trim();
  const role = formData.role as 'student' | 'landlord';
  const securityQuestion = String(formData.securityQuestion || '').trim();
  const securityAnswer = String(formData.securityAnswer || '').trim();

  if (name.length < 2) {
    throw new Error('Please enter your full name (at least 2 characters).');
  }

  if (securityQuestion || securityAnswer) {
    const sqCheck = validateSecurityQuestionInput(securityQuestion, securityAnswer);
    if (!sqCheck.valid) {
      throw new Error(sqCheck.error || 'Please enter a valid security question and answer.');
    }
  }

  if (typeof window !== 'undefined') {
    sessionStorage.setItem('signup_in_progress', 'true');
  }

  try {
    const userCredential = await createUserWithEmailAndPassword(auth, email, password);
    const user = userCredential.user;

    try {
      await updateProfile(user, { displayName: name });
    } catch {
      // non-fatal displayName update
    }

    // Send real Firebase Auth email verification link (always works with zero SMTP config!)
    let firebaseVerificationSent = false;
    try {
      await sendEmailVerification(user);
      firebaseVerificationSent = true;
    } catch (verifyErr) {
      console.warn('Non-fatal sendEmailVerification error:', verifyErr);
    }

    const userProfile: Omit<UserProfile, 'wishlist'> = {
      uid: user.uid,
      email: user.email || email,
      name,
      role,
      status: 'active',
      ...(phoneNumber ? { phoneNumber } : {}),
      emailVerified: Boolean(formData.emailVerified ?? false),
      phoneVerified: false,
      contactVerified: Boolean(formData.contactVerified ?? formData.emailVerified ?? false),
      authProvider: 'password',
      ...(securityQuestion ? { securityQuestion: securityQuestion.slice(0, 180) } : {}),
    };

    const userDocRef = doc(firestore, 'users', user.uid);
    try {
      await setDoc(userDocRef, userProfile);
    } catch (error: any) {
      console.error('Sign up Firestore profile write error:', error);
      const permissionError = new FirestorePermissionError({
        path: userDocRef.path,
        operation: 'create',
        requestResourceData: userProfile,
      });
      errorEmitter.emit('permission-error', permissionError);
      throw error;
    }

    // Save hashed security question securely on server & private Firestore doc
    if (securityQuestion && securityAnswer) {
      await saveUserSecurityQuestion(firestore, user, {
        question: securityQuestion,
        answer: securityAnswer,
      });
    }

    if (role === 'landlord') {
      try {
        const landlordsCollection = collection(firestore, 'landlords');
        await addDoc(landlordsCollection, { username: userProfile.email });
        if (typeof window !== 'undefined') {
          sessionStorage.setItem('landlordUsername', userProfile.name);
        }
      } catch (landlordErr) {
        console.error('Non-fatal error registering landlord record during signup:', landlordErr);
      }
    }

    try {
      const notifCollection = collection(firestore, 'users', user.uid, 'notifications');
      await addDoc(notifCollection, {
        userId: user.uid,
        type: 'welcome_free_week',
        title: 'Complimentary 1-Week Golden Premium',
        message:
          'Welcome to Stay Nest Kolkata! Claim your complimentary 7-day 1-Week Golden Premium membership right here in your notification box.',
        createdAt: serverTimestamp(),
        read: false,
        actionUrl: '/',
      });
    } catch (notifErr) {
      console.error('Non-fatal error creating welcome notification during signup:', notifErr);
    }

    // Auto-register user in community_members & send real-time 24K Gold Welcome Email
    try {
      await addDoc(collection(firestore, 'community_members'), {
        name: name.slice(0, 100),
        email: email.slice(0, 160),
        ...(phoneNumber ? { phoneNumber } : {}),
        subscribed: true,
        userId: user.uid,
        createdAt: serverTimestamp(),
      });
    } catch {
      // non-fatal
    }

    void sendRealEmailNotifications(
      {
        type: 'community_welcome',
        recipients: [{ email, name }],
      },
      user
    );

    try {
      await logUserActivity(firestore, userProfile as UserProfile);
    } catch (logErr) {
      console.error('Non-fatal error logging signup activity:', logErr);
    }

    return Object.assign(userCredential, { firebaseVerificationSent });
  } catch (error) {
    console.error('Sign up error:', error);
    throw error;
  } finally {
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('signup_in_progress');
    }
  }
}

export async function signInWithEmailPassword(
  auth: Auth,
  firestore: Firestore,
  email: string,
  password: string
): Promise<{ userCredential?: UserCredential; userProfile?: UserProfile; error?: any }> {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (cleanEmail !== AUTH_EMAIL) {
    const loginCheck = validateLoginEmail(cleanEmail);
    if (!loginCheck.valid) {
      return {
        error: {
          message: loginCheck.error || 'Please enter a valid email address.',
        },
      };
    }
  }

  try {
    const userCredential = await firebaseSignInWithEmailAndPassword(auth, cleanEmail, password);
    const user = userCredential.user;
    const userDocRef = doc(firestore, 'users', user.uid);
    const userDoc = await getDoc(userDocRef);

    let userProfile: UserProfile;

    if (!userDoc.exists()) {
      // Recover gracefully if Firebase Auth account exists from an interrupted prior signup
      const fallbackName =
        user.displayName?.trim() ||
        cleanEmail.split('@')[0]?.replace(/[._-]+/g, ' ') ||
        'Stay Nest Member';
      userProfile = {
        uid: user.uid,
        email: user.email || cleanEmail,
        name: fallbackName.slice(0, 100),
        role: 'student',
        status: 'active',
        emailVerified: Boolean(user.emailVerified),
        contactVerified: Boolean(user.emailVerified),
        authProvider: 'password',
      };
      try {
        await setDoc(userDocRef, userProfile);
      } catch (recreateErr) {
        console.error('Could not recover missing profile doc during sign-in:', recreateErr);
        await firebaseSignOut(auth);
        return {
          error: {
            message: 'Could not load your account profile. Please try signing up or contact support.',
          },
        };
      }
    } else {
      userProfile = userDoc.data() as UserProfile;
    }

    const now = new Date();
    const access = evaluateAccountAccess(userProfile, now);
    if (!access.allowed) {
      await firebaseSignOut(auth);
      return { error: { message: access.reason } };
    }
    if (access.shouldAutoRecover) {
      const recoveryPayload =
        userProfile.status === 'deleted'
          ? { status: 'active' as const, deletedUntil: deleteField() }
          : { status: 'active' as const, frozenUntil: deleteField() };
      await updateDoc(userDocRef, recoveryPayload).catch(() => undefined);
      userProfile = { ...userProfile, status: 'active', frozenUntil: undefined, deletedUntil: undefined };
    }

    await logUserActivity(firestore, userProfile);
    return { userCredential, userProfile };
  } catch (error: any) {
    console.error('Sign in with email/password error:', error);
    if (
      error.code === 'auth/invalid-credential' ||
      error.code === 'auth/user-not-found' ||
      error.code === 'auth/wrong-password'
    ) {
      return {
        error: {
          code: error.code,
          message: 'Incorrect email or password. Use "Forgot Password?" if you need to reset it.',
        },
      };
    }
    if (error.code === 'auth/too-many-requests') {
      return {
        error: {
          code: error.code,
          message: 'Too many failed sign-in attempts. Wait a few minutes or use "Forgot Password?".',
        },
      };
    }
    if (error.code === 'auth/network-request-failed') {
      return {
        error: {
          code: error.code,
          message: 'Network error. Please check your internet connection and try again.',
        },
      };
    }
    return { error };
  }
}

export async function signOut(auth: Auth) {
  if (typeof window !== 'undefined') {
    sessionStorage.removeItem('landlordUsername');
    sessionStorage.removeItem('google_onboarding_pending');
  }
  return firebaseSignOut(auth);
}

/**
 * Authenticates via real Google Account popup.
 * - Existing users sign in immediately.
 * - New Google users return `needsNameCompletion: true` so they only need to enter their Name to create their account.
 */
export async function signInWithGoogle(
  auth: Auth,
  role: 'student' | 'landlord',
  firestore?: Firestore | null
): Promise<{
  userProfile?: UserProfile;
  needsNameCompletion?: boolean;
  pendingGoogleUser?: PendingGoogleUser;
  error?: any;
}> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  if (typeof window !== 'undefined') {
    sessionStorage.setItem('intendedRole', role);
    sessionStorage.setItem('signup_in_progress', 'true');
    sessionStorage.setItem('google_onboarding_pending', 'true');
  }

  try {
    const result = await signInWithPopup(auth, provider);
    const user = result.user;

    if (!firestore) {
      return { error: { message: 'Database connection is initializing. Please try again.' } };
    }

    const userDocRef = doc(firestore, 'users', user.uid);
    const userDoc = await getDoc(userDocRef);

    if (!userDoc.exists()) {
      // New Google user — hold onboarding flag so FirebaseProvider lets them enter their name
      return {
        needsNameCompletion: true,
        pendingGoogleUser: {
          uid: user.uid,
          email: user.email || '',
          suggestedName: user.displayName || '',
          photoURL: user.photoURL || undefined,
        },
      };
    }

    // Returning user — clear onboarding flag and sign in immediately
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('google_onboarding_pending');
    }

    let userProfile = userDoc.data() as UserProfile;
    const now = new Date();
    const access = evaluateAccountAccess(userProfile, now);
    if (!access.allowed) {
      await firebaseSignOut(auth);
      return { error: { message: access.reason } };
    }
    if (access.shouldAutoRecover) {
      const recoveryPayload =
        userProfile.status === 'deleted'
          ? { status: 'active' as const, deletedUntil: deleteField() }
          : { status: 'active' as const, frozenUntil: deleteField() };
      await updateDoc(userDocRef, recoveryPayload).catch(() => undefined);
      userProfile = { ...userProfile, status: 'active', frozenUntil: undefined, deletedUntil: undefined };
    }

    await logUserActivity(firestore, userProfile);
    return { userProfile, needsNameCompletion: false };
  } catch (error: any) {
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('google_onboarding_pending');
    }
    console.error('Google sign-in popup error:', error);
    if (error?.code === 'auth/popup-blocked') {
      try {
        await signInWithRedirect(auth, provider);
        return {};
      } catch (redirectError) {
        console.error('Google sign-in redirect fallback error:', redirectError);
        return { error: redirectError };
      }
    }
    return { error };
  } finally {
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('signup_in_progress');
    }
  }
}

/**
 * Completes account creation for a newly authenticated Google user after they provide their Name.
 */
export async function completeGoogleAccountCreation(
  auth: Auth,
  firestore: Firestore,
  params: {
    name: string;
    role: 'student' | 'landlord';
    phoneNumber?: string;
    securityQuestion?: string;
    securityAnswer?: string;
  }
): Promise<{ userProfile?: UserProfile; error?: any }> {
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.email) {
    return { error: { message: 'Google session expired. Please click Continue with Google again.' } };
  }

  const cleanName = String(params.name || '').trim();
  if (cleanName.length < 2) {
    return { error: { message: 'Please enter your full name (at least 2 characters).' } };
  }

  let normalizedPhone: string | undefined;
  if (params.phoneNumber && params.phoneNumber.trim().length > 0) {
    const phoneCheck = validateStrictPhone(params.phoneNumber);
    if (!phoneCheck.valid) {
      return { error: { message: phoneCheck.error || 'Please enter a real 10-digit mobile number.' } };
    }
    normalizedPhone = phoneCheck.e164;
  }

  const cleanQuestion = String(params.securityQuestion || '').trim();
  const cleanAnswer = String(params.securityAnswer || '').trim();
  if (cleanQuestion || cleanAnswer) {
    const sqCheck = validateSecurityQuestionInput(cleanQuestion, cleanAnswer);
    if (!sqCheck.valid) {
      return { error: { message: sqCheck.error || 'Please enter a valid security question and answer.' } };
    }
  }

  if (typeof window !== 'undefined') {
    sessionStorage.setItem('signup_in_progress', 'true');
  }

  try {
    try {
      await updateProfile(currentUser, { displayName: cleanName });
    } catch {
      // non-fatal
    }

    const userProfile: UserProfile = {
      uid: currentUser.uid,
      email: currentUser.email.toLowerCase(),
      name: cleanName,
      role: params.role,
      status: 'active',
      emailVerified: true,
      contactVerified: true,
      authProvider: 'google',
      ...(normalizedPhone ? { phoneNumber: normalizedPhone } : {}),
      ...(cleanQuestion ? { securityQuestion: cleanQuestion.slice(0, 180) } : {}),
    };

    const userDocRef = doc(firestore, 'users', currentUser.uid);
    await setDoc(userDocRef, userProfile);

    if (cleanQuestion && cleanAnswer) {
      await saveUserSecurityQuestion(firestore, currentUser, {
        question: cleanQuestion,
        answer: cleanAnswer,
      });
    }

    if (params.role === 'landlord') {
      try {
        await addDoc(collection(firestore, 'landlords'), { username: userProfile.email });
        if (typeof window !== 'undefined') {
          sessionStorage.setItem('landlordUsername', userProfile.name);
        }
      } catch (landlordErr) {
        console.error('Non-fatal landlord registration error:', landlordErr);
      }
    }

    try {
      await addDoc(collection(firestore, 'users', currentUser.uid, 'notifications'), {
        userId: currentUser.uid,
        type: 'welcome_free_week',
        title: `Welcome ${cleanName} — 1-Week Free Premium`,
        message:
          'Your Google-verified account is ready! Claim your complimentary 7-day 1-Week Golden Premium subscription right here in your notifications.',
        createdAt: serverTimestamp(),
        read: false,
        actionUrl: '/',
      });
    } catch {
      // non-fatal
    }

    // Auto-subscribe Google-verified user for real-time 24K Gold notifications
    try {
      await addDoc(collection(firestore, 'community_members'), {
        name: cleanName.slice(0, 100),
        email: userProfile.email.slice(0, 160),
        ...(normalizedPhone ? { phoneNumber: normalizedPhone } : {}),
        subscribed: true,
        userId: currentUser.uid,
        createdAt: serverTimestamp(),
      });
    } catch {
      // non-fatal
    }

    void sendRealEmailNotifications(
      {
        type: 'community_welcome',
        recipients: [{ email: userProfile.email, name: cleanName }],
      },
      currentUser
    );

    await logUserActivity(firestore, userProfile);

    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('google_onboarding_pending');
    }

    return { userProfile };
  } catch (error: any) {
    console.error('Failed to complete Google onboarding:', error);
    return { error };
  } finally {
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('signup_in_progress');
    }
  }
}

export function getRecaptchaVerifier(auth: Auth) {
  if ((window as any).recaptchaVerifier) {
    (window as any).recaptchaVerifier.clear();
  }
  (window as any).recaptchaVerifier = new RecaptchaVerifier(auth, 'recaptcha-container', {
    size: 'invisible',
  });
  return (window as any).recaptchaVerifier;
}
