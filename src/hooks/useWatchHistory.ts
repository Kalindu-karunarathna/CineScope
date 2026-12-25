"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useMemo, useRef, useState } from "react";

import { QUERY_KEYS } from "@/constants/query-keys";
import { useAuthSession } from "@/providers/auth-session-provider";
import { useToast } from "@/providers/toast-provider";
import {
  getWatchHistory,
  markMovieAsWatched as markWatchedRequest,
  removeMovieFromWatchHistory as removeWatchHistoryRequest,
  WatchHistoryApiError,
  type UserWatchHistoryDto,
  type WatchHistoryItemDto,
} from "@/services/watch-history/watch-history-client";

const WATCH_HISTORY_STALE_TIME_MS = 1000 * 60 * 2;
const EMPTY_ITEMS: WatchHistoryItemDto[] = [];

function buildLoginRedirectUrl(pathname: string): string {
  const search = typeof window !== "undefined" ? window.location.search : "";
  const callbackPath = `${pathname}${search}`;
  if (!callbackPath || callbackPath === "/login") {
    return "/login";
  }
  return `/login?callbackUrl=${encodeURIComponent(callbackPath)}`;
}

/**
 * Retrieves the authenticated user's watch history from PostgreSQL.
 * Automatically disabled for unauthenticated visitors and scoped by userId.
 */
export function useWatchHistoryQuery() {
  const { userId, isAuthenticated } = useAuthSession();

  return useQuery<UserWatchHistoryDto, Error>({
    queryKey: QUERY_KEYS.watchHistory.list(userId),
    queryFn: getWatchHistory,
    enabled: isAuthenticated,
    staleTime: WATCH_HISTORY_STALE_TIME_MS,
    retry: (failureCount, error) => {
      if (error instanceof WatchHistoryApiError && error.status === 401) {
        return false;
      }
      return failureCount < 2;
    },
  });
}

/**
 * Marks a movie (by TMDB ID) as watched and refreshes the user's watch history cache.
 */
export function useMarkAsWatched() {
  const { userId } = useAuthSession();
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const { showToast } = useToast();

  return useMutation({
    mutationFn: (movieId: number) => markWatchedRequest(movieId),
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.watchHistory.list(userId) });
      showToast(
        data.alreadyWatched ? "This movie is already in your watch history." : "Marked as watched."
      );
    },
    onError: (error) => {
      if (error instanceof WatchHistoryApiError && error.status === 401) {
        queryClient.removeQueries({ queryKey: QUERY_KEYS.watchHistory.all });
        showToast("Your session expired. Please sign in again.", "error");
        router.push(buildLoginRedirectUrl(pathname));
        return;
      }

      const message =
        error instanceof WatchHistoryApiError
          ? error.message
          : "Unable to mark movie as watched. Please try again.";
      showToast(message, "error");
    },
  });
}

/**
 * Removes a movie (by TMDB ID) from watch history with optimistic cache update and rollback.
 */
export function useRemoveFromWatchHistory() {
  const { userId } = useAuthSession();
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const { showToast } = useToast();

  return useMutation({
    mutationFn: (movieId: number) => removeWatchHistoryRequest(movieId),
    onMutate: async (movieId: number) => {
      const queryKey = QUERY_KEYS.watchHistory.list(userId);
      await queryClient.cancelQueries({ queryKey });

      const previous = queryClient.getQueryData<UserWatchHistoryDto>(queryKey);
      if (previous) {
        const nextItems = previous.items.filter((item) => item.movie.tmdbId !== movieId);
        queryClient.setQueryData<UserWatchHistoryDto>(queryKey, {
          items: nextItems,
          total: nextItems.length,
        });
      }

      return { previous, queryKey };
    },
    onSuccess: (data) => {
      if (data.removed) {
        showToast("Removed from watch history.");
      }
    },
    onError: (error, _movieId, context) => {
      if (context?.previous) {
        queryClient.setQueryData(context.queryKey, context.previous);
      }

      if (error instanceof WatchHistoryApiError && error.status === 401) {
        queryClient.removeQueries({ queryKey: QUERY_KEYS.watchHistory.all });
        showToast("Your session expired. Please sign in again.", "error");
        router.push(buildLoginRedirectUrl(pathname));
        return;
      }

      const message =
        error instanceof WatchHistoryApiError
          ? error.message
          : "Unable to remove movie from watch history. Please try again.";
      showToast(message, "error");
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.watchHistory.list(userId) });
    },
  });
}

