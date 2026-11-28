import { beforeEach, describe, expect, test, vi } from "vitest";

const { createLessonPlan, getClass, getCourseCurriculumItem, getStandardLesson, listCourseCurriculumItems, listSessionsByClass } = vi.hoisted(() => ({
  createLessonPlan: vi.fn(),
  getClass: vi.fn(),
  getCourseCurriculumItem: vi.fn(),
  getStandardLesson: vi.fn(),
  listCourseCurriculumItems: vi.fn(),
  listSessionsByClass: vi.fn(),
}));

vi.mock("@/services/firestore/lessonPlans", () => ({ createLessonPlan }));
vi.mock("@/services/firestore/classes", () => ({ getClass }));
vi.mock("@/services/firestore/sessions", () => ({ listSessionsByClass }));
vi.mock("@/services/firestore/courseCurricula", () => ({ getCourseCurriculumItem, listCourseCurriculumItems }));
vi.mock("@/services/firestore/standardLessons", () => ({ getStandardLesson }));

import {
  SKIP_REASONS,
  loadSessionDraft,
  prepareLessonPlanGeneration,
  runLessonPlanGeneration,
  summarizeSkipped,
} from "@/services/firestore/lessonPlanGeneration";

const klass = { id: "class-1", courseId: "course-1", subjectIds: ["toan"] };

function session(id: string, sequenceNumber: number, extra: Record<string, unknown> = {}) {
  return {
    id,
    classId: "class-1",
    status: "scheduled",
    sequenceNumber,
    curriculumVersion: 1,
    curriculumItemId: `item-${sequenceNumber}`,
    lessonPlanId: null,
    ...extra,
  };
}

function lesson(id: string, approvalStatus = "approved") {
  return {
    id,
    title: `Bài ${id}`,
    subjectId: "toan",
    durationMinutes: 90,
    objectives: { knowledge: "", skills: "", attitude: "" },
    preparation: { teacher: "", student: "" },
    activities: [{ name: "Khởi động", durationMinutes: 10, content: "", expectedOutcome: "" }],
    homework: "",
    approvalStatus,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  getClass.mockResolvedValue(klass);
});

describe("prepareLessonPlanGeneration", () => {
  test("keeps only scheduled sessions without a plan, in sequence order", async () => {
    listSessionsByClass.mockResolvedValue([
      session("s2", 2),
      session("s1", 1),
      session("s3", 3, { lessonPlanId: "plan-x" }),
      session("s4", 4, { status: "cancelled" }),
      session("s5", 5, { curriculumItemId: null }),
    ]);
    listCourseCurriculumItems.mockResolvedValue([
      { id: "item-1", standardLessonId: "std-a" },
      { id: "item-2", standardLessonId: "std-a" },
    ]);
    getStandardLesson.mockResolvedValue(lesson("std-a"));

    const prepared = await prepareLessonPlanGeneration("class-1");

    expect(prepared.items.map((item) => item.session.id)).toEqual(["s1", "s2"]);
    expect(prepared.items[0].values.status).toBe("draft");
    expect(prepared.items[0].links).toEqual({ sourceStandardLessonId: "std-a", curriculumItemId: "item-1" });
    expect(listCourseCurriculumItems).toHaveBeenCalledTimes(1);
    expect(listCourseCurriculumItems).toHaveBeenCalledWith("course-1", 1);
  });

  test("reads each standard lesson only once", async () => {
    listSessionsByClass.mockResolvedValue([session("s1", 1), session("s2", 2), session("s3", 3)]);
    listCourseCurriculumItems.mockResolvedValue([
      { id: "item-1", standardLessonId: "std-a" },
      { id: "item-2", standardLessonId: "std-a" },
      { id: "item-3", standardLessonId: "std-b" },
    ]);
    getStandardLesson.mockImplementation(async (id: string) => lesson(id));

    await prepareLessonPlanGeneration("class-1");

    expect(getStandardLesson).toHaveBeenCalledTimes(2);
  });

  test("skips items without a standard lesson or with an unapproved one", async () => {
    listSessionsByClass.mockResolvedValue([session("s1", 1), session("s2", 2), session("s3", 3)]);
    listCourseCurriculumItems.mockResolvedValue([
      { id: "item-1", standardLessonId: null },
      { id: "item-2", standardLessonId: "std-draft" },
      { id: "item-3", standardLessonId: "std-missing" },
    ]);
    getStandardLesson.mockImplementation(async (id: string) => (id === "std-draft" ? lesson(id, "pending") : null));

    const prepared = await prepareLessonPlanGeneration("class-1");

    expect(prepared.items).toEqual([]);
    expect(prepared.skipped).toEqual([
      { sessionId: "s1", sequenceNumber: 1, reason: SKIP_REASONS.noStandardLesson },
      { sessionId: "s2", sequenceNumber: 2, reason: SKIP_REASONS.notApproved },
      { sessionId: "s3", sequenceNumber: 3, reason: SKIP_REASONS.notApproved },
    ]);
  });

  test("throws when the class does not exist", async () => {
    getClass.mockResolvedValue(null);
    await expect(prepareLessonPlanGeneration("missing")).rejects.toThrow("CLASS_NOT_FOUND");
  });
});

