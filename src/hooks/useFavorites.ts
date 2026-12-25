"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useMemo, useRef, useState } from "react";

import { QUERY_KEYS } from "@/constants/query-keys";
import { useAuthSession } from "@/providers/auth-session-provider";
import { useToast } from "@/providers/toast-provider";
import {
  addFavorite as addFavoriteRequest,
  FavoritesApiError,
  getFavorites,
  removeFavorite as removeFavoriteRequest,
  type FavoriteMovieDto,
  type UserFavoritesDto,
} from "@/services/favorites/favorites-client";

const FAVORITES_STALE_TIME_MS = 1000 * 60 * 2;
const EMPTY_FAVORITES: FavoriteMovieDto[] = [];

function buildLoginRedirectUrl(pathname: string): string {
  const search = typeof window !== "undefined" ? window.location.search : "";
  const callbackPath = `${pathname}${search}`;
  if (!callbackPath || callbackPath === "/login") {
    return "/login";
  }
  return `/login?callbackUrl=${encodeURIComponent(callbackPath)}`;
}

/**
 * Shared TanStack Query hook for retrieving the authenticated user's favorites.
 * Automatically disabled for unauthenticated visitors and scoped by userId.
 */
export function useFavoritesQuery() {
  const { userId, isAuthenticated } = useAuthSession();

  return useQuery<UserFavoritesDto, Error>({
    queryKey: QUERY_KEYS.favorites.list(userId),
    queryFn: getFavorites,
    enabled: isAuthenticated,
    staleTime: FAVORITES_STALE_TIME_MS,
    retry: (failureCount, error) => {
      if (error instanceof FavoritesApiError && error.status === 401) {
        return false;
      }
      return failureCount < 2;
    },
  });
}

/**
 * Mutation hook to add a movie (by TMDB ID) to PostgreSQL-backed favorites.
 */
export function useAddFavorite() {
  const { userId } = useAuthSession();
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const { showToast } = useToast();

  return useMutation({
    mutationFn: (tmdbId: number) => addFavoriteRequest(tmdbId),
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.favorites.list(userId) });
      showToast(
        data.alreadyFavorited
          ? `"${data.favorite.title}" is already in your favorites.`
          : `Added "${data.favorite.title}" to favorites.`
      );
    },
    onError: (error) => {
      if (error instanceof FavoritesApiError && error.status === 401) {
        queryClient.removeQueries({ queryKey: QUERY_KEYS.favorites.all });
        showToast("Your session expired. Please sign in again.", "error");
        router.push(buildLoginRedirectUrl(pathname));
        return;
      }

      const message =
        error instanceof FavoritesApiError
          ? error.message
          : "Unable to add favorite. Please try again.";
      showToast(message, "error");
    },
  });
}

/**
 * Mutation hook to remove a movie (by TMDB ID) from PostgreSQL-backed favorites.
 * Uses optimistic cache removal with rollback on failure.
 */
export function useRemoveFavorite() {
  const { userId } = useAuthSession();
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const { showToast } = useToast();

  return useMutation({
    mutationFn: (tmdbId: number) => removeFavoriteRequest(tmdbId),
    onMutate: async (tmdbId: number) => {
      const queryKey = QUERY_KEYS.favorites.list(userId);
      await queryClient.cancelQueries({ queryKey });

      const previous = queryClient.getQueryData<UserFavoritesDto>(queryKey);
      if (previous) {
        const nextFavorites = previous.favorites.filter((item) => item.tmdbId !== tmdbId);
        queryClient.setQueryData<UserFavoritesDto>(queryKey, {
          favorites: nextFavorites,
          total: nextFavorites.length,
        });
      }

      return { previous, queryKey };
    },
    onSuccess: (data) => {
      if (data.removed) {
        showToast("Removed from favorites.");
      }
    },
    onError: (error, _tmdbId, context) => {
      if (context?.previous) {
        queryClient.setQueryData(context.queryKey, context.previous);
      }

      if (error instanceof FavoritesApiError && error.status === 401) {
        queryClient.removeQueries({ queryKey: QUERY_KEYS.favorites.all });
        showToast("Your session expired. Please sign in again.", "error");
        router.push(buildLoginRedirectUrl(pathname));
        return;
      }

      const message =
        error instanceof FavoritesApiError
          ? error.message
          : "Unable to remove favorite. Please try again.";
      showToast(message, "error");
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.favorites.list(userId) });
    },
  });
}

