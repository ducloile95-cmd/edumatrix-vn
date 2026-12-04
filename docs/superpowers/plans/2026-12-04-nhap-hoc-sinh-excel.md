# Nhập học sinh từ Excel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admin nhập tối đa 300 học sinh từ một file Excel, xem trước rồi mới lưu.

**Architecture:** Trình duyệt đọc file. Một hàm thuần kiểm tra và tạo mã. Một service lưu từng nhóm tối đa 10 em bằng transaction. Không đổi Firestore rules.

**Tech Stack:** React 19, TypeScript, TanStack Query, Firebase 12, read-excel-file 9.3.20, fflate, Vitest.

**Spec:** [2026-12-04-nhap-hoc-sinh-excel-design.md](../specs/2026-12-04-nhap-hoc-sinh-excel-design.md)

## Global Constraints

- Firebase Spark: không Functions, Storage hay job phía server. Không thêm dependency.
- Chỉ Admin. File `.xlsx` tối đa 2 MB, 300 dòng; mỗi transaction tối đa 10 em cùng lớp.
- Không ghi đè học sinh, không đụng phụ huynh, không gọi `queueUtilityDeliveryEvent`.
- Chỉ họ tên là bắt buộc. Ô có dữ liệu sai vẫn là lỗi.
- Mã dạng `^[\p{L}\p{N}_-]{1,50}$` sau trim + viết hoa; mã tự tạo `HS0001` trở lên.
- Họ tên và tên gọi khác tối đa 160 ký tự; ghi chú tối đa 2.000.
- Chữ trên màn hình dùng tiếng Việt có dấu. Lint không có cảnh báo.
- Chỉ stage các file được liệt kê trong từng Task. Không đụng `scripts/purge-student-data.mjs`, kế hoạch bài chuẩn hay `outputs/` đang có thay đổi riêng.

## Phối hợp với kế hoạch khác

`2026-12-04-quy-trinh-bai-chuan.md` cũng sửa `StandardLessonImportModal.tsx` và `standardLessonImport.ts`. Không chạy hai kế hoạch song song. Task 1 ở đây chỉ đổi phần đọc file và một kiểu dữ liệu; nếu kế hoạch kia đã chạy, giữ mọi thay đổi của nó.

Trước Task 1, tạo nhánh từ HEAD hiện tại:

```powershell
git switch -c feat/student-excel-import
```

Các thay đổi chưa commit sẵn có sẽ đi theo sang nhánh; chỉ là không được stage.

## Review Focus

1. Ngày `05/03/2015` bị Excel hiểu thành 03/05: cột ngày của mẫu phải là Text (Task 5 kiểm tra style), và xem trước hiện `dd/MM/yyyy` (Task 4).
2. Dòng không mã giống một dòng đang chờ xác nhận: phải chờ xác nhận, không bị mất im lặng (Task 2).
3. Bấm Nhập hai lần liên tiếp: chỉ gọi lưu một lần (Task 4).
4. Mất mạng lúc lưu: ghi "chưa rõ", không báo thất bại (Task 3).
5. Mã như `A/B`: báo lỗi vì Firestore coi `/` là đường dẫn (Task 2).

## File Structure

| File | Việc |
|---|---|
| `src/utils/readXlsxSheet.ts`, test | Đọc file dùng chung |
| `src/utils/xlsxWorkerCheck.ts`, test | Chuyển từ `features/lesson-plans/utils` |
| `src/constants/studentImport.ts` | Hai giới hạn |
| `src/types/academic.ts` | `StudentImportRow` |
| `src/features/students/utils/studentImport.ts`, test | Kiểm tra dữ liệu |
| `src/services/firestore/students.ts`, test | Lưu theo nhóm |
| `firebase/tests/student-import-rules.test.ts` | Xác minh rules |
| `src/features/students/components/StudentImportModal.tsx`, test | Giao diện |
| `src/features/students/pages/StudentsPage.tsx`, test | Nút Admin |
| `src/features/users/components/LinkRequestsPanel.tsx` | Ngày sinh trống |
| `scripts/build-student-template.mjs`, `public/templates/mau-hoc-sinh.xlsx`, test | Mẫu |

---

### Task 1: Dùng chung phần đọc Excel

**Files:**
- Move: `src/features/lesson-plans/utils/xlsxWorkerCheck.ts` và `.test.ts` sang `src/utils/`
- Create: `src/utils/readXlsxSheet.ts`, `src/utils/readXlsxSheet.test.ts`
- Modify: `StandardLessonImportModal.tsx`, `standardLessonImport.ts`

**Interfaces (Produces):** `SheetCell`; `XlsxReadError`; `readXlsxSheet(file: File, tooBigMessage: string): Promise<SheetCell[][]>`.

- [ ] **Step 1: Viết test**

```ts
// src/utils/readXlsxSheet.test.ts
import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ readSheet: vi.fn(), needsUnzipWorker: vi.fn() }));
vi.mock("read-excel-file/universal", () => ({ readSheet: mocks.readSheet }));
vi.mock("@/utils/xlsxWorkerCheck", () => ({ needsUnzipWorker: mocks.needsUnzipWorker }));

import { readXlsxSheet } from "@/utils/readXlsxSheet";

const fileOf = (name: string, size = 3) => ({ name, size, arrayBuffer: async () => new ArrayBuffer(3) }) as unknown as File;

describe("readXlsxSheet", () => {
  beforeEach(() => {
    mocks.readSheet.mockReset().mockResolvedValue([["Họ tên"]]);
    mocks.needsUnzipWorker.mockReset().mockReturnValue(false);
  });

  test("returns the first sheet", async () => {
    await expect(readXlsxSheet(fileOf("A.XLSX"), "quá lớn")).resolves.toEqual([["Họ tên"]]);
  });

  test("rejects wrong type, size and files needing a worker", async () => {
    await expect(readXlsxSheet(fileOf("a.csv"), "quá lớn")).rejects.toThrow("Chỉ nhận file .xlsx");
    await expect(readXlsxSheet(fileOf("a.xlsx", 2 * 1024 * 1024 + 1), "quá lớn")).rejects.toThrow("File vượt quá 2 MB");
    mocks.needsUnzipWorker.mockReturnValue(true);
    await expect(readXlsxSheet(fileOf("a.xlsx"), "quá lớn")).rejects.toThrow("quá lớn");
    expect(mocks.readSheet).not.toHaveBeenCalled();
  });

  test("explains an unreadable file", async () => {
    mocks.readSheet.mockRejectedValue(new Error("bad zip"));
    await expect(readXlsxSheet(fileOf("a.xlsx"), "quá lớn")).rejects.toThrow("Không đọc được file Excel");
  });
});
```

- [ ] **Step 2: Chạy `npx vitest run src/utils/readXlsxSheet.test.ts`.** Phải lỗi vì chưa có file.

- [ ] **Step 3: Chuyển file và viết hàm**

```powershell
git mv src/features/lesson-plans/utils/xlsxWorkerCheck.ts src/utils/xlsxWorkerCheck.ts
git mv src/features/lesson-plans/utils/xlsxWorkerCheck.test.ts src/utils/xlsxWorkerCheck.test.ts
```

Trong test vừa chuyển, đổi import thành `@/utils/xlsxWorkerCheck`.

```ts
// src/utils/readXlsxSheet.ts
export type SheetCell = string | number | boolean | Date | null | undefined;
export class XlsxReadError extends Error {}

const MAX_FILE_BYTES = 2 * 1024 * 1024;

export async function readXlsxSheet(file: File, tooBigMessage: string): Promise<SheetCell[][]> {
  if (!file.name.toLowerCase().endsWith(".xlsx")) throw new XlsxReadError("Chỉ nhận file .xlsx");
  if (file.size > MAX_FILE_BYTES) throw new XlsxReadError("File vượt quá 2 MB");
  try {
    // Tai luoi. CSP chan blob: Worker -> tu choi som file ma fflate se can worker.
    const [{ readSheet }, { needsUnzipWorker }] = await Promise.all([
      import("read-excel-file/universal"),
      import("@/utils/xlsxWorkerCheck"),
    ]);
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (needsUnzipWorker(bytes)) throw new XlsxReadError(tooBigMessage);
    return (await readSheet(bytes)) as unknown as SheetCell[][];
  } catch (error) {
    if (error instanceof XlsxReadError) throw error;
    throw new XlsxReadError("Không đọc được file Excel. Hãy dùng file mẫu và lưu ở định dạng .xlsx.");
  }
}
```