/**
 * Returns whether a TMDB movie ID is present in the authenticated user's watch history.
 */
export function useIsWatched(movieId: number): boolean {
  const { isAuthenticated } = useAuthSession();
  const { data } = useWatchHistoryQuery();

  return useMemo(
    () =>
      isAuthenticated && (data?.items ?? EMPTY_ITEMS).some((item) => item.movie.tmdbId === movieId),
    [data?.items, isAuthenticated, movieId]
  );
}

/**
 * Unified Watch History hook backed by PostgreSQL and TanStack Query.
 */
export function useWatchHistory() {
  const { isAuthenticated } = useAuthSession();
  const router = useRouter();
  const pathname = usePathname();
  const query = useWatchHistoryQuery();
  const markMutation = useMarkAsWatched();
  const removeMutation = useRemoveFromWatchHistory();

  const [pendingIds, setPendingIds] = useState<Set<number>>(() => new Set());
  const inFlightRef = useRef<Set<number>>(new Set());

  const items = query.data?.items ?? EMPTY_ITEMS;
  const total = query.data?.total ?? items.length;

  const watchedMap = useMemo<Map<number, string>>(() => {
    const map = new Map<number, string>();
    for (const item of items) {
      map.set(item.movie.tmdbId, item.watchedAt);
    }
    return map;
  }, [items]);

  const isWatched = useCallback(
    (movieId: number): boolean => isAuthenticated && watchedMap.has(movieId),
    [isAuthenticated, watchedMap]
  );

  const getWatchedAt = useCallback(
    (movieId: number): string | null =>
      isAuthenticated ? (watchedMap.get(movieId) ?? null) : null,
    [isAuthenticated, watchedMap]
  );

  const isMoviePending = useCallback(
    (movieId: number): boolean => pendingIds.has(movieId),
    [pendingIds]
  );

  const trackPending = useCallback((movieId: number, active: boolean) => {
    if (active) {
      inFlightRef.current.add(movieId);
    } else {
      inFlightRef.current.delete(movieId);
    }
    setPendingIds(new Set(inFlightRef.current));
  }, []);

  const redirectToLogin = useCallback(() => {
    router.push(buildLoginRedirectUrl(pathname));
  }, [pathname, router]);

  const markAsWatched = useCallback(
    (movieId: number): void => {
      if (!isAuthenticated) {
        redirectToLogin();
        return;
      }
      if (inFlightRef.current.has(movieId)) return;

      trackPending(movieId, true);
      markMutation.mutate(movieId, {
        onSettled: () => trackPending(movieId, false),
      });
    },
    [isAuthenticated, markMutation, redirectToLogin, trackPending]
  );

  const removeFromWatchHistory = useCallback(
    (movieId: number): void => {
      if (!isAuthenticated) {
        redirectToLogin();
        return;
      }
      if (inFlightRef.current.has(movieId)) return;

      trackPending(movieId, true);
      removeMutation.mutate(movieId, {
        onSettled: () => trackPending(movieId, false),
      });
    },
    [isAuthenticated, redirectToLogin, removeMutation, trackPending]
  );

  const toggleWatched = useCallback(
    (movieId: number): void => {
      if (!isAuthenticated) {
        redirectToLogin();
        return;
      }
      if (watchedMap.has(movieId)) {
        removeFromWatchHistory(movieId);
      } else {
        markAsWatched(movieId);
      }
    },
    [isAuthenticated, markAsWatched, redirectToLogin, removeFromWatchHistory, watchedMap]
  );

  return {
    items,
    total,
    isAuthenticated,
    isLoading: isAuthenticated && query.isLoading,
    isFetching: query.isFetching,
    isError: isAuthenticated && query.isError,
    error: query.error,
    refetch: query.refetch,
    isWatched,
    getWatchedAt,
    isMoviePending,
    markAsWatched,
    removeFromWatchHistory,
    toggleWatched,
  };
}
