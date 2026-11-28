import { getClass } from "@/services/firestore/classes";
import { getCourseCurriculumItem, listCourseCurriculumItems } from "@/services/firestore/courseCurricula";
import { createLessonPlan, type LessonPlanLinks } from "@/services/firestore/lessonPlans";
import { listSessionsByClass } from "@/services/firestore/sessions";
import { getStandardLesson } from "@/services/firestore/standardLessons";
import { standardLessonToDraft, type SessionCreateLinks } from "@/utils/standardLessonToDraft";
import type { LessonPlanFormValues } from "@/schemas/lessonPlan";
import type { ClassDoc, SessionDoc, StandardLessonDoc } from "@/types/academic";

type Session = SessionDoc & { id: string };
type StandardLesson = StandardLessonDoc & { id: string };

export const SKIP_REASONS = {
  noStandardLesson: "Buổi chưa gắn bài chuẩn",
  notApproved: "Bài chuẩn chưa được duyệt",
  alreadyHasPlan: "Buổi đã có giáo án",
} as const;

export interface GenerationSkip { sessionId: string; sequenceNumber: number | null; reason: string }
export interface GenerationItem { session: Session; values: LessonPlanFormValues; links: LessonPlanLinks }
export interface PreparedGeneration { items: GenerationItem[]; skipped: GenerationSkip[] }

// Lay toan bo buoi cua lop: listSessionsByClass bat buoc khoang thoi gian.
const ALL_TIME_FROM = new Date(2000, 0, 1);
const ALL_TIME_TO = new Date(2100, 0, 1);

function skip(session: Session, reason: string): GenerationSkip {
  return { sessionId: session.id, sequenceNumber: session.sequenceNumber ?? null, reason };
}

export async function prepareLessonPlanGeneration(classId: string): Promise<PreparedGeneration> {
  const klass = await getClass(classId);
  if (!klass) throw new Error("CLASS_NOT_FOUND");

  const sessions = (await listSessionsByClass(classId, ALL_TIME_FROM, ALL_TIME_TO, 200))
    .filter((session) => session.status === "scheduled" && !session.lessonPlanId && !!session.curriculumItemId)
    .sort((a, b) => (a.sequenceNumber ?? 0) - (b.sequenceNumber ?? 0));

  const versions = [...new Set(sessions.map((session) => session.curriculumVersion).filter((value): value is number => typeof value === "number"))];
  const itemGroups = await Promise.all(versions.map((version) => listCourseCurriculumItems(klass.courseId, version)));
  const itemById = new Map(itemGroups.flat().map((item) => [item.id, item]));

  // Moi bai chuan chi doc 1 lan (quota Spark).
  const lessonCache = new Map<string, Promise<StandardLesson | null>>();
  const readLesson = (id: string) => {
    if (!lessonCache.has(id)) lessonCache.set(id, getStandardLesson(id));
    return lessonCache.get(id) as Promise<StandardLesson | null>;
  };

  const prepared: PreparedGeneration = { items: [], skipped: [] };
  for (const session of sessions) {
    const item = itemById.get(session.curriculumItemId as string);
    if (!item?.standardLessonId) {
      prepared.skipped.push(skip(session, SKIP_REASONS.noStandardLesson));
      continue;
    }
    const lesson = await readLesson(item.standardLessonId);
    if (!lesson || lesson.approvalStatus !== "approved") {
      prepared.skipped.push(skip(session, SKIP_REASONS.notApproved));
      continue;
    }
    prepared.items.push({
      session,
      values: standardLessonToDraft(lesson, session, klass),
      links: { sourceStandardLessonId: lesson.id, curriculumItemId: item.id },
    });
  }
  return prepared;
}

export async function runLessonPlanGeneration(
  prepared: PreparedGeneration,
  actorUid: string,
  onProgress?: (done: number, total: number) => void,
): Promise<{ created: number; skipped: GenerationSkip[] }> {
  const skipped = [...prepared.skipped];
  let created = 0;
  const total = prepared.items.length;
  // Chay tuan tu: moi buoi la 1 transaction rieng, loi 1 buoi khong chan buoi khac.
  for (const [index, item] of prepared.items.entries()) {
    try {
      await createLessonPlan(item.values, actorUid, null, item.links);
      created += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      skipped.push(skip(item.session, message === "SESSION_ALREADY_HAS_LESSON_PLAN" ? SKIP_REASONS.alreadyHasPlan : `Lỗi: ${message}`));
    }
    onProgress?.(index + 1, total);
  }
  return { created, skipped };
}

export async function loadSessionDraft(
  session: Session,
  klass: ClassDoc & { id: string },
): Promise<{ values: LessonPlanFormValues; createLinks: SessionCreateLinks; sourceTitle: string } | null> {
  if (!session.curriculumItemId) return null;
  try {
    const item = await getCourseCurriculumItem(session.curriculumItemId);
    if (!item?.standardLessonId) return null;
    const lesson = await getStandardLesson(item.standardLessonId);
    if (!lesson || lesson.approvalStatus !== "approved") return null;
    return {
      values: standardLessonToDraft(lesson, session, klass),
      createLinks: { sessionId: session.id, links: { sourceStandardLessonId: lesson.id, curriculumItemId: item.id } },
      sourceTitle: lesson.title,
    };
  } catch {
    // Dien san la tien ich; doc loi thi mo form trong nhu cu.
    return null;
  }
}

export function summarizeSkipped(skipped: GenerationSkip[]): string {
  const counts = new Map<string, number>();
  skipped.forEach((item) => counts.set(item.reason, (counts.get(item.reason) ?? 0) + 1));
  return [...counts.entries()].map(([reason, count]) => `${count} buổi: ${reason}`).join("; ");
}