Trong `standardLessonImport.ts`, thay dòng khai báo `SheetCell` bằng:

```ts
import type { SheetCell } from "@/utils/readXlsxSheet";
export type { SheetCell };
```

Trong `StandardLessonImportModal.tsx`, xóa `MAX_FILE_BYTES`, bỏ `type SheetCell` khỏi import, thêm `import { readXlsxSheet } from "@/utils/readXlsxSheet";`, rồi thay phần từ kiểm tra đuôi file đến hết `handleFile` bằng:

```ts
    setReading(true);
    try {
      const rows = await readXlsxSheet(file, TOO_BIG_TO_READ);
      setResult(parseStandardLessonRows(rows, subjects, existing.data ?? []));
    } catch (error) {
      setFileError(error instanceof Error ? error.message : "Không đọc được file Excel.");
    } finally {
      setReading(false);
    }
  }
```

- [ ] **Step 4: Chạy `npx vitest run src/utils src/features/lesson-plans` và `npm run typecheck`.** Phải đạt.

- [ ] **Step 5: Commit**

```powershell
git add src/utils/readXlsxSheet.ts src/utils/readXlsxSheet.test.ts src/utils/xlsxWorkerCheck.ts src/utils/xlsxWorkerCheck.test.ts src/features/lesson-plans/utils/xlsxWorkerCheck.ts src/features/lesson-plans/utils/xlsxWorkerCheck.test.ts src/features/lesson-plans/utils/standardLessonImport.ts src/features/lesson-plans/components/StandardLessonImportModal.tsx
git commit -m "refactor: dung chung phan doc file Excel" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Kiểm tra dữ liệu Excel

**Files:** Create `src/constants/studentImport.ts`, `src/features/students/utils/studentImport.ts`, `studentImport.test.ts`; Modify `src/types/academic.ts`

**Interfaces:**
- Consumes: `SheetCell` từ Task 1.
- Produces: `StudentImportRow`, `STUDENT_TEMPLATE_HEADERS`, `parseStudentRows(rows, existing, classes, today): StudentImportResult`, trong đó `rows` là các em có thể nhập; `confirmReason` khác `null` nghĩa là phải hỏi.

- [ ] **Step 1: Viết test**

```ts
// src/features/students/utils/studentImport.test.ts
import { describe, expect, test } from "vitest";
import { STUDENT_TEMPLATE_HEADERS, parseStudentRows } from "@/features/students/utils/studentImport";
import type { SheetCell } from "@/utils/readXlsxSheet";

type Cells = Partial<Record<"code" | "name" | "nick" | "dob" | "klass" | "joined" | "status" | "note", SheetCell>>;
const row = (c: Cells): SheetCell[] => [c.code, c.name, c.nick, c.dob, c.klass, c.joined, c.status, c.note];
type Existing = Parameters<typeof parseStudentRows>[1];
const classes: Parameters<typeof parseStudentRows>[2] = [
  { id: "c1", name: "Toán A", status: "active" },
  { id: "c2", name: "Trùng", status: "active" },
  { id: "c3", name: "trùng", status: "active" },
  { id: "c4", name: "Đã đóng", status: "completed" },
];
const parse = (cells: Cells[], existing: Existing = []) =>
  parseStudentRows([STUDENT_TEMPLATE_HEADERS, ...cells.map(row)], existing, classes, "2026-12-04");
const person = (id: string, fullName: string, dateOfBirth = "") => ({ id, fullName, dateOfBirth });

describe("parseStudentRows: file", () => {
  test("rejects empty, header-only, missing and repeated headers, over 300 rows", () => {
    expect(parseStudentRows([], [], [], "2026-12-04").errors[0].row).toBe(0);
    expect(parse([]).errors[0].row).toBe(0);
    expect(parseStudentRows([["Lớp"], ["A"]], [], [], "2026-12-04").errors[0].message).toContain("Họ tên");
    expect(parseStudentRows([["Họ tên", "HỌ  TÊN"], ["A"]], [], [], "2026-12-04").errors[0].message).toContain("lặp");
    expect(parse(Array.from({ length: 301 }, (_item, index) => ({ name: `Em ${index}` }))).errors[0].message).toContain("300");
  });

  test("accepts NFD headers, skips blank rows and keeps Excel row numbers", () => {
    const result = parseStudentRows([["HỌ TÊN ".normalize("NFD")], [null], ["An"]], [], [], "2026-12-04");
    expect(result.rows[0]).toMatchObject({ row: 3, fullName: "An" });
  });
});

describe("parseStudentRows: fields", () => {
  test("only the name is required", () => {
    expect(parse([{ name: "An" }]).rows[0]).toEqual({
      row: 2, code: "HS0001", autoCode: true, fullName: "An", nickname: "", dateOfBirth: "",
      classId: null, className: "", joinedOn: "", status: "active", staffNote: "", confirmReason: null,
    });
    expect(parse([{ code: "HS1" }]).errors).toHaveLength(1);
  });

  test.each([
    ["31/12/2015", "2015-12-31"], ["1/2/2015", "2015-02-01"], ["2015-02-01", "2015-02-01"],
    [new Date("2015-02-01T00:00:00Z"), "2015-02-01"],
  ])("reads date %s", (dob, expected) => expect(parse([{ name: "An", dob }]).rows[0].dateOfBirth).toBe(expected));

  test.each(["31/02/2015", "05/12/2026", 42000, "abc", "01/01/1800"])("rejects date %s", (dob) => {
    expect(parse([{ name: "An", dob }]).rows).toEqual([]);
  });

  test.each(["A/B", "A B", "..", "A".repeat(51)])("rejects code %s", (code) => {
    expect(parse([{ name: "An", code }]).rows).toEqual([]);
  });

  test("uppercases codes and warns on numeric cells", () => {
    expect(parse([{ name: "An", code: " hs-01 " }]).rows[0].code).toBe("HS-01");
    expect(parse([{ name: "An", code: 1 }]).warnings).toHaveLength(1);
  });

  test("limits text lengths", () => {
    expect(parse([{ name: "A".repeat(161) }, { name: "B", nick: "x".repeat(161) }, { name: "C", note: "x".repeat(2001) }]).errors).toHaveLength(3);
  });

  test("matches exactly one active class", () => {
    expect(parse([{ name: "An", klass: " TOÁN  a", joined: "01/09/2025" }]).rows[0]).toMatchObject({ classId: "c1", className: "Toán A", joinedOn: "2025-09-01" });
    expect(parse([{ name: "A", klass: "Không có" }, { name: "B", klass: "Trùng" }, { name: "C", klass: "Đã đóng" }]).errors).toHaveLength(3);
  });

  test("checks status and join date combinations", () => {
    expect(parse([{ name: "An", status: "đã nghỉ" }]).rows[0].status).toBe("inactive");
    expect(parse([
      { name: "A", joined: "01/09/2025" }, { name: "B", status: "Đã nghỉ", klass: "Toán A" },
      { name: "C", status: "Đã nghỉ", joined: "01/09/2025" }, { name: "D", status: "Khác" },
    ]).rows).toEqual([]);
  });
});

