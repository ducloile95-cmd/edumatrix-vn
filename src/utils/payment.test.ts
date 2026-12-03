import { describe, expect, test } from "vitest";
import { buildVietQrImageUrl, createInvoiceCode, createPaymentContent } from "@/utils/payment";

describe("payment helpers", () => {
  test("uses the Vietnam month for the invoice code (C6)", () => {
    // 31/07 17:30Z = 01/08 00:30 gio Viet Nam
    expect(createInvoiceCode("hs001", "abc123XYZ", new Date("2026-07-31T17:30:00.000Z"))).toBe("HP-HS001-202608-3XYZ");
  });
  test("creates reconcilable invoice code", () => expect(createInvoiceCode("hs001", "abc123XYZ", new Date("2026-07-01"))).toBe("HP-HS001-202607-3XYZ"));
  test("distinguishes two invoices for the same student and month", () =>
    expect(createInvoiceCode("hs001", "invoice-aaa", new Date("2026-07-01"))).not.toBe(createInvoiceCode("hs001", "invoice-bbb", new Date("2026-07-01"))));
  test("creates transfer content", () => expect(createPaymentContent("HP-HS001-202607")).toBe("HP HS001 202607"));
  test("adds student and class names without diacritics", () =>
    expect(createPaymentContent("HP-HS001-202607-3XYZ", "Nguyễn Đức Anh", "Toán 9A1")).toBe("HP HS001 202607 3XYZ NGUYEN DUC ANH TOAN 9A1"));
  test("drops leading name words first when over 50 characters", () =>
    expect(createPaymentContent("HP-HS001-202607-3XYZ", "Nguyễn Hoàng Phương Thảo", "Toán (nâng cao) 9A1")).toBe("HP HS001 202607 3XYZ PHUONG THAO TOAN NANG CAO 9A1"));
  test("cuts a long class name but never the invoice code", () => {
    const content = createPaymentContent("HP-HS001-202607-3XYZ", "Anh", "Lớp luyện thi học sinh giỏi quốc gia");
    expect(content.length).toBeLessThanOrEqual(50);
    expect(content.startsWith("HP HS001 202607 3XYZ ANH LOP LUYEN THI")).toBe(true);
    const longCode = "HP-" + "A".repeat(60);
    expect(createPaymentContent(longCode, "Anh", "9A1")).toBe("HP " + "A".repeat(60));
  });
  test("builds an encoded VietQR Quick Link", () => {
    const url = new URL(buildVietQrImageUrl({
      bankBin: "970436",
      accountNumber: "012345678901",
      accountName: "EDUMATRIX VIET NAM",
      amount: 5_000_000,
      content: "HP HS001 202607",
    }));
    expect(url.origin).toBe("https://img.vietqr.io");
    expect(url.pathname).toBe("/image/970436-012345678901-compact2.png");
    expect(url.searchParams.get("amount")).toBe("5000000");
    expect(url.searchParams.get("addInfo")).toBe("HP HS001 202607");
  });
});