/**
 * Checks whether a TMDB movie ID is currently in the authenticated user's favorites.
 */
export function useIsFavorite(tmdbId: number): boolean {
  const { data } = useFavoritesQuery();
  return useMemo(
    () => (data?.favorites ?? EMPTY_FAVORITES).some((item) => item.tmdbId === tmdbId),
    [data?.favorites, tmdbId]
  );
}

/**
 * Unified Favorites hook backed by the authenticated PostgreSQL API and TanStack Query.
 */
export function useFavorites() {
  const { isAuthenticated } = useAuthSession();
  const router = useRouter();
  const pathname = usePathname();
  const query = useFavoritesQuery();
  const addMutation = useAddFavorite();
  const removeMutation = useRemoveFavorite();

  const [pendingIds, setPendingIds] = useState<Set<number>>(() => new Set());
  const inFlightRef = useRef<Set<number>>(new Set());

  const favorites = query.data?.favorites ?? EMPTY_FAVORITES;
  const total = query.data?.total ?? favorites.length;

  const favoriteIdSet = useMemo<Set<number>>(
    () => new Set(favorites.map((movie) => movie.tmdbId)),
    [favorites]
  );

  const favoriteIds = useMemo<number[]>(() => favorites.map((movie) => movie.tmdbId), [favorites]);

  const isFavorite = useCallback(
    (tmdbId: number): boolean => isAuthenticated && favoriteIdSet.has(tmdbId),
    [favoriteIdSet, isAuthenticated]
  );

  const isMoviePending = useCallback(
    (tmdbId: number): boolean => pendingIds.has(tmdbId),
    [pendingIds]
  );

  const trackPending = useCallback((tmdbId: number, active: boolean) => {
    if (active) {
      inFlightRef.current.add(tmdbId);
    } else {
      inFlightRef.current.delete(tmdbId);
    }
    setPendingIds(new Set(inFlightRef.current));
  }, []);

  const redirectToLogin = useCallback(() => {
    router.push(buildLoginRedirectUrl(pathname));
  }, [pathname, router]);

  const addFavorite = useCallback(
    (tmdbId: number): void => {
      if (!isAuthenticated) {
        redirectToLogin();
        return;
      }
      if (inFlightRef.current.has(tmdbId)) return;

      trackPending(tmdbId, true);
      addMutation.mutate(tmdbId, {
        onSettled: () => trackPending(tmdbId, false),
      });
    },
    [addMutation, isAuthenticated, redirectToLogin, trackPending]
  );

  const removeFavorite = useCallback(
    (tmdbId: number): void => {
      if (!isAuthenticated) {
        redirectToLogin();
        return;
      }
      if (inFlightRef.current.has(tmdbId)) return;

      trackPending(tmdbId, true);
      removeMutation.mutate(tmdbId, {
        onSettled: () => trackPending(tmdbId, false),
      });
    },
    [isAuthenticated, redirectToLogin, removeMutation, trackPending]
  );

  const toggleFavorite = useCallback(
    (tmdbId: number): void => {
      if (!isAuthenticated) {
        redirectToLogin();
        return;
      }
      if (favoriteIdSet.has(tmdbId)) {
        removeFavorite(tmdbId);
      } else {
        addFavorite(tmdbId);
      }
    },
    [addFavorite, favoriteIdSet, isAuthenticated, redirectToLogin, removeFavorite]
  );

  return {
    favorites,
    total,
    favoriteIds,
    isAuthenticated,
    isLoading: isAuthenticated && query.isLoading,
    isFetching: query.isFetching,
    isError: isAuthenticated && query.isError,
    error: query.error,
    refetch: query.refetch,
    isFavorite,
    isMoviePending,
    addFavorite,
    removeFavorite,
    toggleFavorite,
  };
}