describe("parseStudentRows: codes and duplicates", () => {
  test("numbers after the highest code, including skipped rows", () => {
    const result = parse([{ name: "Cũ", code: "HS0008" }, { name: "An" }, { name: "Bình" }], [person("HS0008", "Cũ"), person("KHAC99", "X")]);
    expect(result.skipped).toHaveLength(1);
    expect(result.rows.map((item) => item.code)).toEqual(["HS0009", "HS0010"]);
  });

  test("flags every row sharing a code, even if one has another error", () => {
    const result = parse([{ name: "An", code: "A1" }, { name: "", code: "a1" }]);
    expect(result.rows).toEqual([]);
    expect(result.errors.map((item) => item.row)).toEqual(expect.arrayContaining([2, 3]));
  });

  test("skips a codeless row with the same name and birthday", () => {
    expect(parse([{ name: "nguyễn  AN", dob: "01/02/2015" }], [person("HS1", "Nguyễn An", "2015-02-01")]).skipped).toHaveLength(1);
    expect(parse([{ name: "An", dob: "01/02/2015" }, { name: "An", dob: "01/02/2015" }]).rows).toHaveLength(1);
  });

  test("asks when a birthday is missing on either side", () => {
    expect(parse([{ name: "An" }], [person("HS1", "An", "2015-02-01")]).rows[0].confirmReason).toContain("HS1");
    expect(parse([{ name: "An", dob: "01/02/2015" }], [person("HS1", "An")]).rows[0].confirmReason).not.toBeNull();
    expect(parse([{ name: "An" }, { name: "An" }]).rows.map((item) => item.confirmReason === null)).toEqual([true, false]);
  });

  test("asks when a new code has the same name and birthday", () => {
    expect(parse([{ name: "An", dob: "01/02/2015", code: "NEW" }], [person("HS1", "An", "2015-02-01")]).rows[0].confirmReason).not.toBeNull();
  });

  test("a codeless row matching an unconfirmed row also asks", () => {
    const result = parse([{ name: "An", dob: "01/02/2015" }, { name: "An", dob: "01/02/2015" }], [person("HS1", "An")]);
    expect(result.skipped).toEqual([]);
    expect(result.rows.map((item) => item.confirmReason !== null)).toEqual([true, true]);
  });

  test("coded rows are considered before codeless rows", () => {
    const result = parse([{ name: "An", dob: "01/02/2015" }, { name: "An", dob: "01/02/2015", code: "A1" }]);
    expect(result.rows.map((item) => item.code)).toEqual(["A1"]);
    expect(result.skipped[0].row).toBe(2);
  });

  test("keeps Vietnamese accents distinct", () => {
    expect(parse([{ name: "Hoa" }], [person("HS1", "Hòa")]).rows[0].confirmReason).toBeNull();
  });
});
```

- [ ] **Step 2: Chạy `npx vitest run src/features/students/utils/studentImport.test.ts`.** Phải lỗi vì chưa có module.

- [ ] **Step 3: Viết hằng số, kiểu và parser**

```ts
// src/constants/studentImport.ts
export const MAX_IMPORT_STUDENTS = 300;
/** Firestore rules duoc doc toi da 20 tai lieu moi transaction. */
export const STUDENT_IMPORT_GROUP_SIZE = 10;
```

Thêm ngay sau `StudentDoc` trong `src/types/academic.ts`:

```ts
export interface StudentImportRow {
  row: number;
  code: string;
  autoCode: boolean;
  fullName: string;
  nickname: string;
  dateOfBirth: string;
  classId: string | null;
  className: string;
  /** "YYYY-MM-DD"; rong = thoi diem may chu. */
  joinedOn: string;
  status: StudentStatus;
  staffNote: string;
  /** Khac null = Admin phai tich chon truoc khi nhap. */
  confirmReason: string | null;
}
```

```ts
// src/features/students/utils/studentImport.ts
import { MAX_IMPORT_STUDENTS } from "@/constants/studentImport";
import type { ClassDoc, StudentDoc, StudentImportRow } from "@/types/academic";
import type { SheetCell } from "@/utils/readXlsxSheet";

export interface StudentImportIssue { row: number; message: string }
export interface StudentImportResult {
  rows: StudentImportRow[];
  errors: StudentImportIssue[];
  skipped: StudentImportIssue[];
  warnings: StudentImportIssue[];
}

const COLUMNS = {
  code: "Mã học sinh",
  fullName: "Họ tên",
  nickname: "Tên gọi khác",
  dateOfBirth: "Ngày sinh",
  className: "Lớp",
  joinedOn: "Ngày vào lớp",
  status: "Trạng thái",
  staffNote: "Ghi chú",
} as const;
type ColumnKey = keyof typeof COLUMNS;

export const STUDENT_TEMPLATE_HEADERS: string[] = Object.values(COLUMNS);

function normalize(value: string): string {
  return value.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
}

function text(cell: SheetCell): string {
  if (cell === null || cell === undefined) return "";
  if (cell instanceof Date) return cell.toISOString().slice(0, 10);
  return String(cell).normalize("NFC").trim();
}

/** "" = o trong; null = ngay sai. */
function parseDate(cell: SheetCell, today: string): string | null {
  const raw = text(cell);
  if (raw === "") return "";
  if (typeof cell === "number" || typeof cell === "boolean") return null;
  const vietnamese = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw);
  const iso = vietnamese
    ? `${vietnamese[3]}-${vietnamese[2].padStart(2, "0")}-${vietnamese[1].padStart(2, "0")}`
    : raw;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso) return null;
  return iso < "1900-01-01" || iso > today ? null : iso;
}

function codeNumber(code: string): number {
  const value = Number(/^HS(\d+)$/.exec(code)?.[1] ?? 0);
  return Number.isSafeInteger(value) ? value : 0;
}

