import { strToU8, zipSync } from "fflate";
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

  test("rejects Excel error cells only when asked", async () => {
    const bytes = zipSync({ "xl/worksheets/sheet1.xml": strToU8('<c r="E2" t="e"><v>#N/A</v></c>') });
    const file = { name: "a.xlsx", size: bytes.length, arrayBuffer: async () => bytes.slice().buffer } as unknown as File;
    await expect(readXlsxSheet(file, "quá lớn", true)).rejects.toThrow("ô lỗi");
    await expect(readXlsxSheet(file, "quá lớn")).resolves.toEqual([["Họ tên"]]);
  });

  test("explains an unreadable file", async () => {
    mocks.readSheet.mockRejectedValue(new Error("bad zip"));
    await expect(readXlsxSheet(fileOf("a.xlsx"), "quá lớn")).rejects.toThrow("Không đọc được file Excel");
  });
});
