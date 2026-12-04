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