export function parseStudentRows(
  rows: SheetCell[][],
  existing: Array<Pick<StudentDoc, "fullName" | "dateOfBirth"> & { id: string }>,
  classes: Array<Pick<ClassDoc, "name" | "status"> & { id: string }>,
  today: string,
): StudentImportResult {
  const result: StudentImportResult = { rows: [], errors: [], skipped: [], warnings: [] };
  const rejectFile = (message: string): StudentImportResult => ({ rows: [], skipped: [], warnings: [], errors: [{ row: 0, message }] });
  if (rows.length === 0) return rejectFile("File không có dữ liệu");

  const headers = rows[0].map((cell) => normalize(text(cell)));
  const repeated = STUDENT_TEMPLATE_HEADERS.filter((name) => headers.filter((header) => header === normalize(name)).length > 1);
  if (repeated.length > 0) return rejectFile(`Tiêu đề bị lặp: ${repeated.join(", ")}`);
  const columnIndex = Object.fromEntries(
    (Object.keys(COLUMNS) as ColumnKey[]).map((key) => [key, headers.indexOf(normalize(COLUMNS[key]))]),
  ) as Record<ColumnKey, number>;
  if (columnIndex.fullName < 0) return rejectFile("Thiếu cột bắt buộc: Họ tên");

  const dataRows = rows.slice(1)
    .map((cells, index) => ({ cells, row: index + 2 }))
    .filter(({ cells }) => cells.some((cell) => text(cell) !== ""));
  if (dataRows.length === 0) return rejectFile("File không có học sinh nào");
  if (dataRows.length > MAX_IMPORT_STUDENTS) {
    return rejectFile(`File có ${dataRows.length} dòng, vượt giới hạn ${MAX_IMPORT_STUDENTS} dòng mỗi lần nhập`);
  }

  const cellOf = (cells: SheetCell[], key: ColumnKey) => (columnIndex[key] < 0 ? null : cells[columnIndex[key]]);
  const codeOf = (cells: SheetCell[]) => text(cellOf(cells, "code")).toUpperCase();
  const codeCounts = new Map<string, number>();
  dataRows.forEach(({ cells }) => {
    const code = codeOf(cells);
    if (code) codeCounts.set(code, (codeCounts.get(code) ?? 0) + 1);
  });

  const drafts: StudentImportRow[] = [];
  for (const { cells, row } of dataRows) {
    const code = codeOf(cells);
    const fullName = text(cellOf(cells, "fullName"));
    const nickname = text(cellOf(cells, "nickname"));
    const staffNote = text(cellOf(cells, "staffNote"));
    const dateOfBirth = parseDate(cellOf(cells, "dateOfBirth"), today);
    const joinedOn = parseDate(cellOf(cells, "joinedOn"), today);
    const classText = text(cellOf(cells, "className"));
    const statusText = normalize(text(cellOf(cells, "status")));
    const status = statusText === "" || statusText === "đang học" ? "active" : statusText === "đã nghỉ" ? "inactive" : null;
    const matches = classText
      ? classes.filter((item) => item.status === "active" && normalize(item.name) === normalize(classText))
      : [];

    const messages: string[] = [];
    if (!fullName || fullName.length > 160) messages.push("họ tên phải từ 1 đến 160 ký tự");
    if (code && !/^[\p{L}\p{N}_-]{1,50}$/u.test(code)) messages.push("mã học sinh chỉ gồm chữ, số, _ và -, tối đa 50 ký tự");
    if ((codeCounts.get(code) ?? 0) > 1) messages.push(`mã "${code}" bị lặp trong file`);
    if (nickname.length > 160) messages.push("tên gọi khác vượt 160 ký tự");
    if (staffNote.length > 2000) messages.push("ghi chú vượt 2.000 ký tự");
    if (dateOfBirth === null) messages.push("ngày sinh không hợp lệ hoặc ở tương lai");
    if (joinedOn === null) messages.push("ngày vào lớp không hợp lệ hoặc ở tương lai");
    if (status === null) messages.push('trạng thái phải là "Đang học" hoặc "Đã nghỉ"');
    if (classText && matches.length === 0) messages.push(`không có lớp đang hoạt động tên "${classText}"`);
    if (matches.length > 1) messages.push(`có nhiều lớp cùng tên "${classText}"`);
    if (joinedOn && !classText) messages.push("có ngày vào lớp nhưng chưa có lớp");
    if (status === "inactive" && (classText || joinedOn)) messages.push("học sinh đã nghỉ phải để trống lớp và ngày vào lớp");
    if (messages.length > 0 || dateOfBirth === null || joinedOn === null || status === null) {
      result.errors.push(...messages.map((message) => ({ row, message: `Dòng ${row}: ${message}` })));
      continue;
    }
    if (typeof cellOf(cells, "code") === "number") {
      result.warnings.push({ row, message: `Dòng ${row}: mã là số, Excel có thể đã bỏ số 0 ở đầu` });
    }
    drafts.push({
      row, code, autoCode: code === "", fullName, nickname, dateOfBirth,
      classId: matches[0]?.id ?? null, className: matches[0]?.name ?? "",
      joinedOn, status, staffNote, confirmReason: null,
    });
  }

  const existingCodes = new Set(existing.map((student) => student.id));
  const people = new Map<string, Array<{ label: string; dateOfBirth: string; pending: boolean }>>();
  const remember = (fullName: string, label: string, dateOfBirth: string, pending: boolean) => {
    const key = normalize(fullName);
    people.set(key, [...(people.get(key) ?? []), { label, dateOfBirth, pending }]);
  };
  existing.forEach((student) => remember(student.fullName, student.id, student.dateOfBirth, false));

  // Dong co ma duoc xet truoc de ma that thang ma tu tao.
  for (const draft of [...drafts.filter((item) => !item.autoCode), ...drafts.filter((item) => item.autoCode)]) {
    if (!draft.autoCode && existingCodes.has(draft.code)) {
      result.skipped.push({ row: draft.row, message: `Dòng ${draft.row}: mã ${draft.code} đã có` });
      continue;
    }
    const sameName = people.get(normalize(draft.fullName)) ?? [];
    const exact = sameName.filter((item) => draft.dateOfBirth !== "" && item.dateOfBirth === draft.dateOfBirth);
    const certain = exact.find((item) => !item.pending);
    if (draft.autoCode && certain) {
      result.skipped.push({ row: draft.row, message: `Dòng ${draft.row}: trùng họ tên và ngày sinh với ${certain.label}` });
      continue;
    }
    const possible = exact[0] ?? (draft.autoCode
      ? sameName.find((item) => draft.dateOfBirth === "" || item.dateOfBirth === "")
      : undefined);
    const confirmReason = possible ? `Có thể trùng với ${possible.label}` : null;
    result.rows.push({ ...draft, confirmReason });
    remember(draft.fullName, `dòng ${draft.row}`, draft.dateOfBirth, confirmReason !== null);
  }

  result.rows.sort((a, b) => a.row - b.row);
  result.skipped.sort((a, b) => a.row - b.row);
  let next = Math.max(0, ...existing.map((student) => codeNumber(student.id)), ...dataRows.map(({ cells }) => codeNumber(codeOf(cells))));
  result.rows.forEach((item) => {
    if (item.autoCode) item.code = `HS${String(++next).padStart(4, "0")}`;
  });
  return result;
}
```

- [ ] **Step 4: Chạy lại test và `npm run typecheck`.** Phải đạt.

- [ ] **Step 5: Commit**

```powershell
git add src/constants/studentImport.ts src/types/academic.ts src/features/students/utils/studentImport.ts src/features/students/utils/studentImport.test.ts
git commit -m "feat(students): kiem tra file Excel hoc sinh" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Lưu theo nhóm và thử rules

**Files:** Modify `src/services/firestore/students.ts`, `students.test.ts`; Create `firebase/tests/student-import-rules.test.ts`

**Interfaces:**
- Consumes: `StudentImportRow` và hai hằng số từ Task 2.
- Produces: `StudentImportOutcome { row, code, status: "saved" | "failed" | "unknown", message }`; `importStudents(rows: StudentImportRow[]): Promise<StudentImportOutcome[]>`.

- [ ] **Step 1: Thêm test service**

Trong mock `firebase/firestore` của `students.test.ts`, thêm `Timestamp: { fromDate: vi.fn((date: Date) => date.toISOString()) },`. Thêm `importStudents` vào import từ `./students`, và `import type { StudentImportRow } from "@/types/academic";`. Thêm cuối file:

```ts
describe("importStudents", () => {
  const importRow = (code: string, extra: Partial<StudentImportRow> = {}): StudentImportRow => ({
    row: 2, code, autoCode: false, fullName: code, nickname: "", dateOfBirth: "", classId: null, className: "",
    joinedOn: "", status: "active", staffNote: "", confirmReason: null, ...extra,
  });
  let records: Record<string, Record<string, unknown>>;

  beforeEach(() => {
    records = { "classes/c1": { courseId: "course-1", teacherIds: ["t1"], status: "active" } };
    mocks.getCurrentUserDoc.mockReset().mockResolvedValue({ uid: "admin-1", role: "admin" });
    mocks.transactionSet.mockReset(); mocks.transactionUpdate.mockReset();
    mocks.transactionGet.mockReset().mockImplementation(async (ref: { id: string; path: string }) => snapshot(ref.id, records[ref.path] ?? null));
    mocks.runTransaction.mockReset().mockImplementation(async (_db, callback) => callback({
      get: mocks.transactionGet, set: mocks.transactionSet, update: mocks.transactionUpdate,
    }));
  });

  test("refuses non-admins, repeated codes and too many rows", async () => {
    await expect(importStudents([importRow("A"), importRow("A")])).rejects.toThrow("IMPORT_DUPLICATE_CODE");
    await expect(importStudents(Array.from({ length: 301 }, (_item, i) => importRow(`A${i}`)))).rejects.toThrow("IMPORT_TOO_MANY_STUDENTS");
    mocks.getCurrentUserDoc.mockResolvedValue({ uid: "t1", role: "teacher" });
    await expect(importStudents([importRow("A")])).rejects.toThrow("ADMIN_REQUIRED");
    expect(mocks.runTransaction).not.toHaveBeenCalled();
  });

  test("splits by class and by ten", async () => {
    const rows = [...Array.from({ length: 11 }, (_item, i) => importRow(`A${i}`, { classId: "c1" })), importRow("B")];
    expect((await importStudents(rows)).every((item) => item.status === "saved")).toBe(true);
    expect(mocks.runTransaction).toHaveBeenCalledTimes(3);
    expect(mocks.transactionUpdate).toHaveBeenCalledTimes(2);
  });

  test("writes student, enrollment and class without messenger events", async () => {
    await importStudents([importRow("A", { classId: "c1", joinedOn: "2025-09-01" })]);
    expect(mocks.transactionSet).toHaveBeenCalledTimes(2);
    expect(mocks.transactionSet).toHaveBeenCalledWith(expect.objectContaining({ path: "students/A" }), expect.objectContaining({
      parentUids: [], currentClassIds: ["c1"], teacherIds: ["t1"], status: "active",
    }));
    expect(mocks.transactionSet).toHaveBeenCalledWith(expect.objectContaining({ path: "enrollments/c1_A" }), expect.objectContaining({
      joinedAt: "2025-08-31T17:00:00.000Z", version: 1,
    }));
  });

  test("inactive students have no class", async () => {
    await importStudents([importRow("A", { status: "inactive" })]);
    expect(mocks.transactionSet).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: "inactive", currentClassIds: [], teacherIds: [] }));
    expect(mocks.transactionUpdate).not.toHaveBeenCalled();
  });

  test("fails a group before writing when a code exists or the class closed, then continues", async () => {
    records["students/A"] = { studentCode: "A" };
    const outcomes = await importStudents([importRow("A"), importRow("B", { classId: "c1" })]);
    expect(outcomes.map((item) => item.status)).toEqual(["failed", "saved"]);
    records["classes/c1"].status = "completed";
    mocks.transactionSet.mockReset();
    expect((await importStudents([importRow("C", { classId: "c1" })]))[0].status).toBe("failed");
    expect(mocks.transactionSet).not.toHaveBeenCalled();
  });

  test.each(["unavailable", "deadline-exceeded", "cancelled", "unknown"])("%s leaves the result unknown", async (code) => {
    mocks.runTransaction.mockRejectedValueOnce(Object.assign(new Error("net"), { code }));
    expect((await importStudents([importRow("A")]))[0].status).toBe("unknown");
  });
});
```

