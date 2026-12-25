"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";

import { QUERY_KEYS } from "@/constants/query-keys";
import { useAuthSession } from "@/providers/auth-session-provider";
import { useToast } from "@/providers/toast-provider";
import {
  getMovieRatings,
  RatingsApiError,
  removeMovieRating,
  submitMovieRating,
  type MovieRatingsDto,
} from "@/services/ratings/ratings-client";

const RATINGS_STALE_TIME_MS = 1000 * 60 * 2;

function buildLoginRedirectUrl(pathname: string): string {
  const search = typeof window !== "undefined" ? window.location.search : "";
  const callbackPath = `${pathname}${search}`;
  if (!callbackPath || callbackPath === "/login") {
    return "/login";
  }
  return `/login?callbackUrl=${encodeURIComponent(callbackPath)}`;
}

/**
 * Retrieves CineScope community rating statistics (for all visitors) and the
 * authenticated user's rating (when signed in) for a given TMDB movie ID.
 */
export function useMovieRatings(movieId: number) {
  const { userId } = useAuthSession();
  const isValidId = Number.isSafeInteger(movieId) && movieId > 0;

  return useQuery<MovieRatingsDto, Error>({
    queryKey: QUERY_KEYS.ratings.movie(movieId, userId),
    queryFn: () => getMovieRatings(movieId),
    enabled: isValidId,
    staleTime: RATINGS_STALE_TIME_MS,
    retry: (failureCount, error) => {
      if (error instanceof RatingsApiError && (error.status === 400 || error.status === 404)) {
        return false;
      }
      return failureCount < 2;
    },
  });
}

/**
 * Submits or updates the authenticated user's rating (1–10 integer) for a movie.
 * Updates the query cache with server-confirmed values on success.
 */
export function useSubmitRating(movieId: number) {
  const { userId } = useAuthSession();
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const { showToast } = useToast();

  return useMutation<MovieRatingsDto, Error, number>({
    mutationFn: (score: number) => submitMovieRating(movieId, score),
    onSuccess: (data) => {
      const queryKey = QUERY_KEYS.ratings.movie(movieId, userId);
      queryClient.setQueryData<MovieRatingsDto>(queryKey, data);
      void queryClient.invalidateQueries({ queryKey });

      const score = data.userRating?.score;
      showToast(
        typeof score === "number"
          ? `Your rating (${score}/10) has been saved.`
          : "Rating saved successfully."
      );
    },
    onError: (error) => {
      if (error instanceof RatingsApiError && error.status === 401) {
        queryClient.removeQueries({ queryKey: QUERY_KEYS.ratings.all });
        showToast("Your session expired. Please sign in again.", "error");
        router.push(buildLoginRedirectUrl(pathname));
        return;
      }

      const message =
        error instanceof RatingsApiError
          ? error.message
          : "Unable to save your rating. Please try again.";
      showToast(message, "error");
    },
  });
}

/**
 * Removes the authenticated user's rating for a movie and updates the cache
 * with the server-confirmed refreshed community statistics.
 */
export function useRemoveRating(movieId: number) {
  const { userId } = useAuthSession();
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const { showToast } = useToast();

  return useMutation<MovieRatingsDto, Error, void>({
    mutationFn: () => removeMovieRating(movieId),
    onSuccess: (data) => {
      const queryKey = QUERY_KEYS.ratings.movie(movieId, userId);
      queryClient.setQueryData<MovieRatingsDto>(queryKey, data);
      void queryClient.invalidateQueries({ queryKey });
      showToast("Your rating has been removed.");
    },
    onError: (error) => {
      if (error instanceof RatingsApiError && error.status === 401) {
        queryClient.removeQueries({ queryKey: QUERY_KEYS.ratings.all });
        showToast("Your session expired. Please sign in again.", "error");
        router.push(buildLoginRedirectUrl(pathname));
        return;
      }

      const message =
        error instanceof RatingsApiError
          ? error.message
          : "Unable to remove your rating. Please try again.";
      showToast(message, "error");
    },
  });
}
