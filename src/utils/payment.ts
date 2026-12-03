import { formatInTimeZone } from "date-fns-tz";
import { normalizeName } from "@/utils/studentMatch";
// Thang theo gio Viet Nam, khong theo mui gio cua may nguoi tao hoa don.
export function createInvoiceCode(studentId:string,idSuffix:string,date=new Date()):string{return `HP-${studentId.toUpperCase()}-${formatInTimeZone(date,"Asia/Ho_Chi_Minh","yyyyMM")}-${idSuffix.slice(-4).toUpperCase()}`;}
const MAX_PAYMENT_CONTENT = 50;

// Ngan hang chi nhan chu khong dau va so.
function toTransferText(value?: string): string {
  return normalizeName(value).replace(/[^a-z0-9]+/g, " ").trim().toUpperCase();
}

/** Ma hoa don dung dau de khong bao gio bi cat khi doi soat; ten qua dai thi bo ho/dem truoc, giu ten goi. */
export function createPaymentContent(invoiceCode: string, studentName?: string, className?: string): string {
  const code = invoiceCode.split("-").join(" ");
  const classText = toTransferText(className);
  const nameWords = toTransferText(studentName).split(" ");
  const join = () => [code, nameWords.join(" "), classText].filter(Boolean).join(" ");
  while (nameWords.length > 1 && join().length > MAX_PAYMENT_CONTENT) nameWords.shift();
  return code + join().slice(code.length, Math.max(code.length, MAX_PAYMENT_CONTENT)).trimEnd();
}

interface VietQrImageInput {
  bankBin: string;
  accountNumber: string;
  accountName: string;
  amount: number;
  content: string;
  template?: string;
}

function safePathSegment(value: string): string {
  return encodeURIComponent(value.trim().replace(/[^a-zA-Z0-9_]/g, ""));
}

/**
 * VietQR Quick Link khong can client-id/API key, phu hop voi Spark client-side.
 * Anh duoc tao boi img.vietqr.io; QR chi ho tro chuyen khoan, khong xac nhan giao dich.
 */
export function buildVietQrImageUrl(input: VietQrImageInput): string {
  const bank = safePathSegment(input.bankBin);
  const account = safePathSegment(input.accountNumber);
  const template = safePathSegment(input.template || "compact2") || "compact2";
  const params = new URLSearchParams();
  if (Number.isFinite(input.amount) && input.amount > 0) params.set("amount", String(Math.round(input.amount)));
  if (input.content.trim()) params.set("addInfo", input.content.trim().slice(0, MAX_PAYMENT_CONTENT));
  if (input.accountName.trim()) params.set("accountName", input.accountName.trim().slice(0, 50));
  return `https://img.vietqr.io/image/${bank}-${account}-${template}.png?${params.toString()}`;
}
