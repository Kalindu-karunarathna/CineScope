"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  Calendar,
  Clock,
  Film,
  Heart,
  Settings,
  Shield,
  Star,
  User as UserIcon,
} from "lucide-react";

import { ErrorState } from "@/components/common/ErrorState";
import { MovieCard } from "@/components/movie/MovieCard";
import { MovieCardSkeleton } from "@/components/movie/MovieCardSkeleton";
import { buttonVariants } from "@/components/ui/button";
import { useFavorites } from "@/hooks/useFavorites";
import { useProfile, useProfileSummary } from "@/hooks/useProfile";
import { useWatchHistory } from "@/hooks/useWatchHistory";
import { cn } from "@/lib/utils";
import { mapFavoriteMovieToTmdbMovie } from "@/services/favorites/favorites-client";
import { ProfileApiError } from "@/services/profile/profile-client";
import { mapWatchHistoryMovieToTmdbMovie } from "@/services/watch-history/watch-history-client";

const PREVIEW_LIMIT = 6;
const TMDB_POSTER_BASE_URL = "https://image.tmdb.org/t/p/w342";

function formatDate(isoDate: string | null | undefined): string {
  if (!isoDate) return "Unavailable";
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return "Unavailable";
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(date);
}

function getInitials(name: string | null, email: string | null): string {
  const source = name?.trim() || email?.trim() || "";
  if (!source) return "U";
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function ProfilePageClient() {
  const profileQuery = useProfile();
  const summaryQuery = useProfileSummary();
  const favoritesState = useFavorites();
  const watchHistoryState = useWatchHistory();
  const [imageError, setImageError] = useState(false);

  const favoritePreviews = useMemo(
    () =>
      favoritesState.favorites
        .slice(0, PREVIEW_LIMIT)
        .map((fav) => mapFavoriteMovieToTmdbMovie(fav)),
    [favoritesState.favorites]
  );

  const watchHistoryPreviews = useMemo(
    () =>
      watchHistoryState.items.slice(0, PREVIEW_LIMIT).map((item) => ({
        tmdbId: item.movie.tmdbId,
        movie: mapWatchHistoryMovieToTmdbMovie(item.movie),
        watchedLabel: formatDate(item.watchedAt),
      })),
    [watchHistoryState.items]
  );

  const profile = profileQuery.data;
  const summary = summaryQuery.data;

  if (profileQuery.isLoading) {
    return (
      <div className="space-y-8" aria-busy="true" aria-label="Loading profile">
        <p className="sr-only" role="status">
          Loading your CineScope profile
        </p>
        <div className="h-40 animate-pulse rounded-2xl border bg-muted/60" />
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, idx) => (
            <div key={idx} className="h-28 animate-pulse rounded-xl border bg-muted/50" />
          ))}
        </div>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-6">
          {Array.from({ length: 6 }, (_, idx) => (
            <MovieCardSkeleton key={idx} />
          ))}
        </div>
      </div>
    );
  }

  if (profileQuery.isError || !profile) {
    return (
      <ErrorState
        title="Unable to load your profile"
        description={
          profileQuery.error instanceof ProfileApiError
            ? profileQuery.error.message
            : "We encountered an issue while loading your account profile. Please try again."
        }
        onRetry={() => void profileQuery.refetch()}
      />
    );
  }

  const displayName = profile.name?.trim() || profile.email?.trim() || "CineScope Member";
  const initials = getInitials(profile.name, profile.email);
  const showAvatar = Boolean(profile.image) && !imageError;

  return (
    <div className="space-y-10">
      {/* ── Profile Header ─────────────────────────────────────────────── */}
      <section
        aria-labelledby="profile-heading"
        className="rounded-2xl border border-border/60 bg-card p-6 text-card-foreground shadow-sm sm:p-8"
      >
        <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:gap-5">
            <div className="relative flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-primary/10 text-xl font-bold text-primary shadow-xs">
              {showAvatar && profile.image ? (
                <Image
                  src={profile.image}
                  alt={displayName}
                  width={80}
                  height={80}
                  referrerPolicy="no-referrer"
                  className="size-full object-cover"
                  onError={() => setImageError(true)}
                />
              ) : (
                <span aria-hidden="true">{initials}</span>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h1
                  id="profile-heading"
                  className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl"
                >
                  {displayName}
                </h1>
                {profile.role === "ADMIN" && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
                    <Shield className="size-3" aria-hidden="true" />
                    Admin
                  </span>
                )}
              </div>

              {profile.email && <p className="text-sm text-muted-foreground">{profile.email}</p>}

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="size-3.5" aria-hidden="true" />
                  Member since {formatDate(profile.createdAt)}
                </span>
                {profile.providers.length > 0 && (
                  <span className="inline-flex items-center gap-1.5 capitalize">
                    <UserIcon className="size-3.5" aria-hidden="true" />
                    Signed in with {profile.providers.join(", ")}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/profile/settings"
              className={cn(
                buttonVariants({ variant: "outline", size: "sm" }),
                "gap-1.5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              )}
            >
              <Settings className="size-4" aria-hidden="true" />
              <span>Account Settings</span>
            </Link>
          </div>
        </div>
      </section>

      {/* ── Activity Summary Cards ─────────────────────────────────────── */}
      <section aria-labelledby="activity-summary-heading" className="space-y-4">
        <h2
          id="activity-summary-heading"
          className="text-lg font-bold tracking-tight text-foreground sm:text-xl"
        >
          Activity Summary
        </h2>

        {summaryQuery.isLoading ? (
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4" aria-busy="true">
            {Array.from({ length: 4 }, (_, idx) => (
              <div key={idx} className="h-28 animate-pulse rounded-xl border bg-muted/50" />
            ))}
          </div>
        ) : summaryQuery.isError ? (
          <ErrorState
            title="Unable to load activity summary"
            description={
              summaryQuery.error instanceof ProfileApiError
                ? summaryQuery.error.message
                : "We couldn't load your activity counts right now."
            }
            onRetry={() => void summaryQuery.refetch()}
          />
        ) : (
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Link
              href="/favorites"
              className="group rounded-xl border border-border/60 bg-card p-5 shadow-xs transition-colors hover:border-border hover:bg-accent/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Favorites
                </span>
                <Heart className="size-4 text-rose-500" aria-hidden="true" />
              </div>
              <p className="mt-3 text-3xl font-bold tracking-tight text-foreground">
                {summary?.favoritesCount ?? 0}
              </p>
              <p className="mt-1 text-xs text-muted-foreground group-hover:text-foreground">
                View saved movies
              </p>
            </Link>

            <Link
              href="/watch-history"
              className="group rounded-xl border border-border/60 bg-card p-5 shadow-xs transition-colors hover:border-border hover:bg-accent/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Watched
                </span>
                <Clock
                  className="size-4 text-emerald-600 dark:text-emerald-400"
                  aria-hidden="true"
                />
              </div>
              <p className="mt-3 text-3xl font-bold tracking-tight text-foreground">
                {summary?.watchHistoryCount ?? 0}
              </p>
              <p className="mt-1 text-xs text-muted-foreground group-hover:text-foreground">
                View watch history
              </p>
            </Link>

            <div className="rounded-xl border border-border/60 bg-card p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Ratings
                </span>
                <Star className="size-4 text-amber-500" aria-hidden="true" />
              </div>
              <p className="mt-3 text-3xl font-bold tracking-tight text-foreground">
                {summary?.ratingsCount ?? 0}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">Movies you&apos;ve rated</p>
            </div>

            <div className="rounded-xl border border-border/60 bg-card p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Avg Personal Rating
                </span>
                <Star className="size-4 fill-primary text-primary" aria-hidden="true" />
              </div>
              <p className="mt-3 text-3xl font-bold tracking-tight text-foreground">
                {summary?.averageRating !== null && summary?.averageRating !== undefined
                  ? `${summary.averageRating.toFixed(1)} / 10`
                  : "—"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {summary && summary.ratingsCount > 0
                  ? "Across your personal ratings"
                  : "No ratings submitted yet"}
              </p>
            </div>
          </div>
        )}
      </section>

      {/* ── Favorite Movies Preview ────────────────────────────────────── */}
      <section aria-labelledby="profile-favorites-heading" className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h2
            id="profile-favorites-heading"
            className="text-lg font-bold tracking-tight text-foreground sm:text-xl"
          >
            Favorite Movies
          </h2>
          <Link
            href="/favorites"
            className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
          >
            <span>View all</span>
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        </div>

        {favoritesState.isLoading ? (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-6">
            {Array.from({ length: PREVIEW_LIMIT }, (_, idx) => (
              <MovieCardSkeleton key={idx} />
            ))}
          </div>
        ) : favoritesState.isError ? (
          <ErrorState
            title="Unable to load favorites preview"
            description="We couldn't load your favorite movies right now."
            onRetry={() => void favoritesState.refetch()}
          />
        ) : favoritePreviews.length === 0 ? (
          <div className="rounded-xl border border-dashed bg-card/50 p-6 text-center">
            <p className="text-sm text-muted-foreground">
              You haven&apos;t added any favorite movies yet.
            </p>
            <Link
              href="/"
              className={cn(buttonVariants({ variant: "outline", size: "sm" }), "mt-3")}
            >
              Discover Movies
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-6">
            {favoritePreviews.map((movie) => (
              <MovieCard key={movie.id} movie={movie} />
            ))}
          </div>
        )}
      </section>

      {/* ── Recently Watched Preview ───────────────────────────────────── */}
      <section aria-labelledby="profile-history-heading" className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h2
            id="profile-history-heading"
            className="text-lg font-bold tracking-tight text-foreground sm:text-xl"
          >
            Recently Watched
          </h2>
          <Link
            href="/watch-history"
            className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
          >
            <span>View all</span>
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        </div>

        {watchHistoryState.isLoading ? (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-6">
            {Array.from({ length: PREVIEW_LIMIT }, (_, idx) => (
              <MovieCardSkeleton key={idx} />
            ))}
          </div>
        ) : watchHistoryState.isError ? (
          <ErrorState
            title="Unable to load watch history preview"
            description="We couldn't load your recently watched movies right now."
            onRetry={() => void watchHistoryState.refetch()}
          />
        ) : watchHistoryPreviews.length === 0 ? (
          <div className="rounded-xl border border-dashed bg-card/50 p-6 text-center">
            <p className="text-sm text-muted-foreground">
              You haven&apos;t marked any movies as watched yet.
            </p>
            <Link
              href="/"
              className={cn(buttonVariants({ variant: "outline", size: "sm" }), "mt-3")}
            >
              Browse Movies
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-6">
            {watchHistoryPreviews.map(({ tmdbId, movie, watchedLabel }) => (
              <div key={tmdbId} className="flex flex-col gap-1.5">
                <MovieCard movie={movie} />
                <p className="truncate px-0.5 text-xs text-muted-foreground">
                  Watched {watchedLabel}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ── Your Personal Ratings Preview ──────────────────────────────── */}
      <section aria-labelledby="profile-ratings-heading" className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h2
            id="profile-ratings-heading"
            className="text-lg font-bold tracking-tight text-foreground sm:text-xl"
          >
            Your Recent Ratings
          </h2>
        </div>

        {summaryQuery.isLoading ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 3 }, (_, idx) => (
              <div key={idx} className="h-24 animate-pulse rounded-xl border bg-muted/50" />
            ))}
          </div>
        ) : !summary || summary.recentRatings.length === 0 ? (
          <div className="rounded-xl border border-dashed bg-card/50 p-6 text-center">
            <p className="text-sm text-muted-foreground">
              You haven&apos;t rated any movies yet. Open any movie page to submit a 1–10 rating.
            </p>
            <Link
              href="/"
              className={cn(buttonVariants({ variant: "outline", size: "sm" }), "mt-3")}
            >
              Explore Movies
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {summary.recentRatings.map((item) => (
              <Link
                key={item.movie.tmdbId}
                href={`/movies/${item.movie.tmdbId}`}
                className="group flex items-center gap-3.5 rounded-xl border border-border/60 bg-card p-3 shadow-xs transition-colors hover:border-border hover:bg-accent/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="relative h-18 w-12 shrink-0 overflow-hidden rounded-md bg-muted">
                  {item.movie.posterPath ? (
                    <Image
                      src={`${TMDB_POSTER_BASE_URL}${item.movie.posterPath}`}
                      alt=""
                      fill
                      sizes="48px"
                      className="object-cover"
                      unoptimized
                    />
                  ) : (
                    <div className="flex size-full items-center justify-center text-muted-foreground">
                      <Film className="size-4" aria-hidden="true" />
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-1">
                  <p className="truncate text-sm font-semibold text-foreground group-hover:text-primary">
                    {item.movie.title}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Rated on {formatDate(item.updatedAt)}
                  </p>
                </div>

                <div
                  className="flex shrink-0 items-center gap-1 rounded-lg border border-primary/30 bg-primary/10 px-2.5 py-1 text-sm font-bold text-primary"
                  aria-label={`Your rating: ${item.score} out of 10`}
                >
                  <Star className="size-3.5 fill-current" aria-hidden="true" />
                  <span>{item.score}</span>
                  <span className="text-xs font-normal opacity-80">/10</span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