- [ ] **Step 2: Chạy `npx vitest run src/services/firestore/students.test.ts`.** Nhóm mới phải lỗi.

- [ ] **Step 3: Viết service**

Trong `students.ts`: thêm `Timestamp` vào import Firestore, thêm `StudentImportRow` vào import kiểu, và:

```ts
import { MAX_IMPORT_STUDENTS, STUDENT_IMPORT_GROUP_SIZE } from "@/constants/studentImport";
```

Đặt sau `createStudentWithRelations`:

```ts
export interface StudentImportOutcome {
  row: number;
  code: string;
  status: "saved" | "failed" | "unknown";
  message: string;
}

const IMPORT_ERRORS: Record<string, string> = {
  CLASS_NOT_ACTIVE: "Lớp không còn hoạt động",
  CLASS_NOT_FOUND: "Lớp không còn tồn tại",
  "permission-denied": "Bị từ chối quyền, hoặc còn ghi danh cũ cùng mã và lớp",
};
/** Loi mang: may chu co the da ghi xong truoc khi mat ket noi. */
const UNKNOWN_RESULT_CODES = ["unavailable", "deadline-exceeded", "cancelled", "unknown"];

async function importStudentGroup(rows: StudentImportRow[]): Promise<void> {
  await runTransaction(db, async (transaction) => {
    const classRef = rows[0].classId ? doc(db, COLLECTIONS.CLASSES, rows[0].classId) : null;
    const studentRefs = rows.map((row) => doc(db, COLLECTIONS.STUDENTS, row.code));
    const [classSnap, studentSnaps] = await Promise.all([
      classRef ? transaction.get(classRef) : Promise.resolve(null),
      Promise.all(studentRefs.map((ref) => transaction.get(ref))),
    ]);
    const taken = studentSnaps.find((snap) => snap.exists());
    if (taken) throw new Error(`Mã ${taken.id} vừa được dùng`);
    const klass = classSnap?.exists() ? classSnap.data() as ClassDoc : null;
    if (classRef && !klass) throw new Error("CLASS_NOT_FOUND");
    if (klass && klass.status !== "active") throw new Error("CLASS_NOT_ACTIVE");

    rows.forEach((row, index) => {
      transaction.set(studentRefs[index], {
        studentCode: row.code,
        fullName: row.fullName,
        nickname: row.nickname,
        dateOfBirth: row.dateOfBirth,
        parentUids: [],
        currentClassIds: classRef ? [classRef.id] : [],
        teacherIds: klass?.teacherIds ?? [],
        staffNote: row.staffNote,
        status: row.status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (classRef && klass) {
        transaction.set(doc(db, COLLECTIONS.ENROLLMENTS, `${classRef.id}_${row.code}`), {
          classId: classRef.id,
          courseId: klass.courseId,
          studentId: row.code,
          status: "active",
          joinedAt: row.joinedOn ? Timestamp.fromDate(new Date(`${row.joinedOn}T00:00:00+07:00`)) : serverTimestamp(),
          endedAt: null,
          version: 1,
          updatedAt: serverTimestamp(),
        });
      }
    });
    if (classRef) {
      transaction.update(classRef, { studentIds: arrayUnion(...rows.map((row) => row.code)), updatedAt: serverTimestamp() });
    }
  });
}

/** Nhap du lieu cu: co y khong tao su kien Messenger. Moi nhom luu du ca hoac khong luu em nao. */
export async function importStudents(rows: StudentImportRow[]): Promise<StudentImportOutcome[]> {
  if (rows.length > MAX_IMPORT_STUDENTS) throw new Error("IMPORT_TOO_MANY_STUDENTS");
  if (new Set(rows.map((row) => row.code)).size !== rows.length) throw new Error("IMPORT_DUPLICATE_CODE");
  const actor = await getCurrentUserDoc();
  if (actor?.role !== "admin") throw new Error("ADMIN_REQUIRED");

  const byClass = new Map<string | null, StudentImportRow[]>();
  rows.forEach((row) => byClass.set(row.classId, [...(byClass.get(row.classId) ?? []), row]));
  const outcomes: StudentImportOutcome[] = [];
  for (const classRows of byClass.values()) {
    for (let offset = 0; offset < classRows.length; offset += STUDENT_IMPORT_GROUP_SIZE) {
      const group = classRows.slice(offset, offset + STUDENT_IMPORT_GROUP_SIZE);
      let status: StudentImportOutcome["status"] = "saved";
      let message = "";
      try {
        await importStudentGroup(group);
      } catch (error) {
        const code = (error as { code?: string }).code ?? "";
        const raw = error instanceof Error ? error.message : String(error);
        status = UNKNOWN_RESULT_CODES.includes(code) ? "unknown" : "failed";
        message = status === "unknown" ? "Mất kết nối, có thể đã lưu" : IMPORT_ERRORS[code] ?? IMPORT_ERRORS[raw] ?? raw;
      }
      outcomes.push(...group.map(({ row, code }) => ({ row, code, status, message })));
    }
  }
  return outcomes;
}
```

- [ ] **Step 4: Chạy lại test service.** Phải đạt.

- [ ] **Step 5: Viết rules test với đúng kích thước nhóm**

