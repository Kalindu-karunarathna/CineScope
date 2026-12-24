/**
 * Server-side TMDB fetcher — for use ONLY in Server Components, Route Handlers,
 * Server Actions, and generateMetadata. It calls the TMDB API directly
 * (no /api/tmdb proxy) using the server-only TMDB_API_READ_ACCESS_TOKEN env var.
 *
 * The token is NOT prefixed with NEXT_PUBLIC_ so it is never exposed to browsers.
 *
 * The existing client-side tmdbFetch (src/services/tmdb/tmdb-client.ts) must not be
 * used here because it constructs a relative /api/tmdb URL that is only resolvable
 * in a browser or a live HTTP request context, not during server rendering.
 */

import { cache } from "react";

import { API_ENDPOINTS } from "@/constants/api-endpoints";
import type { MovieDetails } from "./types";

const TMDB_DIRECT_BASE_URL = "https://api.themoviedb.org/3";
const DEFAULT_TMDB_TIMEOUT_MS = 10_000;

export type TmdbErrorCode =
  | "CONFIG_ERROR"
  | "NOT_FOUND"
  | "RATE_LIMITED"
  | "TIMEOUT"
  | "UPSTREAM_ERROR"
  | "NETWORK_ERROR"
  | "INVALID_RESPONSE";

export class TmdbApiError extends Error {
  readonly code: TmdbErrorCode;
  readonly status?: number;

  constructor(
    code: TmdbErrorCode,
    message: string,
    options?: { status?: number; cause?: unknown }
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "TmdbApiError";
    this.code = code;
    this.status = options?.status;
  }
}

function assertServerOnly(): void {
  if (typeof window !== "undefined") {
    throw new Error("[tmdb-server] This module can only be executed on the server.");
  }
}

function getToken(): string {
  const token = process.env.TMDB_API_READ_ACCESS_TOKEN;
  if (!token) {
    throw new TmdbApiError("CONFIG_ERROR", "TMDB_API_READ_ACCESS_TOKEN is not configured.");
  }
  return token;
}

/**
 * Fetch from the TMDB API directly from the server.
 * Throws a typed TmdbApiError on timeout, network, HTTP, or JSON errors.
 */
export async function tmdbServerFetch<T>(
  endpoint: string,
  options?: { timeoutMs?: number }
): Promise<T> {
  assertServerOnly();
  const token = getToken();
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TMDB_TIMEOUT_MS;

  let response: Response;
  try {
    response = await fetch(`${TMDB_DIRECT_BASE_URL}${endpoint}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(timeoutMs),
      // Align with the same 5-minute revalidation used in the proxy route handler.
      next: { revalidate: 60 * 5 },
    });
  } catch (error) {
    if (
      error instanceof DOMException &&
      (error.name === "TimeoutError" || error.name === "AbortError")
    ) {
      throw new TmdbApiError("TIMEOUT", `TMDB API request timed out after ${timeoutMs}ms.`, {
        cause: error,
      });
    }
    throw new TmdbApiError("NETWORK_ERROR", "Failed to reach the TMDB API.", { cause: error });
  }

  if (!response.ok) {
    if (response.status === 404) {
      throw new TmdbApiError("NOT_FOUND", `TMDB resource not found (${endpoint}).`, {
        status: 404,
      });
    }
    if (response.status === 429) {
      throw new TmdbApiError("RATE_LIMITED", "TMDB API rate limit exceeded.", {
        status: 429,
      });
    }
    throw new TmdbApiError(
      "UPSTREAM_ERROR",
      `TMDB API returned HTTP ${response.status} ${response.statusText}.`,
      { status: response.status }
    );
  }

  try {
    return (await response.json()) as T;
  } catch (error) {
    throw new TmdbApiError("INVALID_RESPONSE", "TMDB API returned invalid JSON.", {
      status: response.status,
      cause: error,
    });
  }
}

/**
 * Request-deduplicated server-side fetch for a single movie's details.
 * Throws TmdbApiError on failure so callers can distinguish 404 from transient errors.
 */
export const fetchMovieDetailsServer = cache(async (movieId: number): Promise<MovieDetails> => {
  return tmdbServerFetch<MovieDetails>(API_ENDPOINTS.tmdb.movies.details(movieId));
});

/**
 * Fetch a single movie's details by numeric ID — server-side only.
 * Returns null when the movie is not found or the request fails.
 */
export async function getMovieDetailsServer(movieId: number): Promise<MovieDetails | null> {
  try {
    return await fetchMovieDetailsServer(movieId);
  } catch {
    return null;
  }
}