describe("runLessonPlanGeneration", () => {
  const item = (id: string, sequenceNumber: number) => ({
    session: session(id, sequenceNumber),
    values: { title: id } as never,
    links: { sourceStandardLessonId: "std-a", curriculumItemId: `item-${sequenceNumber}` },
  });

  test("creates each draft with links and reports progress", async () => {
    createLessonPlan.mockResolvedValue("plan");
    const onProgress = vi.fn();

    const result = await runLessonPlanGeneration({ items: [item("s1", 1), item("s2", 2)], skipped: [] } as never, "teacher-1", onProgress);

    expect(result.created).toBe(2);
    expect(createLessonPlan).toHaveBeenCalledWith({ title: "s1" }, "teacher-1", null, { sourceStandardLessonId: "std-a", curriculumItemId: "item-1" });
    expect(onProgress).toHaveBeenLastCalledWith(2, 2);
  });

  test("keeps going when one session fails and merges prepare-time skips", async () => {
    createLessonPlan
      .mockRejectedValueOnce(new Error("SESSION_ALREADY_HAS_LESSON_PLAN"))
      .mockRejectedValueOnce(new Error("permission-denied"))
      .mockResolvedValueOnce("plan");
    const earlier = { sessionId: "s0", sequenceNumber: 0, reason: SKIP_REASONS.notApproved };

    const result = await runLessonPlanGeneration(
      { items: [item("s1", 1), item("s2", 2), item("s3", 3)], skipped: [earlier] } as never,
      "teacher-1",
    );

    expect(result.created).toBe(1);
    expect(result.skipped).toEqual([
      earlier,
      { sessionId: "s1", sequenceNumber: 1, reason: SKIP_REASONS.alreadyHasPlan },
      { sessionId: "s2", sequenceNumber: 2, reason: "Lỗi: permission-denied" },
    ]);
  });
});

describe("loadSessionDraft", () => {
  test("returns prefill values from the approved standard lesson", async () => {
    getCourseCurriculumItem.mockResolvedValue({ id: "item-1", standardLessonId: "std-a" });
    getStandardLesson.mockResolvedValue(lesson("std-a"));

    const draft = await loadSessionDraft(session("s1", 1) as never, klass as never);

    expect(draft?.sourceTitle).toBe("Bài std-a");
    expect(draft?.values.sessionId).toBe("s1");
    expect(draft?.createLinks).toEqual({ sessionId: "s1", links: { sourceStandardLessonId: "std-a", curriculumItemId: "item-1" } });
  });

  test("returns null for unapproved lessons, missing links, or read errors", async () => {
    getCourseCurriculumItem.mockResolvedValue({ id: "item-1", standardLessonId: "std-a" });
    getStandardLesson.mockResolvedValue(lesson("std-a", "draft"));
    expect(await loadSessionDraft(session("s1", 1) as never, klass as never)).toBeNull();

    expect(await loadSessionDraft(session("s1", 1, { curriculumItemId: null }) as never, klass as never)).toBeNull();

    getCourseCurriculumItem.mockRejectedValue(new Error("offline"));
    expect(await loadSessionDraft(session("s1", 1) as never, klass as never)).toBeNull();
  });
});

describe("summarizeSkipped", () => {
  test("groups skipped sessions by reason", () => {
    expect(summarizeSkipped([
      { sessionId: "a", sequenceNumber: 1, reason: SKIP_REASONS.notApproved },
      { sessionId: "b", sequenceNumber: 2, reason: SKIP_REASONS.notApproved },
      { sessionId: "c", sequenceNumber: 3, reason: SKIP_REASONS.alreadyHasPlan },
    ])).toBe("2 buổi: Bài chuẩn chưa được duyệt; 1 buổi: Buổi đã có giáo án");
    expect(summarizeSkipped([])).toBe("");
  });
});