```ts
// firebase/tests/student-import-rules.test.ts
import { afterAll, beforeAll, beforeEach, describe, test } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { arrayUnion, doc, runTransaction, serverTimestamp, setDoc, Timestamp } from "firebase/firestore";

let testEnv: RulesTestEnvironment;
const codes = Array.from({ length: 10 }, (_item, index) => `IMP${index}`);

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: "edumatrix-vn-rules-test-student-import",
    firestore: {
      rules: fs.readFileSync(path.resolve(__dirname, "../firestore.rules"), "utf8"),
      host: "localhost",
      port: Number(process.env.FIRESTORE_EMULATOR_PORT ?? 8091),
    },
  });
});
afterAll(async () => { await testEnv?.cleanup(); });

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const now = Timestamp.now();
    for (const role of ["admin", "teacher", "viewer"]) {
      await setDoc(doc(db, "users", role), {
        email: `${role}@example.com`, displayName: role, photoURL: null, role,
        studentIds: [], status: "active", createdAt: now, updatedAt: now,
      });
    }
    await setDoc(doc(db, "classes", "c1"), {
      name: "Toán A", courseId: "course1", subjectIds: ["TOAN"], teacherIds: ["teacher"], studentIds: [],
      scheduleText: "", location: "", status: "active", createdAt: now, updatedAt: now,
    });
  });
});

const dbAs = (role: string) => testEnv.authenticatedContext(role, { email: `${role}@example.com`, email_verified: true }).firestore();

function importGroup(role: string, { classId, status = "active" }: { classId: string | null; status?: string }) {
  const db = dbAs(role);
  return runTransaction(db, async (transaction) => {
    const refs = codes.map((code) => doc(db, "students", code));
    if (classId) await transaction.get(doc(db, "classes", classId));
    await Promise.all(refs.map((ref) => transaction.get(ref)));
    codes.forEach((code, index) => {
      transaction.set(refs[index], {
        studentCode: code, fullName: code, nickname: "", dateOfBirth: "", parentUids: [],
        currentClassIds: classId ? [classId] : [], teacherIds: classId ? ["teacher"] : [],
        staffNote: "", status, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      });
      if (classId) transaction.set(doc(db, "enrollments", `${classId}_${code}`), {
        classId, courseId: "course1", studentId: code, status: "active",
        joinedAt: Timestamp.fromDate(new Date("2025-09-01T00:00:00+07:00")), endedAt: null, version: 1, updatedAt: serverTimestamp(),
      });
    });
    if (classId) transaction.update(doc(db, "classes", classId), { studentIds: arrayUnion(...codes), updatedAt: serverTimestamp() });
  });
}

describe("student import group", () => {
  test("admin saves ten students in one class", async () => {
    await assertSucceeds(importGroup("admin", { classId: "c1" }));
  });
  test("admin saves ten inactive students without a class", async () => {
    await assertSucceeds(importGroup("admin", { classId: null, status: "inactive" }));
  });
  test("teacher and viewer cannot create classless students", async () => {
    await assertFails(importGroup("teacher", { classId: null }));
    await assertFails(importGroup("viewer", { classId: null }));
  });
  test("a leftover enrollment blocks the whole group", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "enrollments", "c1_IMP0"), {
        classId: "c1", courseId: "course1", studentId: "IMP0", status: "ended",
        joinedAt: Timestamp.fromDate(new Date("2024-01-01")), endedAt: Timestamp.now(), version: 1, updatedAt: Timestamp.now(),
      });
    });
    await assertFails(importGroup("admin", { classId: "c1" }));
  });
});
```

- [ ] **Step 6: Chạy `npm run test:rules -- firebase/tests/student-import-rules.test.ts`.** Phải đạt. Nếu test 10 em bị từ chối vì giới hạn rules, dừng lại và báo số em tối đa; không sửa rules.

- [ ] **Step 7: Commit**

```powershell
git add src/services/firestore/students.ts src/services/firestore/students.test.ts firebase/tests/student-import-rules.test.ts
git commit -m "feat(students): luu hoc sinh nhap tu Excel theo nhom" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Giao diện

**Files:** Create `StudentImportModal.tsx`, `StudentImportModal.test.tsx`, `src/features/students/pages/StudentsPage.test.tsx`; Modify `StudentsPage.tsx`, `LinkRequestsPanel.tsx:178`

**Interfaces:**
- Consumes: `readXlsxSheet`, `parseStudentRows`, `importStudents`, `listStudents`, `listClasses`.
- Produces: `StudentImportModal({ open, onClose })`.

- [ ] **Step 1: Viết test**

```tsx
// src/features/students/components/StudentImportModal.test.tsx
// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { renderWithQueryClient } from "@/test/renderWithQueryClient";
import { StudentImportModal } from "@/features/students/components/StudentImportModal";

const mocks = vi.hoisted(() => ({ listStudents: vi.fn(), listClasses: vi.fn(), importStudents: vi.fn(), readXlsxSheet: vi.fn() }));
vi.mock("@/services/firestore/students", () => ({ listStudents: mocks.listStudents, importStudents: mocks.importStudents }));
vi.mock("@/services/firestore/classes", () => ({ listClasses: mocks.listClasses }));
vi.mock("@/utils/readXlsxSheet", () => ({ readXlsxSheet: mocks.readXlsxSheet }));
vi.mock("@/components/feedback/toastContext", () => ({ useToast: () => ({ showToast: vi.fn() }) }));

const onClose = vi.fn();
async function chooseFile() {
  renderWithQueryClient(<StudentImportModal open onClose={onClose} />);
  const input = await screen.findByLabelText(/Chọn file/) as HTMLInputElement;
  await waitFor(() => expect(input.disabled).toBe(false));
  fireEvent.change(input, { target: { files: [new File(["x"], "a.xlsx")] } });
  await screen.findByText("Nguyễn An");
}

describe("StudentImportModal", () => {
  afterEach(cleanup);
  beforeEach(() => {
    onClose.mockReset();
    mocks.listStudents.mockReset().mockResolvedValue([{ id: "HS0001", fullName: "Trùng Tên", dateOfBirth: "" }]);
    mocks.listClasses.mockReset().mockResolvedValue([]);
    mocks.readXlsxSheet.mockReset().mockResolvedValue([["Họ tên", "Ngày sinh"], ["Nguyễn An", "05/03/2015"], ["Trùng Tên", null]]);
    mocks.importStudents.mockReset().mockResolvedValue([{ row: 2, code: "HS0002", status: "saved", message: "" }]);
  });

  test("shows dates in Vietnamese order and leaves doubtful rows unticked", async () => {
    await chooseFile();
    expect(screen.getByText("05/03/2015")).toBeTruthy();
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
    expect(screen.getByRole("button", { name: "Nhập 1 học sinh" })).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox"));
    expect(screen.getByRole("button", { name: "Nhập 2 học sinh" })).toBeTruthy();
  });

  test("two quick clicks save once and closing is locked while saving", async () => {
    let finish: (value: unknown) => void = () => {};
    mocks.importStudents.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    await chooseFile();
    const button = screen.getByRole("button", { name: "Nhập 1 học sinh" });
    fireEvent.click(button); fireEvent.click(button);
    await waitFor(() => expect(mocks.importStudents).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "Đóng hộp thoại" }));
    expect(onClose).not.toHaveBeenCalled();
    finish([{ row: 2, code: "HS0002", status: "saved", message: "" }]);
    await screen.findByText(/Đã lưu 1/);
    expect(screen.queryByRole("button", { name: /^Nhập \d/ })).toBeNull();
  });

  test("shows partial and unknown results", async () => {
    mocks.importStudents.mockResolvedValue([
      { row: 2, code: "HS0002", status: "unknown", message: "Mất kết nối, có thể đã lưu" },
      { row: 3, code: "HS0003", status: "failed", message: "Lớp không còn hoạt động" },
    ]);
    await chooseFile();
    fireEvent.click(screen.getByRole("button", { name: "Nhập 1 học sinh" }));
    expect(await screen.findByText("Đã lưu 0 · Lỗi 1 · Chưa rõ 1")).toBeTruthy();
    expect(screen.getByText(/Lớp không còn hoạt động/)).toBeTruthy();
  });

  test("does not accept a file when the lists fail to load", async () => {
    mocks.listClasses.mockRejectedValue(new Error("x"));
    renderWithQueryClient(<StudentImportModal open onClose={onClose} />);
    expect(await screen.findByText(/Không tải được/)).toBeTruthy();
    expect((screen.getByLabelText(/Chọn file/) as HTMLInputElement).disabled).toBe(true);
  });
});
```

```tsx
// src/features/students/pages/StudentsPage.test.tsx
// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

const auth = vi.hoisted(() => ({ role: "admin" }));
vi.mock("@/features/auth/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/components/ui/PageHeader", () => ({ PageHeader: ({ actions }: { actions: React.ReactNode }) => <div>{actions}</div> }));
vi.mock("@/features/students/components/StudentForm", () => ({ StudentForm: () => null }));
vi.mock("@/features/students/components/StudentsList", () => ({ StudentsList: () => null }));
vi.mock("@/features/students/components/StudentImportModal", () => ({ StudentImportModal: () => null }));

