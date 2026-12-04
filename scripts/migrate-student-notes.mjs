// Chuyen students.staffNote (phu huynh doc duoc) sang student_notes/{id}, va xoa ban chep trong viewer_dashboard.
// Chay SAU khi deploy rules, web va Worker moi (Worker cu se chep lai ghi chu vao viewer_dashboard).
//
// Chay thu: FIREBASE_PROJECT_ID=... node scripts/migrate-student-notes.mjs [--key <key.json>]
// Khong co --key thi dung phien dang nhap Firebase CLI (firebase login).
// Chay that: them --apply (tu sao luu vao backups/ truoc khi ghi).
// Emulator:  FIRESTORE_EMULATOR_HOST=127.0.0.1:8091 FIREBASE_PROJECT_ID=demo-edumatrix node scripts/migrate-student-notes.mjs
//
// Spark: 1 read/hoc sinh + 1 read/student_notes + 1 read/viewer_dashboard; toi da 2 write/hoc sinh co ghi chu.
// Chay lai an toan: ho so da chuyen khong con truong staffNote. Document doi giua chung thi ca lo bi tu choi, chay lai la duoc.

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { parseFlag } from "./firestore-export-data.mjs";

const projectId = process.env.FIREBASE_PROJECT_ID;
if (!projectId) {
  console.error("Set FIREBASE_PROJECT_ID explicitly (no default to production).");
  process.exit(1);
}
const argv = process.argv.slice(2);
const apply = argv.includes("--apply");
const emulator = process.env.FIRESTORE_EMULATOR_HOST;
const keyFlag = parseFlag(argv, "--key");
const root = `projects/${projectId}/databases/(default)/documents`;
const base = `${emulator ? `http://${emulator}` : "https://firestore.googleapis.com"}/v1/${root}`;

async function createRequest() {
  if (emulator) return async () => ({ authorization: "Bearer owner" });
  if (!keyFlag) {
    const firebaseAuth = createRequire(import.meta.url)("firebase-tools/lib/auth");
    const account = firebaseAuth.getGlobalDefaultAccount();
    if (!account?.tokens?.refresh_token) throw new Error("Chua dang nhap Firebase CLI va khong co --key.");
    return async () => {
      const token = await firebaseAuth.getAccessToken(account.tokens.refresh_token, []);
      return { authorization: `Bearer ${token.access_token}` };
    };
  }
  const key = JSON.parse(fs.readFileSync(path.resolve(keyFlag), "utf8"));
  if (key.project_id !== projectId) throw new Error(`Wrong project: ${key.project_id}`);
  const { GoogleAuth } = await import("google-auth-library");
  const client = await new GoogleAuth({ keyFile: path.resolve(keyFlag), scopes: ["https://www.googleapis.com/auth/datastore"] }).getClient();
  return (url) => client.getRequestHeaders(url);
}
const authHeaders = await createRequest();

async function request(url, body) {
  const response = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: { ...await authHeaders(String(url)), "content-type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) throw new Error(`Firestore ${response.status}: ${(await response.text()).slice(0, 300)}`);
  return response.json();
}

async function list(collection) {
  const documents = [];
  let pageToken = "";
  do {
    const url = new URL(`${base}/${collection}`);
    url.searchParams.set("pageSize", "300");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const page = await request(url);
    documents.push(...(page.documents ?? []));
    pageToken = page.nextPageToken ?? "";
  } while (pageToken);
  return documents;
}

const idOf = (document) => document.name.split("/").pop();
const [students, notes, dashboards] = await Promise.all(["students", "student_notes", "viewer_dashboard"].map(list));
const existingNotes = new Map(notes.map((note) => [idOf(note), note]));

const conflicts = [];
const groups = []; // moi nhom phai nam trong cung mot commit
const touched = [];
let moved = 0;
for (const student of students) {
  if (!student.fields?.staffNote) continue;
  const text = student.fields.staffNote.stringValue ?? "";
  const existing = existingNotes.get(idOf(student));
  // Hai ghi chu khac nhau: khong tu chon, de nguoi xem quyet dinh.
  if (existing && text && existing.fields?.staffNote?.stringValue !== text) { conflicts.push(idOf(student)); continue; }
  const writes = [{
    update: { name: student.name, fields: {} }, updateMask: { fieldPaths: ["staffNote"] },
    currentDocument: { updateTime: student.updateTime },
  }];
  if (text && !existing) {
    moved += 1;
    writes.push({
      update: {
        name: `${root}/student_notes/${idOf(student)}`,
        fields: { staffNote: { stringValue: text }, updatedAt: { timestampValue: new Date().toISOString() } },
      },
      currentDocument: { exists: false },
    });
  }
  groups.push(writes);
  touched.push(student);
}
// Worker tu tao lai ban tong hop nay khi phu huynh mo trang Tong quan.
const leaking = dashboards.filter((item) => JSON.stringify(item.fields?.students ?? {}).includes('"staffNote":'));
for (const item of leaking) groups.push([{ delete: item.name, currentDocument: { updateTime: item.updateTime } }]);

console.log(JSON.stringify({
  mode: apply ? "apply" : "dry-run", projectId, students: students.length,
  profilesToClean: touched.length, notesToMove: moved, dashboardsToDelete: leaking.length, conflicts,
}, null, 2));

if (!apply) {
  console.log("Chua ghi gi. Them --apply de chay that.");
} else if (groups.length) {
  fs.mkdirSync("backups", { recursive: true });
  const backupPath = path.resolve("backups", `student-notes-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  fs.writeFileSync(backupPath, JSON.stringify({ projectId, documents: [...touched, ...leaking] }, null, 2));
  console.log(`Da sao luu: ${backupPath}`);
  for (let index = 0; index < groups.length; index += 200) {
    await request(`${base}:commit`, { writes: groups.slice(index, index + 200).flat() });
    console.log(`  xong ${Math.min(index + 200, groups.length)}/${groups.length}`);
  }
}
