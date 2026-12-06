import type { LessonPlanFormValues } from "@/schemas/lessonPlan";
import type { StandardLessonInput } from "@/types/academic";

export function toStandardLessonInput(values: LessonPlanFormValues): StandardLessonInput {
  const programName = (values.programName ?? "").normalize("NFC").trim().replace(/\s+/g, " ");
  return {
    title: values.title,
    subjectId: values.subjectId ?? "",
    durationMinutes: Number(values.durationMinutes),
    objectives: values.objectives,
    preparation: values.preparation,
    activities: values.activities,
    homework: values.homework,
    ...(programName ? { programName, sequenceNumber: Number(values.sequenceNumber) } : {}),
  };
}
