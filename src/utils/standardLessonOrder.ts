import type { StandardLessonDoc } from "@/types/academic";

type Ordered = Pick<StandardLessonDoc, "title" | "subjectId" | "programName" | "sequenceNumber">;
const compareText = (a: string, b: string) => a.localeCompare(b, "vi", { numeric: true });

export function programKey(name?: string): string {
  return (name ?? "").normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
}

/** Mon -> bo (khong bo dung sau) -> STT (khong STT dung sau) -> ten. */
export function compareStandardLessons(subjectName: (id: string) => string) {
  return (a: Ordered, b: Ordered): number => {
    const programA = programKey(a.programName);
    const programB = programKey(b.programName);
    return compareText(subjectName(a.subjectId), subjectName(b.subjectId))
      || Number(!programA) - Number(!programB)
      || compareText(programA, programB)
      || (a.sequenceNumber ?? 1000) - (b.sequenceNumber ?? 1000)
      || compareText(a.title, b.title);
  };
}

export function hasSequenceConflict(
  lessons: Array<Pick<StandardLessonDoc, "subjectId" | "programName" | "sequenceNumber" | "approvalStatus"> & { id: string }>,
  candidate: Pick<StandardLessonDoc, "subjectId" | "programName" | "sequenceNumber">,
  ignoreId?: string,
): boolean {
  return !!candidate.programName && lessons.some((lesson) => lesson.id !== ignoreId && lesson.approvalStatus !== "archived"
    && lesson.subjectId === candidate.subjectId && lesson.sequenceNumber === candidate.sequenceNumber
    && programKey(lesson.programName) === programKey(candidate.programName));
}
