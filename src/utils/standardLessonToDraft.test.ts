import { describe, expect, test } from "vitest";
import { pickCreateLinks, standardLessonToDraft } from "@/utils/standardLessonToDraft";
import type { SessionDoc, StandardLessonDoc } from "@/types/academic";

const lesson = {
  id: "std-1",
  title: "Phân số",
  subjectId: "toan",
  durationMinutes: 90,
  objectives: { knowledge: "Hiểu phân số", skills: "So sánh", attitude: "Chăm chỉ" },
  preparation: { teacher: "Bảng phụ", student: "Vở" },
  activities: [{ name: "Khởi động", durationMinutes: 10, content: "Trò chơi", expectedOutcome: "Hứng thú" }],
  homework: "Bài 1-3",
  approvalStatus: "approved",
  revision: 3,
} as unknown as StandardLessonDoc & { id: string };

const session = { id: "sess-1", classId: "class-1" } as unknown as SessionDoc & { id: string };

describe("standardLessonToDraft", () => {
  test("copies teaching content and links to the session as a draft", () => {
    const draft = standardLessonToDraft(lesson, session, { courseId: "course-1", subjectIds: ["toan"] });
    expect(draft).toMatchObject({
      title: "Phân số",
      classId: "class-1",
      courseId: "course-1",
      subjectId: "toan",
      sessionId: "sess-1",
      objectives: lesson.objectives,
      preparation: lesson.preparation,
      activities: lesson.activities,
      homework: "Bài 1-3",
      status: "draft",
      isStandardLesson: false,
      attachmentUrl: null,
    });
    expect(draft).not.toHaveProperty("approvalStatus");
    expect(draft).not.toHaveProperty("revision");
  });

  test("does not share activity objects with the source lesson", () => {
    const draft = standardLessonToDraft(lesson, session, { courseId: "course-1", subjectIds: ["toan"] });
    expect(draft.activities[0]).not.toBe(lesson.activities[0]);
  });

  test("drops subjectId when the class does not teach that subject (rules would reject it)", () => {
    const draft = standardLessonToDraft(lesson, session, { courseId: "course-1", subjectIds: ["van"] });
    expect(draft.subjectId).toBeNull();
  });
});

describe("pickCreateLinks", () => {
  const createLinks = { sessionId: "sess-1", links: { sourceStandardLessonId: "std-1", curriculumItemId: "item-1" } };

  test("returns links when the plan is saved for the prefilled session", () => {
    expect(pickCreateLinks(createLinks, "sess-1")).toEqual(createLinks.links);
  });

  test("drops links when the teacher switched to another session", () => {
    expect(pickCreateLinks(createLinks, "sess-2")).toBeUndefined();
    expect(pickCreateLinks(createLinks, null)).toBeUndefined();
  });

  test("returns undefined without prefill", () => {
    expect(pickCreateLinks(null, "sess-1")).toBeUndefined();
  });
});
