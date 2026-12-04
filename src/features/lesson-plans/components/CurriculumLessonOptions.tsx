import type { StandardLessonDoc } from "@/types/academic";

interface CurriculumLessonOptionsProps {
  lessons: Array<Pick<StandardLessonDoc, "title" | "programName" | "sequenceNumber"> & { id: string }>;
  selectedId: string | null;
}

export function CurriculumLessonOptions({ lessons, selectedId }: CurriculumLessonOptionsProps) {
  return (
    <>
      <option value="">-- Chọn bài học chuẩn --</option>
      {selectedId && !lessons.some((lesson) => lesson.id === selectedId) && (
        <option value={selectedId}>Bài đang gắn không còn ở trạng thái đã duyệt</option>
      )}
      {lessons.map((lesson) => (
        <option key={lesson.id} value={lesson.id}>{`${lesson.programName ? `${lesson.programName} · ${lesson.sequenceNumber} · ` : ""}${lesson.title}`}</option>
      ))}
    </>
  );
}
