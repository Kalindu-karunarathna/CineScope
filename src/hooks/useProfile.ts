"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";

import { QUERY_KEYS } from "@/constants/query-keys";
import { useAuthSession } from "@/providers/auth-session-provider";
import { useToast } from "@/providers/toast-provider";
import {
  getProfile,
  getProfileSummary,
  ProfileApiError,
  updateProfile,
  type ProfileSummaryDto,
  type UserProfileDto,
} from "@/services/profile/profile-client";

const PROFILE_STALE_TIME_MS = 1000 * 60 * 5;
const SUMMARY_STALE_TIME_MS = 1000 * 60 * 2;

function buildLoginRedirectUrl(pathname: string): string {
  const search = typeof window !== "undefined" ? window.location.search : "";
  const callbackPath = `${pathname}${search}`;
  if (!callbackPath || callbackPath === "/login") {
    return "/login";
  }
  return `/login?callbackUrl=${encodeURIComponent(callbackPath)}`;
}

/**
 * Retrieves the authenticated user's profile from GET /api/me.
 */
export function useProfile() {
  const { userId, isAuthenticated } = useAuthSession();

  return useQuery<UserProfileDto, Error>({
    queryKey: QUERY_KEYS.profile.me(userId),
    queryFn: getProfile,
    enabled: isAuthenticated,
    staleTime: PROFILE_STALE_TIME_MS,
    retry: (failureCount, error) => {
      if (error instanceof ProfileApiError && (error.status === 401 || error.status === 404)) {
        return false;
      }
      return failureCount < 2;
    },
  });
}

/**
 * Retrieves the authenticated user's database-aggregated activity summary
 * (favorites count, watch history count, ratings count, personal average, and recent ratings).
 */
export function useProfileSummary() {
  const { userId, isAuthenticated } = useAuthSession();

  return useQuery<ProfileSummaryDto, Error>({
    queryKey: QUERY_KEYS.profile.summary(userId),
    queryFn: getProfileSummary,
    enabled: isAuthenticated,
    staleTime: SUMMARY_STALE_TIME_MS,
    retry: (failureCount, error) => {
      if (error instanceof ProfileApiError && error.status === 401) {
        return false;
      }
      return failureCount < 2;
    },
  });
}

/**
 * Updates the authenticated user's display name via PATCH /api/me,
 * immediately synchronizing TanStack Query profile cache and Server Components.
 */
export function useUpdateProfile() {
  const { userId } = useAuthSession();
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const { showToast } = useToast();

  return useMutation<UserProfileDto, Error, string>({
    mutationFn: (name: string) => updateProfile(name),
    onSuccess: (updatedUser) => {
      queryClient.setQueryData<UserProfileDto>(QUERY_KEYS.profile.me(userId), updatedUser);
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.profile.me(userId) });
      router.refresh();
      showToast("Display name updated successfully.");
    },
    onError: (error) => {
      if (error instanceof ProfileApiError && error.status === 401) {
        queryClient.removeQueries({ queryKey: QUERY_KEYS.profile.all });
        showToast("Your session expired. Please sign in again.", "error");
        router.push(buildLoginRedirectUrl(pathname));
        return;
      }

      const message =
        error instanceof ProfileApiError
          ? error.message
          : "Unable to update your profile. Please try again.";
      showToast(message, "error");
    },
  });
}
