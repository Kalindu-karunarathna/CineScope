"use client";

import { useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useRef, type ReactNode } from "react";

import { QUERY_KEYS } from "@/constants/query-keys";

interface AuthSessionContextValue {
  userId: string | null;
  isAuthenticated: boolean;
}

const AuthSessionContext = createContext<AuthSessionContextValue>({
  userId: null,
  isAuthenticated: false,
});

interface AuthSessionProviderProps {
  userId: string | null;
  children: ReactNode;
}

/**
 * Exposes minimal, non-sensitive client auth state (`userId` and `isAuthenticated`)
 * sourced from the server-verified Auth.js session, and evicts user-scoped Favorites
 * queries whenever the active user changes (sign-in, sign-out, or account switch).
 */
export function AuthSessionProvider({ userId, children }: AuthSessionProviderProps) {
  const queryClient = useQueryClient();
  const previousUserIdRef = useRef<string | null>(userId);

  useEffect(() => {
    if (previousUserIdRef.current !== userId) {
      queryClient.removeQueries({ queryKey: QUERY_KEYS.favorites.all });
      queryClient.removeQueries({ queryKey: QUERY_KEYS.ratings.all });
      queryClient.removeQueries({ queryKey: QUERY_KEYS.watchHistory.all });
      queryClient.removeQueries({ queryKey: QUERY_KEYS.profile.all });
      previousUserIdRef.current = userId;
    }
  }, [queryClient, userId]);

  return (
    <AuthSessionContext.Provider
      value={{
        userId,
        isAuthenticated: Boolean(userId),
      }}
    >
      {children}
    </AuthSessionContext.Provider>
  );
}

export function useAuthSession(): AuthSessionContextValue {
  return useContext(AuthSessionContext);
}
