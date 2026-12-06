import fs from "node:fs";
import path from "node:path";
import { strFromU8, unzipSync } from "fflate";
import readXlsxFile from "read-excel-file/node";
import { expect, test } from "vitest";
import { STUDENT_TEMPLATE_HEADERS, parseStudentRows } from "@/features/students/utils/studentImport";
import type { SheetCell } from "@/utils/readXlsxSheet";

const TEMPLATE = path.resolve(__dirname, "../../../../public/templates/mau-hoc-sinh.xlsx");

test("first sheet has only the parser headers and the example is valid", async () => {
  const sheets = await readXlsxFile(TEMPLATE);
  expect(sheets[0].data).toEqual([STUDENT_TEMPLATE_HEADERS]);
  const result = parseStudentRows(sheets[1].data as SheetCell[][], [], [{ id: "c1", name: "Toán A", status: "active" }], "2026-12-04");
  expect(result.errors).toEqual([]);
  expect(result.rows).toHaveLength(2);
});

test("all columns are Text so Excel keeps leading zeros and day/month order", () => {
  const files = unzipSync(new Uint8Array(fs.readFileSync(TEMPLATE)));
  expect(strFromU8(files["xl/worksheets/sheet1.xml"])).toContain('<col min="1" max="8" width="20" style="1" customWidth="1"/>');
  expect(strFromU8(files["xl/styles.xml"])).toContain('numFmtId="49"');
});
