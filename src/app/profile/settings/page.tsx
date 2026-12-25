import type { Metadata } from "next";

import { ProfileSettingsClient } from "@/features/profile/components/ProfileSettingsClient";
import { requireAuth } from "@/lib/auth-helpers";

export const metadata: Metadata = {
  title: "Account Settings",
  description: "Manage your CineScope display name and account settings.",
  robots: {
    index: false,
    follow: false,
  },
};

export default async function ProfileSettingsPage() {
  await requireAuth("/profile/settings");

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto max-w-3xl px-4 py-10 outline-none sm:px-6 sm:py-12 lg:px-8"
    >
      <ProfileSettingsClient />
    </main>
  );
}
