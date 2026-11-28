import { describe, expect, test } from "vitest";
import { strToU8, zipSync } from "fflate";
import { needsUnzipWorker } from "@/features/lesson-plans/utils/xlsxWorkerCheck";

const xml = (bytes: number) => strToU8(`<x>${"a".repeat(bytes)}</x>`);

describe("needsUnzipWorker", () => {
  test("is false for a small workbook", () => {
    expect(needsUnzipWorker(zipSync({ "xl/worksheets/sheet1.xml": xml(1000) }))).toBe(false);
  });

  test("is true when an XML part is 512 KB or more and compresses well", () => {
    expect(needsUnzipWorker(zipSync({ "xl/sharedStrings.xml": xml(600_000) }))).toBe(true);
  });

  test("is false for a large part stored without compression", () => {
    expect(needsUnzipWorker(zipSync({ "xl/sharedStrings.xml": xml(600_000) }, { level: 0 }))).toBe(false);
  });

  test("is false for bytes that are not a zip (the reader reports that error itself)", () => {
    expect(needsUnzipWorker(strToU8("not a zip"))).toBe(false);
  });
});
