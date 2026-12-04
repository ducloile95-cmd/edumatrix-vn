import { MAX_IMPORT_LESSONS } from "@/constants/standardLessonImport";
import type { StandardLessonDoc, StandardLessonInput, SubjectDoc } from "@/types/academic";
import { compareStandardLessons, hasSequenceConflict, programKey } from "@/utils/standardLessonOrder";
import type { SheetCell } from "@/utils/readXlsxSheet";

export { MAX_IMPORT_LESSONS };
export type { SheetCell };
export interface ImportIssue { row: number; message: string }
export interface StandardLessonImportResult {
  lessons: Array<{ row: number; subjectCode: string; input: StandardLessonInput }>;
  errors: ImportIssue[];
  warnings: ImportIssue[];
  duplicates: Array<{ row: number; title: string }>;
}

const COLUMNS = {
  lessonNo: "STT bài",
  subjectCode: "Mã môn",
  programName: "Bộ giáo án",
  title: "Tên bài",
  duration: "Thời lượng (phút)",
  knowledge: "Mục tiêu kiến thức",
  skills: "Mục tiêu kỹ năng",
  attitude: "Mục tiêu thái độ",
  teacherPrep: "Chuẩn bị GV",
  studentPrep: "Chuẩn bị HS",
  homework: "Bài tập về nhà",
  activityName: "Tên hoạt động",
  activityMinutes: "Phút hoạt động",
  activityContent: "Nội dung",
  activityOutcome: "Kết quả mong đợi",
} as const;
type ColumnKey = keyof typeof COLUMNS;

export const TEMPLATE_HEADERS: string[] = Object.values(COLUMNS);
const REQUIRED: ColumnKey[] = ["lessonNo", "subjectCode", "title", "duration", "activityName"];

function normalize(value: string): string {
  return value.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
}

function text(cell: SheetCell): string {
  if (cell === null || cell === undefined) return "";
  if (cell instanceof Date) return cell.toISOString().slice(0, 10);
  return String(cell).trim();
}

/** null = khong phai so nguyen. */
function integer(cell: SheetCell): number | null {
  const raw = text(cell);
  if (raw === "") return null;
  const value = Number(raw);
  return Number.isInteger(value) ? value : null;
}

interface LessonGroup {
  row: number;
  lessonNo: string;
  subjectKey: string;
  program: string;
  cells: SheetCell[];
  activities: StandardLessonInput["activities"];
  errors: ImportIssue[];
}

