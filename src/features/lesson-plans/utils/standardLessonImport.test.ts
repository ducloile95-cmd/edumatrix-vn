import { describe, expect, test } from "vitest";
import { MAX_IMPORT_LESSONS, TEMPLATE_HEADERS, parseStandardLessonRows, type SheetCell } from "@/features/lesson-plans/utils/standardLessonImport";

const subjects = [
  { id: "toan", code: "TOAN", status: "active" as const },
  { id: "ly", code: "101", status: "active" as const },
  { id: "cu", code: "CU", status: "archived" as const },
];

/** Tao 1 dong theo TEMPLATE_HEADERS tu object { tieu de: gia tri }. */
function row(values: Record<string, SheetCell>): SheetCell[] {
  return TEMPLATE_HEADERS.map((header) => values[header] ?? null);
}

const lessonRow = (extra: Record<string, SheetCell> = {}) => row({
  "STT bài": 1,
  "Mã môn": "TOAN",
  "Tên bài": "Phân số",
  "Thời lượng (phút)": 60,
  "Mục tiêu kiến thức": "Hiểu phân số",
  "Bài tập về nhà": "Bài 1-3",
  "Tên hoạt động": "Khởi động",
  "Phút hoạt động": 10,
  "Nội dung": "Trò chơi",
  ...extra,
});
const activityRow = (name: SheetCell, minutes: SheetCell = 50) => row({ "Tên hoạt động": name, "Phút hoạt động": minutes });

