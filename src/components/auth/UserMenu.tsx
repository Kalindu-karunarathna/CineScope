"use client";

import { useState, useTransition } from "react";
import Image from "next/image";
import Link from "next/link";
import { Menu } from "@base-ui/react/menu";
import { useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  Clock,
  Heart,
  Loader2,
  LogOut,
  Settings,
  User as UserIcon,
} from "lucide-react";

import { QUERY_KEYS } from "@/constants/query-keys";
import { useProfile } from "@/hooks/useProfile";
import { signOutUser } from "@/lib/auth-actions";
import type { AuthenticatedUser } from "@/lib/auth-helpers";

interface UserMenuProps {
  user: AuthenticatedUser;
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

export function UserMenu({ user }: UserMenuProps) {
  const queryClient = useQueryClient();
  const { data: liveProfile } = useProfile();
  const [isPending, startTransition] = useTransition();
  const [imageError, setImageError] = useState(false);

  const effectiveName = liveProfile?.name ?? user.name;
  const effectiveEmail = liveProfile?.email ?? user.email;
  const effectiveImage = liveProfile?.image ?? user.image;

  const displayName = effectiveName?.trim() || effectiveEmail?.trim() || "Account";
  const initials = getInitials(effectiveName, effectiveEmail);
  const showAvatarImage = Boolean(effectiveImage) && !imageError;

  function handleSignOut() {
    if (isPending) return;
    queryClient.removeQueries({ queryKey: QUERY_KEYS.favorites.all });
    queryClient.removeQueries({ queryKey: QUERY_KEYS.ratings.all });
    queryClient.removeQueries({ queryKey: QUERY_KEYS.watchHistory.all });
    queryClient.removeQueries({ queryKey: QUERY_KEYS.profile.all });
    startTransition(async () => {
      await signOutUser();
    });
  }

  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label={`Account menu for ${displayName}`}
        className="inline-flex h-9 items-center gap-2 rounded-full border border-border/50 bg-background/60 py-1 pr-2.5 pl-1 text-sm font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <span className="relative flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/10 text-xs font-semibold text-primary">
          {showAvatarImage && effectiveImage ? (
            <Image
              src={effectiveImage}
              alt={displayName}
              width={28}
              height={28}
              referrerPolicy="no-referrer"
              className="size-full object-cover"
              onError={() => setImageError(true)}
            />
          ) : (
            <span aria-hidden="true">{initials}</span>
          )}
        </span>
        <span className="hidden max-w-28 truncate text-xs font-medium sm:inline">
          {displayName}
        </span>
        <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
      </Menu.Trigger>

      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={8} className="z-50 outline-none">
          <Menu.Popup className="w-60 origin-top-right rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-lg outline-none">
            <div className="flex items-center gap-2.5 px-2.5 py-2">
              <span className="relative flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/10 text-xs font-semibold text-primary">
                {showAvatarImage && effectiveImage ? (
                  <Image
                    src={effectiveImage}
                    alt={displayName}
                    width={36}
                    height={36}
                    referrerPolicy="no-referrer"
                    className="size-full object-cover"
                    onError={() => setImageError(true)}
                  />
                ) : (
                  <UserIcon className="size-4" aria-hidden="true" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-foreground">{displayName}</p>
                {effectiveEmail && (
                  <p className="truncate text-xs text-muted-foreground">{effectiveEmail}</p>
                )}
              </div>
            </div>

            <Menu.Separator className="my-1 h-px bg-border/60" />

            <Menu.Item
              render={<Link href="/profile" />}
              className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-foreground outline-none transition-colors data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground"
            >
              <UserIcon className="size-4 text-muted-foreground" aria-hidden="true" />
              <span>My Profile</span>
            </Menu.Item>

            <Menu.Item
              render={<Link href="/profile/settings" />}
              className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-foreground outline-none transition-colors data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground"
            >
              <Settings className="size-4 text-muted-foreground" aria-hidden="true" />
              <span>Account Settings</span>
            </Menu.Item>

            <Menu.Separator className="my-1 h-px bg-border/60" />

            <Menu.Item
              render={<Link href="/favorites" />}
              className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-foreground outline-none transition-colors data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground"
            >
              <Heart className="size-4 text-muted-foreground" aria-hidden="true" />
              <span>My Favorites</span>
            </Menu.Item>

            <Menu.Item
              render={<Link href="/watch-history" />}
              className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-foreground outline-none transition-colors data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground"
            >
              <Clock className="size-4 text-muted-foreground" aria-hidden="true" />
              <span>Watch History</span>
            </Menu.Item>

            <Menu.Separator className="my-1 h-px bg-border/60" />

            <Menu.Item
              disabled={isPending}
              onClick={handleSignOut}
              className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-destructive outline-none transition-colors data-[highlighted]:bg-destructive/10 data-[disabled]:pointer-events-none data-[disabled]:opacity-50"
            >
              {isPending ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <LogOut className="size-4" aria-hidden="true" />
              )}
              <span>{isPending ? "Signing out..." : "Sign Out"}</span>
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
