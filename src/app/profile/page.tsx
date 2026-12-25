import type { Metadata } from "next";

import { ProfilePageClient } from "@/features/profile/components/ProfilePageClient";
import { requireAuth } from "@/lib/auth-helpers";

export const metadata: Metadata = {
  title: "My Profile",
  description:
    "View your CineScope profile, activity summary, favorites, ratings, and watch history.",
  robots: {
    index: false,
    follow: false,
  },
};

export default async function ProfilePage() {
  await requireAuth("/profile");

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto max-w-7xl px-4 py-10 outline-none sm:px-6 sm:py-12 lg:px-8 xl:px-10"
    >
      <ProfilePageClient />
    </main>
  );
}
