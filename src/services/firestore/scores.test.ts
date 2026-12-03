import { beforeEach, describe, expect, test, vi } from "vitest";

const { getDocs, runTransaction, startAfter, transactionGet, transactionSet } = vi.hoisted(() => ({
  getDocs: vi.fn(),
  runTransaction: vi.fn(),
  startAfter: vi.fn(),
  transactionGet: vi.fn(),
  transactionSet: vi.fn(),
}));

vi.mock("firebase/firestore", () => ({
  collection: vi.fn(),
  doc: vi.fn((_db, collectionName: string, id: string) => `${collectionName}/${id}`),
  documentId: vi.fn(),
  getDocsFromServer: getDocs,
  limit: vi.fn(),
  orderBy: vi.fn(),
  query: vi.fn(),
  runTransaction,
  serverTimestamp: vi.fn(() => "server-time"),
  startAfter,
  where: vi.fn(),
}));

vi.mock("@/services/firebase/firestoreClient", () => ({ db: {} }));

import { listScoresByClass, saveClassScores } from "@/services/firestore/scores";

const baseInput = {
  classId: "class-1",
  subjectId: "math",
  assessmentName: "Quiz 1",
  assessmentType: "quiz" as const,
  maxScore: 10,
  actorUid: "teacher-1",
};

describe("saveClassScores", () => {
  beforeEach(() => {
    runTransaction.mockReset();
    transactionGet.mockReset();
    transactionSet.mockReset();
    runTransaction.mockImplementation(async (_db, callback) => callback({
      get: transactionGet,
      set: transactionSet,
    }));
  });

  test("validates every score before opening a transaction", async () => {
    await expect(saveClassScores({
      ...baseInput,
      entries: [
        { studentId: "student-1", score: 8, comment: "" },
        { studentId: "student-2", score: 11, comment: "" },
      ],
    })).rejects.toThrow("SCORE_INVALID");

    expect(runTransaction).not.toHaveBeenCalled();
  });

  test("rejects NaN or infinite scores and max score (C4)", async () => {
    await expect(saveClassScores({ ...baseInput, entries: [{ studentId: "student-1", score: Number.NaN, comment: "" }] })).rejects.toThrow("SCORE_INVALID");
    await expect(saveClassScores({ ...baseInput, maxScore: Number.POSITIVE_INFINITY, entries: [{ studentId: "student-1", score: 5, comment: "" }] })).rejects.toThrow("MAX_SCORE_INVALID");
    await expect(saveClassScores({ ...baseInput, maxScore: Number.NaN, entries: [{ studentId: "student-1", score: 5, comment: "" }] })).rejects.toThrow("MAX_SCORE_INVALID");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  test("rejects blank metadata and an empty score batch before opening a transaction", async () => {
    await expect(saveClassScores({ ...baseInput, assessmentName: "  ", entries: [{ studentId: "student-1", score: 8, comment: "" }] })).rejects.toThrow("SCORE_METADATA_INVALID");
    await expect(saveClassScores({ ...baseInput, entries: [] })).rejects.toThrow("SCORES_EMPTY");
    expect(runTransaction).not.toHaveBeenCalled();
  });

  test("writes the whole class in one transaction", async () => {
    transactionGet
      .mockResolvedValueOnce({ exists: () => true, data: () => ({ subjectIds: ["math"], studentIds: ["student-1", "student-2"] }) })
      .mockResolvedValue({ exists: () => false });

    await saveClassScores({
      ...baseInput,
      entries: [
        { studentId: "student-1", score: 8, comment: "Tốt" },
        { studentId: "student-2", score: 9, comment: "Tiến bộ" },
      ],
    });

    expect(runTransaction).toHaveBeenCalledTimes(1);
    expect(transactionGet).toHaveBeenCalledTimes(5);
    expect(transactionSet).toHaveBeenCalledTimes(4);
  });

  test("rejects a subject outside the class", async () => {
    transactionGet.mockResolvedValueOnce({ exists: () => true, data: () => ({ subjectIds: ["english"], studentIds: ["student-1"] }) });

    await expect(saveClassScores({
      ...baseInput,
      entries: [{ studentId: "student-1", score: 8, comment: "" }],
    })).rejects.toThrow("SUBJECT_NOT_IN_CLASS");
    expect(transactionSet).not.toHaveBeenCalled();
  });

  test("rejects duplicate students and oversized class writes", async () => {
    await expect(saveClassScores({
      ...baseInput,
      entries: [
        { studentId: "student-1", score: 8, comment: "" },
        { studentId: "student-1", score: 9, comment: "" },
      ],
    })).rejects.toThrow("STUDENT_DUPLICATED");

    await expect(saveClassScores({
      ...baseInput,
      entries: Array.from({ length: 201 }, (_, index) => ({
        studentId: `student-${index}`,
        score: 8,
        comment: "",
      })),
    })).rejects.toThrow("SCORE_BATCH_TOO_LARGE");
  });
});

describe("listScoresByClass", () => {
  test("loads score history after the first 500 documents", async () => {
    const page = (offset: number, count: number) => ({
      docs: Array.from({ length: count }, (_, index) => ({
        id: `score-${offset + index}`,
        data: () => ({ published: true }),
      })),
    });
    getDocs.mockReset().mockResolvedValueOnce(page(0, 500)).mockResolvedValueOnce(page(500, 1));

    await expect(listScoresByClass("class-1")).resolves.toHaveLength(501);
    expect(getDocs).toHaveBeenCalledTimes(2);
  });
});
