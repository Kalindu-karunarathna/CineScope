"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Calendar, Loader2, LogOut, Mail, Save, Shield, User } from "lucide-react";

import { ErrorState } from "@/components/common/ErrorState";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { QUERY_KEYS } from "@/constants/query-keys";
import { useProfile, useUpdateProfile } from "@/hooks/useProfile";
import { signOutUser } from "@/lib/auth-actions";
import { cn } from "@/lib/utils";
import { ProfileApiError } from "@/services/profile/profile-client";
import {
  MAX_DISPLAY_NAME_LENGTH,
  ProfileValidationError,
  validateDisplayName,
} from "@/services/profile/profile.validation";

function formatDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return "Unavailable";
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(date);
}

export function ProfileSettingsClient() {
  const profileQuery = useProfile();
  const updateMutation = useUpdateProfile();
  const queryClient = useQueryClient();
  const [isSigningOut, startSignOut] = useTransition();

  const [draftName, setDraftName] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  if (profileQuery.isLoading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading account settings">
        <p className="sr-only" role="status">
          Loading account settings
        </p>
        <div className="h-10 w-48 animate-pulse rounded-lg bg-muted/60" />
        <div className="h-64 animate-pulse rounded-2xl border bg-muted/50" />
        <div className="h-44 animate-pulse rounded-2xl border bg-muted/50" />
      </div>
    );
  }

  if (profileQuery.isError || !profileQuery.data) {
    return (
      <ErrorState
        title="Unable to load account settings"
        description={
          profileQuery.error instanceof ProfileApiError
            ? profileQuery.error.message
            : "We encountered an issue while loading your settings. Please try again."
        }
        onRetry={() => void profileQuery.refetch()}
      />
    );
  }

  const profile = profileQuery.data;
  const currentName = draftName ?? profile.name ?? "";
  const trimmedCurrent = currentName.trim();
  const isDirty = trimmedCurrent !== (profile.name ?? "").trim();

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (updateMutation.isPending) return;

    let validated: string;
    try {
      validated = validateDisplayName(currentName);
      setValidationError(null);
    } catch (error) {
      setValidationError(
        error instanceof ProfileValidationError
          ? error.message
          : "Please enter a valid display name."
      );
      return;
    }

    updateMutation.mutate(validated, {
      onSuccess: (updatedUser) => {
        setDraftName(updatedUser.name ?? validated);
      },
    });
  }

  function handleSignOut() {
    if (isSigningOut) return;
    queryClient.removeQueries({ queryKey: QUERY_KEYS.favorites.all });
    queryClient.removeQueries({ queryKey: QUERY_KEYS.ratings.all });
    queryClient.removeQueries({ queryKey: QUERY_KEYS.watchHistory.all });
    queryClient.removeQueries({ queryKey: QUERY_KEYS.profile.all });
    startSignOut(async () => {
      await signOutUser();
    });
  }

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <Link
          href="/profile"
          className={cn(
            buttonVariants({ variant: "ghost", size: "sm" }),
            "-ml-2 inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground"
          )}
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          <span>Back to Profile</span>
        </Link>

        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Account Settings
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage your CineScope display name and review your account details.
          </p>
        </div>
      </div>

      {/* ── Display Name Form ──────────────────────────────────────────── */}
      <section
        aria-labelledby="profile-info-heading"
        className="rounded-2xl border border-border/60 bg-card p-6 text-card-foreground shadow-sm"
      >
        <h2
          id="profile-info-heading"
          className="text-base font-semibold text-foreground sm:text-lg"
        >
          Profile Information
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Your display name is shown across your CineScope profile and navigation menu.
        </p>

        <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-5">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label htmlFor="display-name-input" className="text-sm font-medium text-foreground">
                Display Name
              </label>
              <span className="text-xs text-muted-foreground">
                {trimmedCurrent.length}/{MAX_DISPLAY_NAME_LENGTH}
              </span>
            </div>

            <Input
              id="display-name-input"
              name="name"
              type="text"
              value={currentName}
              maxLength={MAX_DISPLAY_NAME_LENGTH + 10}
              disabled={updateMutation.isPending}
              aria-invalid={Boolean(validationError)}
              aria-describedby={validationError ? "display-name-error" : "display-name-help"}
              placeholder="Enter your display name"
              onChange={(e) => {
                setDraftName(e.target.value);
                if (validationError) setValidationError(null);
              }}
            />

            {validationError ? (
              <p id="display-name-error" role="alert" className="text-xs text-destructive">
                {validationError}
              </p>
            ) : (
              <p id="display-name-help" className="text-xs text-muted-foreground">
                Must be between 1 and {MAX_DISPLAY_NAME_LENGTH} characters.
              </p>
            )}
          </div>

          <div className="space-y-2">
            <label htmlFor="email-readonly" className="text-sm font-medium text-foreground">
              Email Address
            </label>
            <Input
              id="email-readonly"
              type="email"
              value={profile.email ?? ""}
              readOnly
              disabled
              aria-describedby="email-readonly-help"
            />
            <p id="email-readonly-help" className="text-xs text-muted-foreground">
              Email is managed through your Google account and cannot be edited here.
            </p>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <Button
              type="submit"
              disabled={updateMutation.isPending || !isDirty}
              aria-busy={updateMutation.isPending}
              className="min-h-10 gap-1.5 px-5"
            >
              {updateMutation.isPending ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="size-4" aria-hidden="true" />
              )}
              <span>{updateMutation.isPending ? "Saving..." : "Save Changes"}</span>
            </Button>
          </div>
        </form>
      </section>

      {/* ── Read-Only Account Information ──────────────────────────────── */}
      <section
        aria-labelledby="account-details-heading"
        className="rounded-2xl border border-border/60 bg-card p-6 text-card-foreground shadow-sm"
      >
        <h2
          id="account-details-heading"
          className="text-base font-semibold text-foreground sm:text-lg"
        >
          Account Details
        </h2>

        <dl className="mt-4 divide-y divide-border/50 text-sm">
          <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
            <dt className="flex items-center gap-2 text-muted-foreground">
              <User className="size-4" aria-hidden="true" />
              <span>Display Name</span>
            </dt>
            <dd className="font-medium text-foreground">{profile.name ?? "Not set"}</dd>
          </div>

          <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
            <dt className="flex items-center gap-2 text-muted-foreground">
              <Mail className="size-4" aria-hidden="true" />
              <span>Email</span>
            </dt>
            <dd className="font-medium text-foreground">{profile.email ?? "Unavailable"}</dd>
          </div>

          <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
            <dt className="flex items-center gap-2 text-muted-foreground">
              <Calendar className="size-4" aria-hidden="true" />
              <span>Account Created</span>
            </dt>
            <dd className="font-medium text-foreground">{formatDate(profile.createdAt)}</dd>
          </div>

          <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
            <dt className="flex items-center gap-2 text-muted-foreground">
              <Shield className="size-4" aria-hidden="true" />
              <span>Authentication Provider</span>
            </dt>
            <dd className="font-medium capitalize text-foreground">
              {profile.providers.length > 0 ? profile.providers.join(", ") : "Google"}
            </dd>
          </div>
        </dl>
      </section>

      {/* ── Session / Sign Out ─────────────────────────────────────────── */}
      <section
        aria-labelledby="session-heading"
        className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-border/60 bg-card p-6 text-card-foreground shadow-sm sm:flex-row sm:items-center"
      >
        <div className="space-y-1">
          <h2 id="session-heading" className="text-base font-semibold text-foreground">
            Sign Out
          </h2>
          <p className="text-xs text-muted-foreground">
            End your current CineScope session on this device.
          </p>
        </div>

        <Button
          type="button"
          variant="destructive"
          disabled={isSigningOut}
          onClick={handleSignOut}
          className="gap-1.5"
        >
          {isSigningOut ? (
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          ) : (
            <LogOut className="size-4" aria-hidden="true" />
          )}
          <span>{isSigningOut ? "Signing out..." : "Sign Out"}</span>
        </Button>
      </section>
    </div>
  );
}
