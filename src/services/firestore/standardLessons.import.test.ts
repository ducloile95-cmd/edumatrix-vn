import { beforeEach, describe, expect, test, vi } from "vitest";

const { batchSet, batchCommit } = vi.hoisted(() => ({ batchSet: vi.fn(), batchCommit: vi.fn() }));

vi.mock("firebase/firestore", () => ({
  addDoc: vi.fn(),
  collection: vi.fn((_db, name: string) => name),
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
  writeBatch: vi.fn(() => ({ set: batchSet, commit: batchCommit })),
}));
vi.mock("@/services/firebase/firestoreClient", () => ({ db: {} }));

import { importStandardLessons } from "@/services/firestore/standardLessons";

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
