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

  test.each(["A/B", "A B", "..", "__x__", "A".repeat(51)])("rejects code %s", (code) => {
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
