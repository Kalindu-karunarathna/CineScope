"use client";

import Link from "next/link";
import { Clock } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { useWatchHistory } from "@/hooks/useWatchHistory";
import { cn } from "@/lib/utils";
import { WatchHistoryGrid } from "./WatchHistoryGrid";

export function WatchHistoryPageClient() {
  const { total, isLoading, isError } = useWatchHistory();

  const subtitle = isLoading
    ? "Loading your watch history..."
    : isError
      ? "We couldn't load your watch history right now."
      : total === 0
        ? "You haven't marked any movies as watched yet."
        : `You have watched ${total} ${total === 1 ? "movie" : "movies"}. Most recently watched appear first.`;

  return (
    <div className="space-y-8">
      <header className="space-y-3 border-b pb-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1.5">
            <div className="flex items-center gap-3">
              <div className="flex size-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                <Clock className="size-5" aria-hidden="true" />
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                Watch History
              </h1>
            </div>
            <p className="text-sm text-muted-foreground leading-relaxed">{subtitle}</p>
          </div>

          {!isLoading && !isError && total > 0 && (
            <Link
              href="/"
              className={cn(
                buttonVariants({ variant: "outline", size: "sm" }),
                "shrink-0 self-start gap-1.5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              )}
            >
              Discover More
            </Link>
          )}
        </div>
      </header>

      <WatchHistoryGrid />
    </div>
  );
}
