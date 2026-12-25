import type { Metadata } from "next";

import { WatchHistoryPageClient } from "@/features/watch-history/components/WatchHistoryPageClient";
import { requireAuth } from "@/lib/auth-helpers";

export const metadata: Metadata = {
  title: "Watch History",
  description: "View and manage the movies you have watched in CineScope.",
  robots: {
    index: false,
    follow: true,
  },
  openGraph: {
    title: "Watch History | CineScope",
    description: "View and manage the movies you have watched in CineScope.",
    url: "/watch-history",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: "Watch History | CineScope",
    description: "View and manage the movies you have watched in CineScope.",
  },
  alternates: {
    canonical: "/watch-history",
  },
};

export default async function WatchHistoryPage() {
  await requireAuth("/watch-history");

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto max-w-7xl px-4 py-10 outline-none sm:px-6 sm:py-12 lg:px-8 xl:px-10"
    >
      <WatchHistoryPageClient />
    </main>
  );
}
