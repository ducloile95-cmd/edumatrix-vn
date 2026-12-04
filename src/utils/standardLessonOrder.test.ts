import { describe, expect, test } from "vitest";
import { compareStandardLessons, hasSequenceConflict, programKey } from "@/utils/standardLessonOrder";

const lesson = (title: string, programName?: string, sequenceNumber?: number, subjectId = "s") => ({ title, subjectId, programName, sequenceNumber });
const titles = (list: ReturnType<typeof lesson>[]) => [...list].sort(compareStandardLessons((id) => id)).map((item) => item.title);

describe("compareStandardLessons", () => {
  test("orders 1, 2, 10 inside A, then B, then lessons without a program", () => {
    expect(titles([lesson("cũ"), lesson("B1", "Hệ B", 1), lesson("A10", "Hệ A", 10), lesson("A2", "Hệ A", 2), lesson("A1", "Hệ A", 1)]))
      .toEqual(["A1", "A2", "A10", "B1", "cũ"]);
  });
  test("subject comes first; titles compare numbers naturally", () => {
    expect(titles([lesson("Bài 10"), lesson("Bài 2"), lesson("Z", undefined, undefined, "a")])).toEqual(["Z", "Bài 2", "Bài 10"]);
  });
  test("case and extra spaces do not split a program", () => {
    expect(programKey(" TTH -  Hệ A ")).toBe(programKey("tth - hệ a"));
    expect(titles([lesson("2", "hệ a", 2), lesson("3", "Hệ A", 3), lesson("1", "HỆ  A", 1)])).toEqual(["1", "2", "3"]);
  });
});

test("hasSequenceConflict ignores archived lessons and the lesson itself", () => {
  const existing = [
    { ...lesson("x", "Hệ A", 1), id: "1", approvalStatus: "draft" as const },
    { ...lesson("y", "Hệ A", 2), id: "2", approvalStatus: "archived" as const },
  ];
  expect(hasSequenceConflict(existing, lesson("n", "hệ a", 1))).toBe(true);
  expect(hasSequenceConflict(existing, lesson("n", "hệ a", 1), "1")).toBe(false);
  expect(hasSequenceConflict(existing, lesson("n", "Hệ A", 2))).toBe(false);
  expect(hasSequenceConflict(existing, lesson("n", "Hệ A", 1, "khác"))).toBe(false);
});
