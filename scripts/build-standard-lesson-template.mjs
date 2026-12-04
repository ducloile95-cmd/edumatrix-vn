// Sinh public/templates/mau-bai-chuan.xlsx (xlsx toi gian, chuoi inline).
// fflate co san qua read-excel-file. Chay lai khi doi TEMPLATE_HEADERS; test standardLessonTemplate.test.ts bat lech.
import fs from "node:fs";
import path from "node:path";
import { strToU8, zipSync } from "fflate";

const HEADERS = [
  "STT bài", "Mã môn", "Bộ giáo án", "Tên bài", "Thời lượng (phút)",
  "Mục tiêu kiến thức", "Mục tiêu kỹ năng", "Mục tiêu thái độ",
  "Chuẩn bị GV", "Chuẩn bị HS", "Bài tập về nhà",
  "Tên hoạt động", "Phút hoạt động", "Nội dung", "Kết quả mong đợi",
];
const EXAMPLE = [
  HEADERS,
  [1, "TOAN", "Toán - Hệ A", "Phân số", 90, "Hiểu khái niệm phân số", "Đọc, viết phân số", "Hứng thú học", "Bảng phụ, hình tròn chia phần", "Vở, bút màu", "Bài 1-3 trang 12", "Khởi động", 10, "Trò chơi chia bánh", "HS nhận ra phần bằng nhau"],
  [null, null, null, null, null, null, null, null, null, null, null, "Hình thành kiến thức", 50, "Giới thiệu tử số, mẫu số", "HS đọc, viết được phân số"],
  [null, null, null, null, null, null, null, null, null, null, null, "Luyện tập", 30, "Bài tập 1-5", "HS làm đúng 4/5 bài"],
];

const escapeXml = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const columnName = (index) => {
  let name = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
};
const sheetXml = (rows) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.map((row, r) => `<row r="${r + 1}">${row.map((value, c) => {
  if (value === null || value === undefined) return "";
  const ref = `${columnName(c)}${r + 1}`;
  return typeof value === "number"
    ? `<c r="${ref}"><v>${value}</v></c>`
    : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
}).join("")}</row>`).join("")}</sheetData></worksheet>`;

const files = {
  "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
  "_rels/.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Bai chuan" sheetId="1" r:id="rId1"/><sheet name="Vi du" sheetId="2" r:id="rId2"/></sheets></workbook>`,
  "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
  "xl/styles.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="1"><xf/></cellXfs></styleSheet>`,
  "xl/worksheets/sheet1.xml": sheetXml([HEADERS]),
  "xl/worksheets/sheet2.xml": sheetXml(EXAMPLE),
};

const output = path.resolve("public/templates/mau-bai-chuan.xlsx");
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, zipSync(Object.fromEntries(Object.entries(files).map(([name, xml]) => [name, strToU8(xml)]))));
console.log(`Wrote ${output}`);
