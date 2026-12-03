import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getCountFromServer: vi.fn(), getDocs: vi.fn() }));

vi.mock("firebase/firestore", () => ({
  collection: vi.fn((_db, name: string) => name),
  getCountFromServer: mocks.getCountFromServer,
  getDocsFromServer: mocks.getDocs,
  query: vi.fn((...parts) => parts),
  where: vi.fn((field: string, operator: string, value: string) => ({ field, operator, value })),
}));
vi.mock("@/services/firebase/firestoreClient", () => ({ db: {} }));

import {
  assertDeletionAllowed,
  assertStillDisposable,
  DeletionBlockedError,
  inspectDeletionDependencies,
} from "./deletionDependencies";

describe("deletion dependency preflight", () => {
  beforeEach(() => {
    mocks.getCountFromServer.mockReset().mockResolvedValue({ data: () => ({ count: 0 }) });
    mocks.getDocs.mockReset().mockResolvedValue({ docs: [] });
  });

  test("cleans up ended enrollments and sessions that never happened, blocks on the rest", async () => {
    const at = (offset: number) => ({ toMillis: () => Date.now() + offset });
    const row = (ref: string, data: object) => ({ ref, data: () => data });
    mocks.getDocs.mockImplementation(async ([name]: string[]) => ({ docs: name === "enrollments"
      ? [row("ended", { status: "ended" }), row("active", { status: "active" })]
      : [
        row("future", { status: "scheduled", startAt: at(60_000) }),
        row("cancelled", { status: "cancelled", startAt: at(-60_000) }),
        row("past", { status: "scheduled", startAt: at(-60_000) }),
        row("done", { status: "completed", startAt: at(60_000) }),
      ] }));

    const report = await inspectDeletionDependencies("class", "class-1");
    expect(report.allowed).toBe(false);
    expect(report.blockers.map(({ key, count }) => [key, count])).toEqual([["enrollments", 1], ["sessions", 2]]);
    expect(report.cleanup.map(({ refs }) => refs)).toEqual([["ended"], ["future", "cancelled"]]);
  });

  test("rejects when a record was reactivated after the preflight", async () => {
    const get = async () => ({ exists: () => true, ref: { parent: { id: "enrollments" } }, data: () => ({ status: "active" }) });
    await expect(assertStillDisposable({ get } as never, ["e1"] as never)).rejects.toThrow("DELETION_BLOCKED");
  });

  test("returns exact blocker counts", async () => {
    mocks.getCountFromServer
      .mockResolvedValueOnce({ data: () => ({ count: 2 }) })
      .mockResolvedValueOnce({ data: () => ({ count: 1 }) });

    await expect(inspectDeletionDependencies("subject", "MATH")).resolves.toEqual(expect.objectContaining({
      allowed: false,
      total: 3,
      blockers: [
        { key: "courses", label: "Khóa học", count: 2 },
        { key: "classes", label: "Lớp học", count: 1 },
      ],
    }));
  });

  test("throws a typed error before deletion when a dependency exists", async () => {
    mocks.getCountFromServer.mockResolvedValueOnce({ data: () => ({ count: 1 }) });

    const error = await assertDeletionAllowed("user", "teacher-1").catch((cause) => cause);
    expect(error).toBeInstanceOf(DeletionBlockedError);
    expect(error.report.total).toBe(1);
  });
});