import StudentsPage from "@/features/students/pages/StudentsPage";

afterEach(cleanup);

test.each([["admin", true], ["teacher", false], ["viewer", false]])("%s sees the import button: %s", (role, visible) => {
  auth.role = role as string;
  render(<StudentsPage />);
  expect(screen.queryByRole("button", { name: "Nhập từ Excel" }) !== null).toBe(visible);
});
```

- [ ] **Step 2: Chạy `npx vitest run src/features/students`.** Các test mới phải lỗi.

- [ ] **Step 3: Viết modal**

```tsx
// src/features/students/components/StudentImportModal.tsx
import { useRef, useState, type ChangeEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatInTimeZone } from "date-fns-tz";
import { Download, FileUp } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { ErrorState } from "@/components/feedback/ErrorState";
import { useToast } from "@/components/feedback/toastContext";
import { parseStudentRows, type StudentImportResult } from "@/features/students/utils/studentImport";
import { listClasses } from "@/services/firestore/classes";
import { importStudents, listStudents, type StudentImportOutcome } from "@/services/firestore/students";
import { readXlsxSheet } from "@/utils/readXlsxSheet";

const TOO_BIG = "File quá lớn để đọc trên trình duyệt. Hãy chia thành nhiều file nhỏ hơn rồi nhập lần lượt.";
const showDate = (value: string) => (value ? value.split("-").reverse().join("/") : "Chưa cập nhật");
const OUTCOME_LABEL = { saved: "Đã lưu", failed: "Lỗi", unknown: "Chưa rõ" } as const;

