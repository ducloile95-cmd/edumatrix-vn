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
    // Firestore giu rieng ID dang __x__.
    if (code && (!/^[\p{L}\p{N}_-]{1,50}$/u.test(code) || /^__.*__$/.test(code))) messages.push("mã học sinh chỉ gồm chữ, số, _ và -, tối đa 50 ký tự, không có dạng __x__");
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