export function parseStandardLessonRows(
  rows: SheetCell[][],
  subjects: Array<Pick<SubjectDoc, "code" | "status"> & { id: string }>,
  existing: Array<Pick<StandardLessonDoc, "title" | "subjectId" | "programName" | "sequenceNumber"> & { approvalStatus?: StandardLessonDoc["approvalStatus"] }>,
): StandardLessonImportResult {
  const result: StandardLessonImportResult = { lessons: [], errors: [], warnings: [], duplicates: [] };
  if (rows.length === 0) {
    result.errors.push({ row: 0, message: "File không có dữ liệu" });
    return result;
  }

  const headerIndex = new Map(rows[0].map((cell, index) => [normalize(text(cell)), index]));
  const columnIndex = Object.fromEntries(
    (Object.keys(COLUMNS) as ColumnKey[]).map((key) => [key, headerIndex.get(normalize(COLUMNS[key])) ?? -1]),
  ) as Record<ColumnKey, number>;
  const missing = REQUIRED.filter((key) => columnIndex[key] < 0).map((key) => COLUMNS[key]);
  if (missing.length > 0) {
    result.errors.push({ row: 0, message: `Thiếu cột bắt buộc: ${missing.join(", ")}` });
    return result;
  }
  const cellOf = (cells: SheetCell[], key: ColumnKey) => (columnIndex[key] < 0 ? null : cells[columnIndex[key]]);

  // Gom dong: dong co "STT bai" mo bai moi, cac dong sau la hoat dong cua bai do.
  const groups: LessonGroup[] = [];
  const seenLessonNos = new Set<string>();
  let current = null as LessonGroup | null;
  for (const [index, cells] of rows.slice(1).entries()) {
    const rowNumber = index + 2;
    if (cells.every((cell) => text(cell) === "")) continue;
    const lessonNo = text(cellOf(cells, "lessonNo"));
    const subjectKey = normalize(text(cellOf(cells, "subjectCode")));
    const program = text(cellOf(cells, "programName")).normalize("NFC").replace(/\s+/g, " ");
    // Dong keo xuong: cung STT, mon va bo trong hoac giong -> van la bai dang xet.
    const sameLesson = current !== null && lessonNo === current.lessonNo && (!subjectKey || subjectKey === current.subjectKey)
      && (!program || programKey(program) === programKey(current.program));
    if (lessonNo && !sameLesson) {
      current = { row: rowNumber, lessonNo, subjectKey, program, cells, activities: [], errors: [] };
      const numberKey = `${subjectKey}::${programKey(program)}::${integer(lessonNo) ?? lessonNo}`;
      if (seenLessonNos.has(numberKey)) current.errors.push({ row: rowNumber, message: `Dòng ${rowNumber}: STT bài "${lessonNo}" bị trùng` });
      seenLessonNos.add(numberKey);
      groups.push(current);
    }
    if (!current) {
      result.errors.push({ row: rowNumber, message: `Dòng ${rowNumber}: có hoạt động nhưng chưa có STT bài ở dòng trên` });
      continue;
    }
    const name = text(cellOf(cells, "activityName"));
    const minutesCell = cellOf(cells, "activityMinutes");
    const minutes = text(minutesCell) === "" ? 0 : integer(minutesCell);
    if (!name) current.errors.push({ row: rowNumber, message: `Dòng ${rowNumber}: thiếu tên hoạt động` });
    if (minutes === null || minutes < 0) current.errors.push({ row: rowNumber, message: `Dòng ${rowNumber}: phút hoạt động phải là số nguyên không âm` });
    current.activities.push({
      name,
      durationMinutes: minutes ?? 0,
      content: text(cellOf(cells, "activityContent")),
      expectedOutcome: text(cellOf(cells, "activityOutcome")),
    });
  }

  if (groups.length > MAX_IMPORT_LESSONS) {
    return {
      ...result,
      errors: [{ row: 0, message: `File có ${groups.length} bài, vượt giới hạn ${MAX_IMPORT_LESSONS} bài mỗi lần nhập` }],
    };
  }
  if (groups.length === 0 && result.errors.length === 0) {
    result.errors.push({ row: 0, message: "File không có bài nào" });
    return result;
  }

  const subjectByCode = new Map(subjects.filter((subject) => subject.status === "active").map((subject) => [normalize(subject.code), subject.id]));
  const seenKeys = new Set(existing.map((lesson) => `${lesson.subjectId}::${normalize(lesson.title)}`));

  const existingForSequence = existing.map((lesson, index) => ({ ...lesson, id: String(index), approvalStatus: lesson.approvalStatus ?? ("draft" as const) }));

  for (const group of groups) {
    const { row, cells } = group;
    const subjectCode = text(cellOf(cells, "subjectCode"));
    const subjectId = subjectByCode.get(normalize(subjectCode));
    const title = text(cellOf(cells, "title"));
    const duration = integer(cellOf(cells, "duration"));
    const homework = text(cellOf(cells, "homework"));
    const errors = [...group.errors];
    const { program } = group;
    const sequenceNumber = integer(group.lessonNo);
    if (program.length > 80) errors.push({ row, message: `Dòng ${row}: bộ giáo án tối đa 80 ký tự` });
    if (program && (sequenceNumber === null || sequenceNumber < 1 || sequenceNumber > 999)) {
      errors.push({ row, message: `Dòng ${row}: STT bài phải là số nguyên từ 1 đến 999` });
    }
    if (!subjectId) errors.unshift({ row, message: `Dòng ${row}: mã môn "${subjectCode}" không tồn tại hoặc đã lưu trữ` });
    if (title.length < 1 || title.length > 160) errors.push({ row, message: `Dòng ${row}: tên bài phải từ 1 đến 160 ký tự` });
    if (duration === null || duration < 1 || duration > 600) errors.push({ row, message: `Dòng ${row}: thời lượng phải là số nguyên từ 1 đến 600` });
    if (homework.length > 10000) errors.push({ row, message: `Dòng ${row}: bài tập về nhà vượt 10.000 ký tự` });
    if (errors.length > 0 || !subjectId || duration === null) {
      result.errors.push(...errors);
      continue;
    }

    const key = `${subjectId}::${normalize(title)}`;
    if (seenKeys.has(key)) {
      result.duplicates.push({ row, title });
      continue;
    }
    seenKeys.add(key);

    const programFields = program && sequenceNumber !== null ? { programName: program, sequenceNumber } : {};
    if (hasSequenceConflict(existingForSequence, { subjectId, ...programFields })) {
      result.errors.push({ row, message: `Dòng ${row}: STT ${sequenceNumber} của bộ "${program}" đã có trong thư viện` });
      continue;
    }

    const totalMinutes = group.activities.reduce((sum, activity) => sum + activity.durationMinutes, 0);
    if (totalMinutes !== duration) {
      result.warnings.push({ row, message: `Dòng ${row}: tổng phút hoạt động (${totalMinutes}) khác thời lượng bài (${duration})` });
    }
    result.lessons.push({
      row,
      subjectCode,
      input: {
        title,
        subjectId,
        ...programFields,
        durationMinutes: duration,
        objectives: {
          knowledge: text(cellOf(cells, "knowledge")),
          skills: text(cellOf(cells, "skills")),
          attitude: text(cellOf(cells, "attitude")),
        },
        preparation: {
          teacher: text(cellOf(cells, "teacherPrep")),
          student: text(cellOf(cells, "studentPrep")),
        },
        activities: group.activities,
        homework,
      },
    });
  }
  const codeById = new Map(subjects.map((subject) => [subject.id, subject.code]));
  const compare = compareStandardLessons((id) => codeById.get(id) ?? id);
  result.lessons.sort((a, b) => compare(a.input, b.input));
  return result;
}
