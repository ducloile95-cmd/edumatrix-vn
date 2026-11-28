import type { LessonPlanFormValues } from "@/schemas/lessonPlan";
import type { LessonPlanLinks } from "@/services/firestore/lessonPlans";
import type { ClassDoc, SessionDoc, StandardLessonDoc } from "@/types/academic";

export interface SessionCreateLinks {
  sessionId: string;
  links: LessonPlanLinks;
}

export function standardLessonToDraft(
  lesson: StandardLessonDoc & { id: string },
  session: SessionDoc & { id: string },
  klass: Pick<ClassDoc, "courseId" | "subjectIds">,
): LessonPlanFormValues {
  return {
    title: lesson.title,
    classId: session.classId,
    courseId: klass.courseId || null,
    // Rules lessonPlanLinksBelongTogether chi chap nhan mon thuoc lop.
    subjectId: klass.subjectIds.includes(lesson.subjectId) ? lesson.subjectId : null,
    sessionId: session.id,
    objectives: { ...lesson.objectives },
    preparation: { ...lesson.preparation },
    activities: lesson.activities.map((activity) => ({ ...activity })),
    homework: lesson.homework,
    notesAfterTeaching: "",
    attachmentUrl: null,
    attachmentLabel: "",
    publicSummary: "",
    status: "draft",
    isStandardLesson: false,
  };
}

/** Lien ket chi dung khi luu dung buoi da dien san; doi buoi thi bo lien ket cu. */
export function pickCreateLinks(
  createLinks: SessionCreateLinks | null | undefined,
  submittedSessionId: string | null,
): LessonPlanLinks | undefined {
  if (!createLinks || createLinks.sessionId !== submittedSessionId) return undefined;
  return createLinks.links;
}
