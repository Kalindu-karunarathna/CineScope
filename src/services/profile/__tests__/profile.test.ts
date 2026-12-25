import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  getUserProfile,
  getUserProfileSummary,
  ProfileServiceError,
  updateUserDisplayName,
  type ProfileDatabase,
  type SelectedUserProfile,
} from "@/services/profile/profile.service";
import {
  MAX_DISPLAY_NAME_LENGTH,
  ProfileValidationError,
  validateDisplayName,
  validateUpdateProfileBody,
} from "@/services/profile/profile.validation";

function createInMemoryProfileDb() {
  const users = new Map<string, SelectedUserProfile>();
  const favoritesByUser = new Map<string, number>();
  const historyByUser = new Map<string, number>();
  const ratingsByUser = new Map<
    string,
    Array<{ tmdbId: number; title: string; score: number; updatedAt: Date }>
  >();

  users.set("user_a", {
    id: "user_a",
    name: "Alice Cinema",
    email: "alice@example.com",
    image: "https://lh3.googleusercontent.com/alice",
    role: "USER",
    createdAt: new Date("2026-01-15T10:00:00.000Z"),
    accounts: [{ provider: "google" }],
  });

  favoritesByUser.set("user_a", 3);
  historyByUser.set("user_a", 5);
  ratingsByUser.set("user_a", [
    {
      tmdbId: 27205,
      title: "Inception",
      score: 9,
      updatedAt: new Date("2026-12-20T10:00:00.000Z"),
    },
    { tmdbId: 550, title: "Fight Club", score: 8, updatedAt: new Date("2026-12-19T10:00:00.000Z") },
  ]);

  users.set("user_empty", {
    id: "user_empty",
    name: "Bob New",
    email: "bob@example.com",
    image: null,
    role: "USER",
    createdAt: new Date("2026-12-01T00:00:00.000Z"),
    accounts: [{ provider: "google" }],
  });

  const db: ProfileDatabase = {
    user: {
      async findUnique({ where }) {
        return users.get(where.id) ?? null;
      },
      async update({ where, data }) {
        const existing = users.get(where.id);
        if (!existing) {
          const err = new Error("Record not found") as Error & { code: string };
          err.code = "P2025";
          throw err;
        }
        const updated: SelectedUserProfile = { ...existing, name: data.name };
        users.set(where.id, updated);
        return updated;
      },
    },
    favorite: {
      async count({ where }) {
        return favoritesByUser.get(where.userId) ?? 0;
      },
    },
    watchHistory: {
      async count({ where }) {
        return historyByUser.get(where.userId) ?? 0;
      },
    },
    rating: {
      async aggregate({ where }) {
        const list = ratingsByUser.get(where.userId) ?? [];
        if (list.length === 0) {
          return { _avg: { score: null }, _count: { _all: 0 } };
        }
        const sum = list.reduce((acc, item) => acc + item.score, 0);
        return { _avg: { score: sum / list.length }, _count: { _all: list.length } };
      },
      async findMany({ where, take }) {
        const list = ratingsByUser.get(where.userId) ?? [];
        return list.slice(0, take).map((item) => ({
          score: item.score,
          updatedAt: item.updatedAt,
          movie: {
            tmdbId: item.tmdbId,
            title: item.title,
            posterPath: `/poster-${item.tmdbId}.jpg`,
            releaseDate: new Date("2010-07-15T00:00:00.000Z"),
            voteAverage: 8.4,
          },
        }));
      },
    },
  };

  return { db, users };
}

describe("profile.validation", () => {
  it("trims and accepts valid display names", () => {
    assert.equal(validateDisplayName("  Jane Doe  "), "Jane Doe");
    assert.equal(
      validateDisplayName("A".repeat(MAX_DISPLAY_NAME_LENGTH)),
      "A".repeat(MAX_DISPLAY_NAME_LENGTH)
    );
  });

  it("rejects empty, whitespace-only, non-string, control-char, and overly long names", () => {
    const invalid: unknown[] = [
      "",
      "   ",
      null,
      undefined,
      123,
      "A".repeat(MAX_DISPLAY_NAME_LENGTH + 1),
      "Bad\nName",
    ];
    for (const val of invalid) {
      assert.throws(() => validateDisplayName(val), ProfileValidationError);
    }
  });

  it("rejects unsupported fields in PATCH body (email, role, id, userId, passwordHash)", () => {
    assert.deepEqual(validateUpdateProfileBody({ name: "  New Name " }), { name: "New Name" });

    const forbiddenPayloads: unknown[] = [
      null,
      [],
      {},
      { name: "Alice", email: "evil@example.com" },
      { name: "Alice", role: "ADMIN" },
      { name: "Alice", id: "other_user" },
      { name: "Alice", userId: "other_user" },
      { name: "Alice", passwordHash: "hash" },
    ];
    for (const payload of forbiddenPayloads) {
      assert.throws(() => validateUpdateProfileBody(payload), ProfileValidationError);
    }
  });
});

describe("profile.service", () => {
  it("retrieves safe user profile and throws USER_NOT_FOUND for missing user", async () => {
    const { db } = createInMemoryProfileDb();
    const profile = await getUserProfile("user_a", { db });

    assert.equal(profile.id, "user_a");
    assert.equal(profile.name, "Alice Cinema");
    assert.equal(profile.email, "alice@example.com");
    assert.deepEqual(profile.providers, ["google"]);
    assert.equal("passwordHash" in (profile as unknown as Record<string, unknown>), false);

    await assert.rejects(
      () => getUserProfile("missing_user", { db }),
      (err: unknown) =>
        err instanceof ProfileServiceError && err.code === "USER_NOT_FOUND" && err.status === 404
    );
  });

  it("updates only display name while keeping email and role intact", async () => {
    const { db } = createInMemoryProfileDb();
    const updated = await updateUserDisplayName("user_a", "Alice Updated", { db });

    assert.equal(updated.name, "Alice Updated");
    assert.equal(updated.email, "alice@example.com");
    assert.equal(updated.role, "USER");
  });

  it("returns user-specific activity summary and handles empty activity cleanly", async () => {
    const { db } = createInMemoryProfileDb();

    const summaryA = await getUserProfileSummary("user_a", { db });
    assert.equal(summaryA.favoritesCount, 3);
    assert.equal(summaryA.watchHistoryCount, 5);
    assert.equal(summaryA.ratingsCount, 2);
    assert.equal(summaryA.averageRating, 8.5);
    assert.equal(summaryA.recentRatings.length, 2);
    assert.equal(summaryA.recentRatings[0].score, 9);

    const summaryEmpty = await getUserProfileSummary("user_empty", { db });
    assert.deepEqual(summaryEmpty, {
      favoritesCount: 0,
      watchHistoryCount: 0,
      ratingsCount: 0,
      averageRating: null,
      recentRatings: [],
    });
  });

  it("wraps unexpected database errors as ProfileServiceError(500) without leaking details", async () => {
    const failingDb = {
      user: {
        async findUnique() {
          throw new Error("FATAL: database password failed");
        },
      },
    } as unknown as ProfileDatabase;

    await assert.rejects(
      () => getUserProfile("user_a", { db: failingDb }),
      (err: unknown) =>
        err instanceof ProfileServiceError &&
        err.code === "DATABASE_ERROR" &&
        err.status === 500 &&
        !err.message.includes("password")
    );
  });
});
