"use client";

import { useMemo } from "react";
import Link from "next/link";
import { Clock, Loader2, Search, Trash2 } from "lucide-react";

import { ErrorState } from "@/components/common/ErrorState";
import { MovieCard } from "@/components/movie/MovieCard";
import { MovieCardSkeleton } from "@/components/movie/MovieCardSkeleton";
import { Button, buttonVariants } from "@/components/ui/button";
import { useWatchHistory } from "@/hooks/useWatchHistory";
import { cn } from "@/lib/utils";
import {
  mapWatchHistoryMovieToTmdbMovie,
  WatchHistoryApiError,
} from "@/services/watch-history/watch-history-client";

const SKELETON_COUNT = 12;

function formatWatchedDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return "Watched recently";
  }
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(date);
}

export function WatchHistoryGrid() {
  const { items, isLoading, isError, error, refetch, isMoviePending, removeFromWatchHistory } =
    useWatchHistory();

  const entries = useMemo(
    () =>
      items.map((item) => ({
        tmdbId: item.movie.tmdbId,
        movie: mapWatchHistoryMovieToTmdbMovie(item.movie),
        watchedLabel: formatWatchedDate(item.watchedAt),
      })),
    [items]
  );

  if (isLoading) {
    return (
      <section aria-busy="true" aria-label="Loading watch history">
        <p className="sr-only" role="status">
          Loading your watch history
        </p>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-5 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {Array.from({ length: SKELETON_COUNT }, (_, index) => (
            <MovieCardSkeleton key={index} />
          ))}
        </div>
      </section>
    );
  }

  if (isError) {
    const description =
      error instanceof WatchHistoryApiError
        ? error.message
        : "We encountered an issue while loading your watch history. Please try again.";

    return (
      <ErrorState
        title="Unable to load your watch history"
        description={description}
        onRetry={() => void refetch()}
      />
    );
  }

  if (entries.length === 0) {
    return (
      <section
        className="flex min-h-96 flex-col items-center justify-center rounded-xl border border-dashed bg-card/50 p-8 text-center"
        aria-label="No watched movies yet"
      >
        <div className="mb-5 flex size-20 items-center justify-center rounded-full bg-muted text-muted-foreground shadow-xs">
          <Clock className="size-9 stroke-[1.5]" aria-hidden="true" />
        </div>
        <h2 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
          No watched movies yet
        </h2>
        <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted-foreground">
          Open any movie details page and click <strong>Mark as Watched</strong> to keep track of
          everything you&apos;ve seen.
        </p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <Link
            href="/"
            className={cn(
              buttonVariants({ size: "lg" }),
              "min-h-11 w-full justify-center focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:w-auto"
            )}
          >
            Browse Movies
          </Link>
          <Link
            href="/search"
            className={cn(
              buttonVariants({ variant: "outline", size: "lg" }),
              "min-h-11 w-full justify-center gap-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:w-auto"
            )}
          >
            <Search className="size-4" aria-hidden="true" />
            Search Movies
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby="watch-history-grid-heading">
      <p id="watch-history-grid-heading" className="sr-only">
        Your watched movies
      </p>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-5 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
        {entries.map(({ tmdbId, movie, watchedLabel }) => {
          const pending = isMoviePending(tmdbId);

          return (
            <div key={tmdbId} className="flex flex-col gap-2">
              <MovieCard movie={movie} />
              <div className="flex items-center justify-between gap-1 px-0.5 text-xs text-muted-foreground">
                <span className="truncate" title={`Watched on ${watchedLabel}`}>
                  Watched {watchedLabel}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  disabled={pending}
                  onClick={() => removeFromWatchHistory(tmdbId)}
                  aria-label={`Remove ${movie.title} from watch history`}
                  className="shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                >
                  {pending ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  )}
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
