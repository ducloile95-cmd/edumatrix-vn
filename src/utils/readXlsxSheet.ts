export type SheetCell = string | number | boolean | Date | null | undefined;
export class XlsxReadError extends Error {}

const MAX_FILE_BYTES = 2 * 1024 * 1024;

export async function readXlsxSheet(file: File, tooBigMessage: string, rejectErrorCells = false): Promise<SheetCell[][]> {
  if (!file.name.toLowerCase().endsWith(".xlsx")) throw new XlsxReadError("Chỉ nhận file .xlsx");
  if (file.size > MAX_FILE_BYTES) throw new XlsxReadError("File vượt quá 2 MB");
  try {
    // Tai luoi. CSP chan blob: Worker -> tu choi som file ma fflate se can worker.
    const [{ readSheet }, { needsUnzipWorker }, { strFromU8, unzipSync }] = await Promise.all([
      import("read-excel-file/universal"),
      import("@/utils/xlsxWorkerCheck"),
      import("fflate"),
    ]);
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (needsUnzipWorker(bytes)) throw new XlsxReadError(tooBigMessage);
    // Thu vien doc o #N/A, #REF!... thanh o trong -> phai bat tu XML, ke ca o sheet khac.
    if (rejectErrorCells) {
      const sheets = unzipSync(bytes, { filter: (entry) => entry.name.startsWith("xl/worksheets/") && entry.name.endsWith(".xml") });
      if (Object.values(sheets).some((sheet) => /<c [^>]*t="e"/.test(strFromU8(sheet)))) {
        throw new XlsxReadError("File có ô lỗi Excel như #N/A hoặc #REF!. Hãy sửa hoặc xóa các ô đó (ở mọi sheet) rồi chọn lại.");
      }
    }
    return (await readSheet(bytes)) as unknown as SheetCell[][];
  } catch (error) {
    if (error instanceof XlsxReadError) throw error;
    throw new XlsxReadError("Không đọc được file Excel. Hãy dùng file mẫu và lưu ở định dạng .xlsx.");
  }
}