export function StudentImportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const [result, setResult] = useState<StudentImportResult | null>(null);
  const [confirmed, setConfirmed] = useState<number[]>([]);
  const [outcomes, setOutcomes] = useState<StudentImportOutcome[] | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const submitting = useRef(false);

  // Luon doc moi: kiem tra trung ma tren danh sach cu se sai.
  const fresh = { enabled: open && !outcomes, staleTime: 0, refetchOnWindowFocus: false } as const;
  const students = useQuery({ queryKey: ["students", "excel-import"], queryFn: listStudents, ...fresh });
  const classes = useQuery({ queryKey: ["classes", "excel-import"], queryFn: listClasses, ...fresh });
  const loadError = students.isError || classes.isError;
  const ready = students.isSuccess && classes.isSuccess && !students.isFetching && !classes.isFetching;

  const importMutation = useMutation({
    mutationFn: importStudents,
    onSuccess: (items) => { setOutcomes(items); setResult(null); },
    onError: (error) => showToast({ title: "Chưa nhập được học sinh nào", description: error instanceof Error ? error.message : String(error), tone: "error" }),
    onSettled: () => {
      submitting.current = false;
      void queryClient.invalidateQueries({ queryKey: ["students"] });
      void queryClient.invalidateQueries({ queryKey: ["classes"] });
    },
  });

  function reset() {
    setResult(null); setConfirmed([]); setOutcomes(null); setFileError(null);
  }

  function close() {
    if (submitting.current) return;
    reset();
    onClose();
  }

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    reset();
    setReading(true);
    try {
      const rows = await readXlsxSheet(file, TOO_BIG);
      const today = formatInTimeZone(new Date(), "Asia/Ho_Chi_Minh", "yyyy-MM-dd");
      setResult(parseStudentRows(rows, students.data ?? [], classes.data ?? [], today));
    } catch (error) {
      setFileError(error instanceof Error ? error.message : "Không đọc được file Excel.");
    } finally {
      setReading(false);
    }
  }

  const selected = (result?.rows ?? []).filter((item) => item.confirmReason === null || confirmed.includes(item.row));
  const fileLevelError = result?.errors.find((item) => item.row === 0);
  const count = (status: StudentImportOutcome["status"]) => outcomes?.filter((item) => item.status === status).length ?? 0;

  function submit() {
    if (submitting.current || selected.length === 0) return;
    submitting.current = true;
    importMutation.mutate(selected);
  }

  return (
    <Modal open={open} onClose={close} size="2xl" title="Nhập học sinh từ Excel">
      <div className="space-y-4 p-4 sm:p-5">
        {!outcomes && (
          <div className="flex flex-wrap items-center gap-3">
            <a href="/templates/mau-hoc-sinh.xlsx" download className="inline-flex items-center gap-2 text-sm font-semibold text-primary-700 hover:underline">
              <Download size={16} /> Tải file mẫu
            </a>
            <label className={`inline-flex cursor-pointer items-center gap-2 rounded-input border border-neutral-300 px-3 py-2 text-sm font-semibold focus-within:ring-2 focus-within:ring-primary-100 ${ready ? "" : "opacity-50"}`}>
              <FileUp size={16} /> {reading ? "Đang đọc file…" : "Chọn file .xlsx"}
              <input type="file" accept=".xlsx" className="sr-only" onChange={(event) => void handleFile(event)} disabled={!ready || loadError || reading || importMutation.isPending} />
            </label>
            {!ready && !loadError && <span className="text-xs text-neutral-500">Đang tải học sinh và lớp…</span>}
          </div>
        )}

        {loadError && !outcomes && <ErrorState message="Không tải được danh sách học sinh hoặc lớp." onRetry={() => { void students.refetch(); void classes.refetch(); }} />}
        {(fileError || fileLevelError) && <p className="rounded-card bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{fileError ?? fileLevelError?.message}</p>}

        {result && !fileLevelError && (
          <>
            <p className="text-sm text-neutral-700">
              {result.rows.length} em có thể nhập · {result.errors.length} lỗi · {result.skipped.length} bỏ qua · {result.warnings.length} cảnh báo
            </p>
            <div className="max-h-72 overflow-auto rounded-card border border-neutral-200">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 bg-neutral-50 text-xs text-neutral-500">
                  <tr>{["Dòng", "Mã", "Họ tên", "Ngày sinh", "Lớp", "Ngày vào lớp", "Trạng thái", "Cần xác nhận"].map((name) => <th key={name} className="px-3 py-2">{name}</th>)}</tr>
                </thead>
                <tbody>
                  {result.rows.map((item) => (
                    <tr key={item.row} className="border-t border-neutral-100">
                      <td className="px-3 py-1.5">{item.row}</td>
                      <td className="px-3 py-1.5">{item.code}{item.autoCode ? " (tự tạo)" : ""}</td>
                      <td className="px-3 py-1.5">{item.fullName}</td>
                      <td className="px-3 py-1.5">{showDate(item.dateOfBirth)}</td>
                      <td className="px-3 py-1.5">{item.className || "Chưa có lớp"}</td>
                      <td className="px-3 py-1.5">{item.classId ? (item.joinedOn ? showDate(item.joinedOn) : "Ngày nhập") : "—"}</td>
                      <td className="px-3 py-1.5">{item.status === "active" ? "Đang học" : "Đã nghỉ"}</td>
                      <td className="px-3 py-1.5">
                        {item.confirmReason && (
                          <label className="inline-flex items-center gap-2 text-amber-700">
                            <input
                              type="checkbox"
                              checked={confirmed.includes(item.row)}
                              disabled={importMutation.isPending}
                              onChange={(event) => setConfirmed((rows) => event.target.checked ? [...rows, item.row] : rows.filter((row) => row !== item.row))}
                            />
                            {item.confirmReason}. Vẫn nhập
                          </label>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {[
              { items: result.errors, tone: "text-red-700" },
              { items: result.warnings, tone: "text-amber-700" },
              { items: result.skipped, tone: "text-neutral-500" },
            ].filter((group) => group.items.length > 0).map((group) => (
              <ul key={group.tone} className={`max-h-32 space-y-0.5 overflow-auto text-xs ${group.tone}`}>
                {group.items.map((item) => <li key={item.message}>{item.message}</li>)}
              </ul>
            ))}
            <p className="text-xs text-neutral-500">Mã học sinh không đổi được sau khi nhập.</p>
          </>
        )}

        {outcomes && (
          <div role="status" className="space-y-2">
            <p className="text-sm font-semibold">{`Đã lưu ${count("saved")} · Lỗi ${count("failed")} · Chưa rõ ${count("unknown")}`}</p>
            {count("unknown") > 0 && <p className="text-sm text-amber-700">Hãy tải lại trang và kiểm tra các em "Chưa rõ" trước khi nhập lại.</p>}
            <ul className="max-h-72 overflow-auto text-sm">
              {outcomes.map((item) => <li key={item.code}>{`Dòng ${item.row} · ${item.code} · ${OUTCOME_LABEL[item.status]}${item.message ? `: ${item.message}` : ""}`}</li>)}
            </ul>
          </div>
        )}

        <div className="flex justify-end gap-2 border-t border-neutral-200 pt-4">
          <Button onClick={close} disabled={importMutation.isPending}>Đóng</Button>
          {outcomes
            ? <Button onClick={reset}>Chọn file khác</Button>
            : (
              <Button variant="primary" disabled={selected.length === 0 || importMutation.isPending} loading={importMutation.isPending} onClick={submit}>
                {`Nhập ${selected.length} học sinh`}
              </Button>
            )}
        </div>
      </div>
    </Modal>
  );
}
```

- [ ] **Step 4: Gắn nút và sửa ngày sinh trống**

Thay `src/features/students/pages/StudentsPage.tsx` bằng:

```tsx
import { useState } from "react";
import { FileUp, Plus } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { StudentForm } from "@/features/students/components/StudentForm";
import { StudentImportModal } from "@/features/students/components/StudentImportModal";
import { StudentsList } from "@/features/students/components/StudentsList";
import { USER_ROLES } from "@/constants/roles";
import { useAuth } from "@/features/auth/hooks/useAuth";

export default function StudentsPage() {
  const { role } = useAuth();
  const isAdmin = role === USER_ROLES.ADMIN;
  const canCreateStudent = isAdmin || role === USER_ROLES.TEACHER;
  const [open, setOpen] = useState(() => canCreateStudent && new URLSearchParams(window.location.search).get("create") === "student");
  const [importOpen, setImportOpen] = useState(false);

  return (
    <>
      {canCreateStudent && (
        <PageHeader actions={(
          <>
            {isAdmin && <Button icon={<FileUp size={17} />} onClick={() => setImportOpen(true)}>Nhập từ Excel</Button>}
            <Button variant="primary" icon={<Plus size={17} />} onClick={() => setOpen(true)}>Thêm học sinh</Button>
          </>
        )} />
      )}
      <StudentsList />

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        size="lg"
        title="Thêm học sinh"
        description="Nhập thông tin cơ bản, phụ huynh liên kết và đăng ký lớp học."
      >
        <StudentForm onDone={() => setOpen(false)} />
      </Modal>
      {isAdmin && <StudentImportModal open={importOpen} onClose={() => setImportOpen(false)} />}
    </>
  );
}
```

Trong `LinkRequestsPanel.tsx:178`, đổi `{student.dateOfBirth}` thành `{student.dateOfBirth || "Chưa cập nhật"}`. Các nơi còn lại chỉ là ô nhập, so khớp có kiểm tra trống, hoặc đã xử lý.

- [ ] **Step 5: Chạy `npx vitest run src/features/students src/features/users`, `npm run typecheck`, `npm run lint`.** Phải đạt.

- [ ] **Step 6: Commit**

```powershell
git add src/features/students/components/StudentImportModal.tsx src/features/students/components/StudentImportModal.test.tsx src/features/students/pages/StudentsPage.tsx src/features/students/pages/StudentsPage.test.tsx src/features/users/components/LinkRequestsPanel.tsx
git commit -m "feat(students): cua so nhap hoc sinh tu Excel" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: File mẫu

**Files:** Create `scripts/build-student-template.mjs`, `public/templates/mau-hoc-sinh.xlsx`, `src/features/students/utils/studentTemplate.test.ts`

**Interfaces:** Consumes `STUDENT_TEMPLATE_HEADERS`, `parseStudentRows`.

- [ ] **Step 1: Viết test**

```ts
// src/features/students/utils/studentTemplate.test.ts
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
```

- [ ] **Step 2: Chạy `npx vitest run src/features/students/utils/studentTemplate.test.ts`.** Phải lỗi vì chưa có mẫu.

- [ ] **Step 3: Viết script**

```js
// scripts/build-student-template.mjs
// Sinh public/templates/mau-hoc-sinh.xlsx. Chay lai khi doi STUDENT_TEMPLATE_HEADERS; studentTemplate.test.ts bat lech.
import fs from "node:fs";
import path from "node:path";
import { strToU8, zipSync } from "fflate";

const HEADERS = ["Mã học sinh", "Họ tên", "Tên gọi khác", "Ngày sinh", "Lớp", "Ngày vào lớp", "Trạng thái", "Ghi chú"];
const EXAMPLE = [
  HEADERS,
  ["HS0001", "Nguyễn An", "", "31/12/2015", "Toán A", "01/09/2025", "Đang học", "Chỉ họ tên là bắt buộc"],
  ["", "Trần Bình", "", "", "", "", "Đã nghỉ", "Để trống mã thì hệ thống tự tạo"],
];
const escapeXml = (value) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const sheetXml = (rows) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="8" width="20" style="1" customWidth="1"/></cols><sheetData>${rows.map((row, r) => `<row r="${r + 1}">${row.map((value, c) => value === "" ? "" : `<c r="${"ABCDEFGH"[c]}${r + 1}" s="1" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`).join("")}</row>`).join("")}</sheetData></worksheet>`;

const files = {
  "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
  "_rels/.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Hoc sinh" sheetId="1" r:id="rId1"/><sheet name="Vi du" sheetId="2" r:id="rId2"/></sheets></workbook>`,
  "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
  // numFmtId 49 = Text.
  "xl/styles.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf numFmtId="49" applyNumberFormat="1"/></cellXfs></styleSheet>`,
  "xl/worksheets/sheet1.xml": sheetXml([HEADERS]),
  "xl/worksheets/sheet2.xml": sheetXml(EXAMPLE),
};

const output = path.resolve("public/templates/mau-hoc-sinh.xlsx");
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, zipSync(Object.fromEntries(Object.entries(files).map(([name, xml]) => [name, strToU8(xml)]))));
console.log(`Wrote ${output}`);
```

- [ ] **Step 4: Chạy `node scripts/build-student-template.mjs`, rồi chạy lại test.** Phải đạt. Mở mẫu bằng Excel, nhập `001` và `05/03/2015`: cả hai phải giữ nguyên. Nếu máy không có Excel, ghi rõ bước này chưa kiểm tra.

- [ ] **Step 5: Commit**

```powershell
git add scripts/build-student-template.mjs public/templates/mau-hoc-sinh.xlsx src/features/students/utils/studentTemplate.test.ts
git commit -m "feat(students): file mau nhap hoc sinh" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Kiểm tra cuối

- [ ] **Step 1: Chạy toàn bộ kiểm tra**

```powershell
npm run lint
npm run typecheck
npm test
npm run test:rules
npm run build
npm run check:bundle-budget
npm run check:mojibake
```

Nếu có lỗi sẵn từ trước, so với HEAD trước Task 1 và báo rõ; không sửa phần ngoài phạm vi.

- [ ] **Step 2: Chạy thử trên emulator bằng trình duyệt**

Dùng dữ liệu thử, không dùng production. Nhập một file 5 dòng: có mã và lớp, không mã, đã nghỉ, trùng người, ngày sai. Kiểm tra xem trước, kết quả, danh sách lớp, và không có tài liệu mới trong `messenger_delivery_events`. Nhập lại cùng file: không tạo học sinh trùng.

- [ ] **Step 3: Kiểm tra phạm vi bằng `git status --short`.** Không có file ngoài danh sách bị stage hoặc sửa thêm. Không push, merge hay deploy.
