import { beforeEach, describe, expect, test, vi } from "vitest";

const { batchSet, batchUpdate, batchCommit } = vi.hoisted(() => ({ batchSet: vi.fn(), batchUpdate: vi.fn(), batchCommit: vi.fn() }));

vi.mock("firebase/firestore", () => ({
  addDoc: vi.fn(),
  collection: vi.fn((_db, name: string) => name),
  deleteDoc: vi.fn(),
  deleteField: vi.fn(),
  doc: vi.fn((parent: string) => ({ parent })),
  getDoc: vi.fn(),
  getDocsFromServer: vi.fn(),
  limit: vi.fn(),
  orderBy: vi.fn(),
  query: vi.fn(),
  runTransaction: vi.fn(),
  serverTimestamp: vi.fn(() => "ts"),
  startAfter: vi.fn(),
  Timestamp: { now: vi.fn() },
  where: vi.fn(),
  writeBatch: vi.fn(() => ({ set: batchSet, update: batchUpdate, commit: batchCommit })),
}));
vi.mock("@/services/firebase/firestoreClient", () => ({ db: {} }));

import { importStandardLessons, transitionStandardLessons } from "@/services/firestore/standardLessons";

const input = {
  title: "Phân số",
  subjectId: "toan",
  durationMinutes: 60,
  objectives: { knowledge: "", skills: "", attitude: "" },
  preparation: { teacher: "", student: "" },
  activities: [{ name: "Khởi động", durationMinutes: 10, content: "", expectedOutcome: "" }],
  homework: "",
};

beforeEach(() => {
  batchSet.mockReset();
  batchUpdate.mockReset();
  batchCommit.mockReset().mockResolvedValue(undefined);
});

describe("importStandardLessons", () => {
  test("writes every lesson as a draft in one atomic batch", async () => {
    const written = await importStandardLessons([input, { ...input, title: "Hình học" }], "teacher-1");

    expect(written).toBe(2);
    expect(batchCommit).toHaveBeenCalledTimes(1);
    expect(batchSet).toHaveBeenCalledTimes(2);
    expect(batchSet.mock.calls[0][1]).toEqual({
      ...input,
      approvalStatus: "draft",
      revision: 1,
      createdBy: "teacher-1",
      createdAt: "ts",
      updatedAt: "ts",
    });
  });

  test("does nothing for an empty list", async () => {
    expect(await importStandardLessons([], "teacher-1")).toBe(0);
    expect(batchCommit).not.toHaveBeenCalled();
  });

  test("refuses more than 300 lessons instead of splitting the batch", async () => {
    await expect(importStandardLessons(Array.from({ length: 301 }, () => input), "teacher-1")).rejects.toThrow("IMPORT_TOO_MANY_LESSONS");
    expect(batchCommit).not.toHaveBeenCalled();
  });

  test("propagates commit errors (nothing was written)", async () => {
    batchCommit.mockRejectedValue(new Error("permission-denied"));
    await expect(importStandardLessons([input], "teacher-1")).rejects.toThrow("permission-denied");
  });
});

test("admin import writes approved lessons directly", async () => {
  await importStandardLessons([input], "admin-1", true);
  expect(batchSet.mock.calls[0][1]).toMatchObject({ approvalStatus: "approved", everApproved: true });
});

describe("transitionStandardLessons", () => {
  const draft = { id: "a", approvalStatus: "draft" as const };
  test("writes one batch and skips ineligible lessons", async () => {
    expect(await transitionStandardLessons([draft, { id: "b", approvalStatus: "archived" }], "approve")).toBe(1);
    expect(batchCommit).toHaveBeenCalledTimes(1);
    expect(batchUpdate.mock.calls.map((call) => call[1])).toEqual([{ approvalStatus: "approved", everApproved: true, updatedAt: "ts" }]);
  });
  test("submit does not mark the lesson as approved", async () => {
    await transitionStandardLessons([draft], "submit");
    expect(batchUpdate.mock.calls[0][1]).toEqual({ approvalStatus: "pending", updatedAt: "ts" });
  });
  test("refuses more than 300", async () => {
    await expect(transitionStandardLessons(Array.from({ length: 301 }, () => draft), "submit")).rejects.toThrow("TOO_MANY_LESSONS");
    expect(batchCommit).not.toHaveBeenCalled();
  });
});
