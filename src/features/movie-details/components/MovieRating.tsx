"use client";

import Link from "next/link";
import { Check, Loader2, LogIn, Star, Trash2, Users } from "lucide-react";

import { ErrorState } from "@/components/common/ErrorState";
import { Button, buttonVariants } from "@/components/ui/button";
import { useMovieRatings, useRemoveRating, useSubmitRating } from "@/hooks/useMovieRatings";
import { cn } from "@/lib/utils";
import { useAuthSession } from "@/providers/auth-session-provider";
import { RatingsApiError } from "@/services/ratings/ratings-client";

const RATING_SCALE = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

interface MovieRatingProps {
  movieId: number;
  movieTitle: string;
  tmdbVoteAverage: number | null | undefined;
  tmdbVoteCount: number | null | undefined;
}

export function MovieRating({
  movieId,
  movieTitle,
  tmdbVoteAverage,
  tmdbVoteCount,
}: MovieRatingProps) {
  const { isAuthenticated } = useAuthSession();
  const { data, isLoading, isError, error, refetch } = useMovieRatings(movieId);
  const submitMutation = useSubmitRating(movieId);
  const removeMutation = useRemoveRating(movieId);

  const isBusy = submitMutation.isPending || removeMutation.isPending;
  const communityRating = data?.communityRating ?? { average: null, count: 0 };
  const userScore = data?.userRating?.score ?? null;

  const tmdbFormatted =
    typeof tmdbVoteAverage === "number" && Number.isFinite(tmdbVoteAverage)
      ? tmdbVoteAverage.toFixed(1)
      : "N/A";
  const tmdbVotesFormatted =
    typeof tmdbVoteCount === "number" && tmdbVoteCount > 0
      ? `${tmdbVoteCount.toLocaleString()} TMDB ${tmdbVoteCount === 1 ? "vote" : "votes"}`
      : "TMDB score";

  const communityFormatted =
    communityRating.average !== null ? communityRating.average.toFixed(1) : null;
  const communityCountLabel =
    communityRating.count === 0
      ? "Be the first to rate"
      : `${communityRating.count.toLocaleString()} CineScope ${communityRating.count === 1 ? "rating" : "ratings"}`;

  const loginHref = `/login?callbackUrl=${encodeURIComponent(`/movies/${movieId}`)}`;

  function handleSelectScore(score: number) {
    if (!isAuthenticated || isBusy || score === userScore) {
      return;
    }
    submitMutation.mutate(score);
  }

  function handleRemoveRating() {
    if (!isAuthenticated || isBusy || userScore === null) {
      return;
    }
    removeMutation.mutate();
  }

  return (
    <section
      aria-labelledby="movie-ratings-heading"
      className="mx-auto max-w-7xl px-4 pt-8 sm:px-6 sm:pt-10 lg:px-8"
    >
      <div className="rounded-2xl border border-border/60 bg-card p-5 text-card-foreground shadow-sm sm:p-6 lg:p-8">
        <div className="flex flex-col gap-1 border-b border-border/60 pb-5">
          <h2
            id="movie-ratings-heading"
            className="text-lg font-bold tracking-tight text-foreground sm:text-xl"
          >
            Ratings &amp; Community Score
          </h2>
          <p className="text-sm text-muted-foreground">
            Compare TMDB&apos;s rating with CineScope community scores and submit your own 1–10
            rating.
          </p>
        </div>

        {isLoading ? (
          <div className="mt-6 space-y-6" aria-busy="true" aria-label="Loading ratings">
            <p className="sr-only" role="status">
              Loading ratings for {movieTitle}
            </p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              {Array.from({ length: 3 }, (_, idx) => (
                <div key={idx} className="h-24 animate-pulse rounded-xl border bg-muted/60" />
              ))}
            </div>
            <div className="h-24 animate-pulse rounded-xl border bg-muted/50" />
          </div>
        ) : isError ? (
          <div className="mt-6">
            <ErrorState
              title="Unable to load CineScope ratings"
              description={
                error instanceof RatingsApiError
                  ? error.message
                  : "We couldn't load community ratings right now. Please try again."
              }
              onRetry={() => void refetch()}
            />
          </div>
        ) : (
          <div className="mt-6 space-y-6">
            {/* Three clearly distinguished rating summary cards */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              {/* 1. TMDB Rating */}
              <div className="rounded-xl border border-border/60 bg-background/60 p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  TMDB Rating
                </p>
                <div className="mt-2 flex items-baseline gap-1.5">
                  <Star className="size-5 fill-amber-500 text-amber-500" aria-hidden="true" />
                  <span className="text-2xl font-bold tracking-tight text-foreground">
                    {tmdbFormatted}
                  </span>
                  {tmdbFormatted !== "N/A" && (
                    <span className="text-sm text-muted-foreground">/ 10</span>
                  )}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{tmdbVotesFormatted}</p>
              </div>

              {/* 2. CineScope Community Rating */}
              <div className="rounded-xl border border-border/60 bg-background/60 p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  CineScope Community
                </p>
                <div className="mt-2 flex items-baseline gap-1.5">
                  <Users className="size-5 text-primary" aria-hidden="true" />
                  {communityFormatted !== null ? (
                    <>
                      <span className="text-2xl font-bold tracking-tight text-foreground">
                        {communityFormatted}
                      </span>
                      <span className="text-sm text-muted-foreground">/ 10</span>
                    </>
                  ) : (
                    <span className="text-base font-semibold text-muted-foreground">
                      No ratings yet
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{communityCountLabel}</p>
              </div>

              {/* 3. Your Rating */}
              <div className="rounded-xl border border-border/60 bg-background/60 p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Your Rating
                </p>
                <div className="mt-2 flex items-baseline gap-1.5">
                  <Star
                    className={cn(
                      "size-5",
                      userScore !== null ? "fill-primary text-primary" : "text-muted-foreground/60"
                    )}
                    aria-hidden="true"
                  />
                  {userScore !== null ? (
                    <>
                      <span className="text-2xl font-bold tracking-tight text-foreground">
                        {userScore}
                      </span>
                      <span className="text-sm text-muted-foreground">/ 10</span>
                    </>
                  ) : (
                    <span className="text-base font-semibold text-muted-foreground">
                      {isAuthenticated ? "Not rated yet" : "Sign in to rate"}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {userScore !== null
                    ? "Select another number to update"
                    : isAuthenticated
                      ? "Choose a score from 1 to 10 below"
                      : "Your personal score will appear here"}
                </p>
              </div>
            </div>

            {/* Rating interaction area */}
            {isAuthenticated ? (
              <div className="rounded-xl border border-border/60 bg-muted/20 p-4 sm:p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p id="rate-movie-label" className="text-sm font-semibold text-foreground">
                      {userScore !== null
                        ? `Update your rating for ${movieTitle}`
                        : `Rate ${movieTitle}`}
                    </p>
                    <p className="text-xs text-muted-foreground">1 = Poor, 10 = Masterpiece</p>
                  </div>

                  {userScore !== null && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isBusy}
                      onClick={handleRemoveRating}
                      aria-label={`Remove your rating for ${movieTitle}`}
                      className="self-start gap-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive sm:self-auto"
                    >
                      {removeMutation.isPending ? (
                        <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Trash2 className="size-3.5" aria-hidden="true" />
                      )}
                      <span>{removeMutation.isPending ? "Removing..." : "Remove Rating"}</span>
                    </Button>
                  )}
                </div>

                <div
                  role="radiogroup"
                  aria-labelledby="rate-movie-label"
                  aria-busy={isBusy}
                  className="mt-4 grid grid-cols-5 gap-2 sm:grid-cols-10"
                >
                  {RATING_SCALE.map((score) => {
                    const isSelected = userScore === score;
                    const isSavingThis =
                      submitMutation.isPending && submitMutation.variables === score;

                    return (
                      <button
                        key={score}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        aria-label={`Rate ${score} out of 10${isSelected ? " (currently selected)" : ""}`}
                        disabled={isBusy}
                        onClick={() => handleSelectScore(score)}
                        className={cn(
                          "relative flex h-11 flex-col items-center justify-center rounded-lg border text-sm font-semibold transition-all outline-none",
                          "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                          "disabled:cursor-not-allowed disabled:opacity-60",
                          isSelected
                            ? "border-primary bg-primary text-primary-foreground shadow-sm ring-2 ring-primary/30"
                            : "border-border bg-background text-foreground hover:border-primary/60 hover:bg-accent"
                        )}
                      >
                        {isSavingThis ? (
                          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <>
                            <span>{score}</span>
                            {isSelected && (
                              <Check
                                className="absolute top-1 right-1 size-3 stroke-[2.5]"
                                aria-hidden="true"
                              />
                            )}
                          </>
                        )}
                      </button>
                    );
                  })}
                </div>

                {isBusy && (
                  <p
                    role="status"
                    aria-live="polite"
                    className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground"
                  >
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                    <span>
                      {removeMutation.isPending
                        ? "Removing your rating..."
                        : "Saving your rating..."}
                    </span>
                  </p>
                )}
              </div>
            ) : (
              <div className="flex flex-col items-start justify-between gap-4 rounded-xl border border-dashed border-border bg-muted/20 p-4 sm:flex-row sm:items-center sm:p-5">
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-foreground">
                    Want to rate {movieTitle}?
                  </p>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Sign in with Google to save your 1–10 rating and contribute to CineScope&apos;s
                    community score.
                  </p>
                </div>
                <Link
                  href={loginHref}
                  className={cn(
                    buttonVariants({ size: "sm" }),
                    "shrink-0 gap-1.5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  )}
                >
                  <LogIn className="size-3.5" aria-hidden="true" />
                  <span>Sign In to Rate</span>
                </Link>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
