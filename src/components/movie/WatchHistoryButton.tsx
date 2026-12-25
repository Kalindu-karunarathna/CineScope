"use client";

import { CheckCircle2, Eye, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useWatchHistory } from "@/hooks/useWatchHistory";
import { cn } from "@/lib/utils";

interface WatchHistoryButtonProps {
  movieId: number;
  movieTitle: string;
  className?: string;
}

/**
 * Reusable toggle button allowing authenticated users to mark a movie as watched
 * or remove it from their watch history. Unauthenticated clicks redirect to login.
 */
export function WatchHistoryButton({ movieId, movieTitle, className }: WatchHistoryButtonProps) {
  const { isAuthenticated, isWatched, isMoviePending, toggleWatched } = useWatchHistory();

  const watched = isWatched(movieId);
  const pending = isMoviePending(movieId);

  const label = !isAuthenticated
    ? `Sign in to mark ${movieTitle} as watched`
    : watched
      ? `Remove ${movieTitle} from watch history`
      : `Mark ${movieTitle} as watched`;

  return (
    <Button
      type="button"
      variant={watched ? "secondary" : "outline"}
      size="lg"
      disabled={pending}
      onClick={() => toggleWatched(movieId)}
      aria-label={label}
      aria-pressed={watched}
      aria-busy={pending}
      className={cn(
        "w-full sm:w-auto min-h-11 px-6 font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        watched &&
          "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-400",
        className
      )}
    >
      {pending ? (
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
      ) : watched ? (
        <CheckCircle2 className="size-4" aria-hidden="true" />
      ) : (
        <Eye className="size-4" aria-hidden="true" />
      )}
      <span>{pending ? "Updating..." : watched ? "Watched" : "Mark as Watched"}</span>
    </Button>
  );
}
