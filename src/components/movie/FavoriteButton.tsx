"use client";

import { Heart, Loader2 } from "lucide-react";

import { useFavorites } from "@/hooks/useFavorites";
import { cn } from "@/lib/utils";
import type { Movie } from "@/services/tmdb/types";

interface FavoriteButtonProps {
  movie: Pick<Movie, "id" | "title">;
  /** Extra className applied to the button root */
  className?: string;
}

/**
 * Compact heart button intended to overlay a MovieCard poster.
 * Calls stopPropagation so the parent <Link> navigation is not triggered.
 */
export function FavoriteButton({ movie, className }: FavoriteButtonProps) {
  const { isAuthenticated, isFavorite, isMoviePending, toggleFavorite } = useFavorites();

  const active = isFavorite(movie.id);
  const pending = isMoviePending(movie.id);

  function handleClick(e: React.MouseEvent<HTMLButtonElement>) {
    e.preventDefault();
    e.stopPropagation();
    if (pending) return;
    toggleFavorite(movie.id);
  }

  const label = !isAuthenticated
    ? `Sign in to add ${movie.title} to favorites`
    : active
      ? `Remove ${movie.title} from favorites`
      : `Add ${movie.title} to favorites`;

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={pending}
      aria-label={label}
      aria-pressed={active}
      aria-busy={pending}
      className={cn(
        "flex items-center justify-center rounded-full p-1.5 transition-all duration-200",
        "bg-black/60 backdrop-blur-sm hover:bg-black/80",
        "outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-1 focus-visible:ring-offset-black/60",
        "active:scale-110 disabled:cursor-not-allowed disabled:opacity-70",
        className
      )}
    >
      {pending ? (
        <Loader2 aria-hidden="true" className="size-3.5 animate-spin text-white" />
      ) : (
        <Heart
          aria-hidden="true"
          className={cn(
            "size-3.5 transition-colors duration-200",
            active ? "fill-rose-500 text-rose-500" : "fill-none text-white"
          )}
        />
      )}
    </button>
  );
}
