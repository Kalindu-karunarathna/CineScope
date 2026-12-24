import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertCircle, Film, ShieldCheck } from "lucide-react";

import { GoogleSignInButton } from "@/components/auth/GoogleSignInButton";
import { getCurrentUser, sanitizeCallbackUrl } from "@/lib/auth-helpers";

export const metadata: Metadata = {
  title: "Sign In",
  description: "Sign in to CineScope with Google to personalize your movie experience.",
  robots: {
    index: false,
    follow: false,
  },
};

interface LoginPageProps {
  searchParams: Promise<{
    callbackUrl?: string;
    error?: string;
  }>;
}

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  OAuthAccountNotLinked:
    "This email is already associated with another sign-in method. Please use your original sign-in provider.",
  OAuthSignin: "Could not start Google sign-in. Please try again.",
  OAuthCallbackError: "Google sign-in could not be completed. Please try again.",
  OAuthCreateAccount: "We could not create your account right now. Please try again.",
  AccessDenied: "Sign-in was cancelled or access was denied.",
  Configuration: "Authentication is temporarily unavailable. Please try again later.",
  SessionRequired: "Please sign in to access that page.",
  Default: "Something went wrong while signing in. Please try again.",
};

function getAuthErrorMessage(errorCode: string | undefined): string | null {
  if (!errorCode) return null;
  return AUTH_ERROR_MESSAGES[errorCode] ?? AUTH_ERROR_MESSAGES.Default;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const { callbackUrl, error } = await searchParams;
  const safeCallbackUrl = sanitizeCallbackUrl(callbackUrl, "/");

  const currentUser = await getCurrentUser();
  if (currentUser) {
    redirect(safeCallbackUrl);
  }

  const errorMessage = getAuthErrorMessage(error);

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="flex flex-1 items-center justify-center px-4 py-12 outline-none sm:px-6 lg:px-8"
    >
      <div className="w-full max-w-md rounded-2xl border border-border/60 bg-card p-6 text-card-foreground shadow-sm sm:p-8">
        <div className="flex flex-col items-center text-center">
          <div className="mb-4 flex size-12 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
            <Film className="size-6" aria-hidden="true" />
          </div>

          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Welcome to CineScope
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Sign in to personalize your movie experience.
          </p>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="mt-6 flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-3 text-sm text-destructive"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        )}

        <div className="mt-6">
          <GoogleSignInButton callbackUrl={safeCallbackUrl} />
        </div>

        <div className="mt-6 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
          <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
          <span>Secure authentication powered by Google.</span>
        </div>

        <div className="mt-6 border-t border-border/50 pt-5 text-center">
          <Link
            href="/"
            className="text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 rounded-sm"
          >
            Continue browsing movies without signing in
          </Link>
        </div>
      </div>
    </main>
  );
}
