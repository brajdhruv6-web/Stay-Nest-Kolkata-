
'use client';

import { useFirebase } from '@/firebase/provider';
import type { User } from '@/firebase/provider';

export type { User, UserProfile } from '@/firebase/provider';

/**
 * Hook to access the current user's authentication state, including their profile.
 * This is now a lightweight wrapper around the central `useFirebase` context.
 *
 * @returns An object containing:
 *  - `user`: The user object (including profile), or null if not authenticated.
 *  - `loading`: A boolean that is true while the initial auth state is being determined.
 *  - `error`: An error object if the auth state listener fails.
 */
export function useUser() {
  const { user, isUserLoading, userError } = useFirebase();

  return {
    user,
    loading: isUserLoading,
    error: userError,
  };
}
