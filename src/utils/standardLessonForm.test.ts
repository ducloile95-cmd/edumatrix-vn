import { describe, expect, test } from "vitest";
import { lessonPlanFormSchema } from "@/schemas/lessonPlan";
import { toStandardLessonInput } from "@/utils/standardLessonForm";

const base = {
  title: "Bài 1", subjectId: "s", objectives: {}, preparation: {}, activities: [{ name: "A", durationMinutes: 10 }],
  status: "draft", isStandardLesson: true, durationMinutes: "90", programName: " TTH -  Hệ A ", sequenceNumber: "5",
};
const ok = (extra = {}) => lessonPlanFormSchema.safeParse({ ...base, ...extra }).success;

describe("standard lesson form", () => {
  test("builds only standard lesson fields", () => {
    const input = toStandardLessonInput(lessonPlanFormSchema.parse(base));
    expect(input).toMatchObject({ title: "Bài 1", subjectId: "s", durationMinutes: 90, programName: "TTH - Hệ A", sequenceNumber: 5 });
    for (const key of ["classId", "status", "isStandardLesson", "publicSummary"]) expect(input).not.toHaveProperty(key);
  });
  test("program and STT go together", () => {
    expect(ok({ programName: "", sequenceNumber: "" })).toBe(true);
    for (const extra of [{ programName: "" }, { sequenceNumber: "" }, { sequenceNumber: "0" }, { sequenceNumber: "1.5" }, { sequenceNumber: "1000" }]) expect(ok(extra)).toBe(false);
  });
  test("needs subject, duration and a title of at most 160", () => {
    for (const extra of [{ subjectId: "" }, { durationMinutes: "0" }, { title: "x".repeat(161) }]) expect(ok(extra)).toBe(false);
  });
  test("class plans ignore the standard fields", () => {
    expect(ok({ isStandardLesson: false, classId: "c", durationMinutes: "", subjectId: "" })).toBe(true);
  });
});
