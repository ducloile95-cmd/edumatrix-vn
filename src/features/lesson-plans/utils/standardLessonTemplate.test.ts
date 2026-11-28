import path from "node:path";
import { describe, expect, test } from "vitest";
import readXlsxFile from "read-excel-file/node";
import { TEMPLATE_HEADERS, parseStandardLessonRows, type SheetCell } from "@/features/lesson-plans/utils/standardLessonImport";

const TEMPLATE = path.resolve(__dirname, "../../../../public/templates/mau-bai-chuan.xlsx");

describe("public/templates/mau-bai-chuan.xlsx", () => {
  test("first sheet holds exactly the parser headers", async () => {
    const sheets = await readXlsxFile(TEMPLATE);
    expect(sheets[0].data[0]).toEqual(TEMPLATE_HEADERS);
    expect(sheets[0].data).toHaveLength(1);
  });

  test("example sheet parses into one valid lesson", async () => {
    const sheets = await readXlsxFile(TEMPLATE);
    const result = parseStandardLessonRows(sheets[1].data as SheetCell[][], [{ id: "toan", code: "TOAN", status: "active" }], []);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.lessons).toHaveLength(1);
    expect(result.lessons[0].input.activities).toHaveLength(3);
  });
});