describe("parseStandardLessonRows", () => {
  test("groups follow-up activity rows under the lesson above", () => {
    const result = parseStandardLessonRows([TEMPLATE_HEADERS, lessonRow(), activityRow("Bài mới")], subjects, []);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.lessons).toHaveLength(1);
    expect(result.lessons[0]).toMatchObject({
      row: 2,
      subjectCode: "TOAN",
      input: {
        title: "Phân số",
        subjectId: "toan",
        durationMinutes: 60,
        objectives: { knowledge: "Hiểu phân số", skills: "", attitude: "" },
        preparation: { teacher: "", student: "" },
        homework: "Bài 1-3",
        activities: [
          { name: "Khởi động", durationMinutes: 10, content: "Trò chơi", expectedOutcome: "" },
          { name: "Bài mới", durationMinutes: 50, content: "", expectedOutcome: "" },
        ],
      },
    });
  });

  test("recognises headers regardless of case, extra spaces and Unicode normalization", () => {
    const messyHeaders = TEMPLATE_HEADERS.map((header) => `  ${header.toUpperCase().normalize("NFD")} `);
    const result = parseStandardLessonRows([messyHeaders, lessonRow(), activityRow("Bài mới")], subjects, []);
    expect(result.errors).toEqual([]);
    expect(result.lessons).toHaveLength(1);
  });

  test("accepts numeric and date-typed cells without crashing", () => {
    const result = parseStandardLessonRows(
      [TEMPLATE_HEADERS, lessonRow({ "Mã môn": 101, "Nội dung": new Date("2026-01-02T00:00:00Z") }), activityRow("Bài mới")],
      subjects,
      [],
    );
    expect(result.errors).toEqual([]);
    expect(result.lessons[0].input.subjectId).toBe("ly");
    expect(typeof result.lessons[0].input.activities[0].content).toBe("string");
  });

  test("reports missing required columns once for the whole file", () => {
    const headers = TEMPLATE_HEADERS.filter((header) => header !== "Mã môn" && header !== "Tên bài");
    const result = parseStandardLessonRows([headers], subjects, []);
    expect(result.lessons).toEqual([]);
    expect(result.errors).toEqual([{ row: 0, message: "Thiếu cột bắt buộc: Mã môn, Tên bài" }]);
  });

  test("reports an empty file", () => {
    expect(parseStandardLessonRows([], subjects, []).errors).toEqual([{ row: 0, message: "File không có dữ liệu" }]);
    expect(parseStandardLessonRows([TEMPLATE_HEADERS], subjects, []).errors).toEqual([{ row: 0, message: "File không có bài nào" }]);
  });

  test("rejects unknown or archived subjects, bad title and bad duration", () => {
    const result = parseStandardLessonRows([
      TEMPLATE_HEADERS,
      lessonRow({ "STT bài": 1, "Mã môn": "HOA" }),
      lessonRow({ "STT bài": 2, "Mã môn": "CU" }),
      lessonRow({ "STT bài": 3, "Tên bài": "" }),
      lessonRow({ "STT bài": 4, "Thời lượng (phút)": 0 }),
      lessonRow({ "STT bài": 5, "Thời lượng (phút)": 45.5 }),
      lessonRow({ "STT bài": 6, "Tên bài": "x".repeat(161) }),
    ], subjects, []);
    expect(result.lessons).toEqual([]);
    expect(result.errors.map((error) => error.row)).toEqual([2, 3, 4, 5, 6, 7]);
    expect(result.errors[0].message).toBe("Dòng 2: mã môn \"HOA\" không tồn tại hoặc đã lưu trữ");
    expect(result.errors[3].message).toBe("Dòng 5: thời lượng phải là số nguyên từ 1 đến 600");
  });

  test("rejects an activity row before the first lesson, missing activity names and bad minutes", () => {
    const result = parseStandardLessonRows([
      TEMPLATE_HEADERS,
      activityRow("Mồ côi"),
      lessonRow(),
      activityRow(""),
      activityRow("Âm", -5),
    ], subjects, []);
    expect(result.lessons).toEqual([]);
    expect(result.errors).toEqual([
      { row: 2, message: "Dòng 2: có hoạt động nhưng chưa có STT bài ở dòng trên" },
      { row: 4, message: "Dòng 4: thiếu tên hoạt động" },
      { row: 5, message: "Dòng 5: phút hoạt động phải là số nguyên không âm" },
    ]);
  });

  test("treats the same lesson number filled down on activity rows as one lesson", () => {
    const result = parseStandardLessonRows([
      TEMPLATE_HEADERS,
      lessonRow(),
      row({ "STT bài": 1, "Mã môn": "TOAN", "Tên bài": "Phân số", "Tên hoạt động": "Bài mới", "Phút hoạt động": 50 }),
    ], subjects, []);
    expect(result.errors).toEqual([]);
    expect(result.lessons).toHaveLength(1);
    expect(result.lessons[0].input.activities.map((activity) => activity.name)).toEqual(["Khởi động", "Bài mới"]);
  });

  test("rejects a lesson number repeated after another lesson", () => {
    const result = parseStandardLessonRows([
      TEMPLATE_HEADERS,
      lessonRow(),
      lessonRow({ "STT bài": 2, "Tên bài": "Hình học" }),
      lessonRow({ "Tên bài": "Khác" }),
    ], subjects, []);
    expect(result.lessons).toHaveLength(2);
    expect(result.errors).toEqual([{ row: 4, message: "Dòng 4: STT bài \"1\" bị trùng" }]);
  });

  test("skips duplicates of the library and of earlier lessons in the file", () => {
    const result = parseStandardLessonRows([
      TEMPLATE_HEADERS,
      lessonRow({ "STT bài": 1, "Tên bài": "Phân Số" }),
      lessonRow({ "STT bài": 2, "Tên bài": "Hình học" }),
      lessonRow({ "STT bài": 3, "Tên bài": "hình học" }),
    ], subjects, [{ title: "phân số", subjectId: "toan" }]);
    expect(result.lessons.map((lesson) => lesson.input.title)).toEqual(["Hình học"]);
    expect(result.duplicates).toEqual([{ row: 2, title: "Phân Số" }, { row: 4, title: "hình học" }]);
  });

  test("warns but keeps the lesson when activity minutes differ from the duration", () => {
    const result = parseStandardLessonRows([TEMPLATE_HEADERS, lessonRow({ "Thời lượng (phút)": 90 })], subjects, []);
    expect(result.lessons).toHaveLength(1);
    expect(result.warnings).toEqual([{ row: 2, message: "Dòng 2: tổng phút hoạt động (10) khác thời lượng bài (90)" }]);
  });

  test("ignores fully empty rows and treats empty activity minutes as 0", () => {
    const result = parseStandardLessonRows([TEMPLATE_HEADERS, lessonRow({ "Phút hoạt động": null, "Thời lượng (phút)": 1 }), row({}), activityRow("Tiếp", null)], subjects, []);
    expect(result.errors).toEqual([]);
    expect(result.lessons[0].input.activities.map((activity) => activity.durationMinutes)).toEqual([0, 0]);
  });

  test(`refuses files with more than ${MAX_IMPORT_LESSONS} lessons`, () => {
    const rows: SheetCell[][] = [TEMPLATE_HEADERS];
    for (let index = 1; index <= MAX_IMPORT_LESSONS + 1; index += 1) rows.push(lessonRow({ "STT bài": index, "Tên bài": `Bài ${index}` }));
    const result = parseStandardLessonRows(rows, subjects, []);
    expect(result.lessons).toEqual([]);
    expect(result.errors).toEqual([{ row: 0, message: `File có ${MAX_IMPORT_LESSONS + 1} bài, vượt giới hạn ${MAX_IMPORT_LESSONS} bài mỗi lần nhập` }]);
  });

  test("stores program and sequence, sorted, with the same STT allowed in two programs", () => {
    const named = (program: string, no: number, title: string) => lessonRow({ "Bộ giáo án": program, "STT bài": no, "Tên bài": title });
    const result = parseStandardLessonRows([TEMPLATE_HEADERS, named("Hệ B", 1, "B1"), named("Hệ A", 10, "A10"), named("Hệ A", 2, "A2")], subjects, []);
    expect(result.errors).toEqual([]);
    expect(result.lessons.map((item) => [item.input.title, item.input.programName, item.input.sequenceNumber]))
      .toEqual([["A2", "Hệ A", 2], ["A10", "Hệ A", 10], ["B1", "Hệ B", 1]]);
  });

  test("rejects a repeated STT even when the program name differs only by case", () => {
    const result = parseStandardLessonRows([TEMPLATE_HEADERS, lessonRow({ "Bộ giáo án": "Hệ A" }),
      lessonRow({ "Bộ giáo án": "Hệ A", "STT bài": 2, "Tên bài": "Hai" }), lessonRow({ "Bộ giáo án": "hệ  a", "Tên bài": "Khác" })], subjects, []);
    expect(result.errors.map((error) => error.row)).toEqual([4]);
  });

  test("a blank program on fill-down rows stays in the same lesson", () => {
    const result = parseStandardLessonRows([TEMPLATE_HEADERS, lessonRow({ "Bộ giáo án": "Hệ A" }),
      row({ "STT bài": 1, "Tên hoạt động": "Bài mới", "Phút hoạt động": 50 })], subjects, []);
    expect(result.lessons).toHaveLength(1);
    expect(result.lessons[0].input.activities).toHaveLength(2);
  });

  test("STT must be 1-999 only when a program is given", () => {
    const parse = (program: SheetCell, no: SheetCell) => parseStandardLessonRows([TEMPLATE_HEADERS, lessonRow({ "Bộ giáo án": program, "STT bài": no })], subjects, []);
    expect(parse("Hệ A", 0).errors).toHaveLength(1);
    expect(parse("Hệ A", "1a").errors).toHaveLength(1);
    expect(parse("x".repeat(81), 1).errors).toHaveLength(1);
    expect(parse(null, "1a").lessons[0].input).not.toHaveProperty("sequenceNumber");
  });

  test("re-importing is a duplicate; a new title on a used STT is an error; an archived STT is free", () => {
    const existing = { title: "Phân số", subjectId: "toan", programName: "Hệ A", sequenceNumber: 1 };
    const parse = (title: string, approvalStatus: "approved" | "archived") =>
      parseStandardLessonRows([TEMPLATE_HEADERS, lessonRow({ "Bộ giáo án": "Hệ A", "Tên bài": title })], subjects, [{ ...existing, approvalStatus }]);
    expect(parse("Phân số", "approved")).toMatchObject({ errors: [], duplicates: [{ row: 2 }] });
    expect(parse("Tên mới", "approved").errors).toHaveLength(1);
    expect(parse("Tên mới", "archived").lessons).toHaveLength(1);
  });

  test("a file without the program column still works", () => {
    const drop = (cells: SheetCell[]) => cells.filter((_, index) => TEMPLATE_HEADERS[index] !== "Bộ giáo án");
    expect(parseStandardLessonRows([drop(TEMPLATE_HEADERS), drop(lessonRow())], subjects, []).lessons).toHaveLength(1);
  });
});
