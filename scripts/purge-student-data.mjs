// Xoa toan bo du lieu lop hoc / khoa hoc / hoc sinh tren Firestore production.
// GIU LAI: users + invites cua admin/teacher, settings/*, cau hinh messenger.
// XOA: moi collection khac, users/invites role viewer, chat_threads/*/messages.
//
// KHONG THE HOAN TAC. Bat buoc sao luu truoc:
//   node scripts/export-firestore.mjs --key <key.json>
// Chay thu (chi dem, khong xoa):
//   node scripts/purge-student-data.mjs --key <key.json>
// Xoa that:
//   node scripts/purge-student-data.mjs --key <key.json> --backup <thu-muc-backup> --apply
//
// Spark: moi document xoa = 1 delete (han muc 20.000/ngay). Chay lai neu bi cat giua chung -
// script chi xoa cai con ton tai.
// Tu dung neu co document chua co trong ban sao luu hoac da doi sau khi sao luu - khi do sao luu lai.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import assert from "node:assert/strict";
import { decodeFirestoreFields, parseFlag } from "./firestore-export-data.mjs";

const API = "https://firestore.googleapis.com/v1";
const PROJECT_ID = "edumatrix-vn-576b1";
const STAFF_ROLES = ["admin", "teacher"];

const KEEP = new Set(["settings", "messenger_private_config", "messenger_template_status"]);
const FILTER_BY_ROLE = new Set(["users", "invites"]); // chi xoa doc role khong phai staff
const DELETE = new Set([
  "link_requests", "students", "student_notes", "subjects", "courses", "billing_items", "classes", "enrollments",
  "lesson_plans", "lesson_plan_public", "lesson_plan_templates", "standard_lessons",
  "course_curricula", "course_curriculum_items", "sessions", "session_interactions", "session_student_reviews",
  "attendance", "attendance_summaries", "assignments", "assignment_summaries", "submissions",
  "scores", "student_summaries", "invoices", "payments",
  "announcements", "notification_reads", "chat_threads", "chat_tags", "viewer_dashboard",
  "messenger_connections", "messenger_delivery_events", "messenger_delivery_jobs", "messenger_link_nonces",
  "messenger_oauth_states", "messenger_psid_links", "messenger_conversation_tombstones",
  "message_outbox", "messenger_webhook_events",
  "audit_logs", "account_activity", "usage_events",
]);

/** Doc users/invites bi xoa khi role khong phai staff; doc thieu role duoc giu (an toan). */
export function shouldDeleteByRole(fields) {
  const role = decodeFirestoreFields(fields ?? {}).role;
  return typeof role === "string" && !STAFF_ROLES.includes(role);
}

/** Document chua duoc sao luu dung phien ban hien tai. */
export function notBackedUp(targets, backup) {
  return targets.filter((doc) => backup.get(doc.name.split("/documents/")[1]) !== doc.updateTime);
}

/** Map duong dan document -> updateTime tu thu muc cua export-firestore.mjs. */
export function loadBackup(dir) {
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, "_manifest.json"), "utf8"));
  if (manifest.projectId !== PROJECT_ID) throw new Error(`Backup cua project khac: ${manifest.projectId}`);
  return new Map(Object.keys(manifest.collections).flatMap((name) =>
    JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), "utf8"))
      .map((doc) => [doc.path ?? `${name}/${doc.id}`, doc.updateTime])));
}

function selfCheck() {
  const doc = { name: "projects/p/databases/(default)/documents/chat_threads/t/messages/m", updateTime: "T1" };
  const saved = (time) => new Map([["chat_threads/t/messages/m", time]]);
  assert.equal(notBackedUp([doc], saved("T1")).length, 0, "da sao luu");
  assert.equal(notBackedUp([doc], saved("T0")).length, 1, "doi sau khi sao luu");
  assert.equal(notBackedUp([doc], new Map()).length, 1, "chua sao luu");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "purge-check-"));
  try {
    const write = (file, value) => fs.writeFileSync(path.join(dir, file), JSON.stringify(value));
    write("_manifest.json", { projectId: PROJECT_ID, collections: { students: 1, messages: 1 } });
    write("students.json", [{ id: "HS001", updateTime: "T1" }]);
    write("messages.json", [{ id: "m", path: "chat_threads/t/messages/m", updateTime: "T1" }]);
    assert.deepEqual([...loadBackup(dir).keys()], ["students/HS001", "chat_threads/t/messages/m"]);
    write("_manifest.json", { projectId: "khac", collections: {} });
    assert.throws(() => loadBackup(dir), /project khac/);
  } finally { fs.rmSync(dir, { recursive: true }); }
  const enc = (role) => ({ role: { stringValue: role } });
  assert.ok(shouldDeleteByRole(enc("viewer")) === true, "viewer bi xoa");
  assert.ok(shouldDeleteByRole(enc("admin")) === false, "admin duoc giu");
  assert.ok(shouldDeleteByRole(enc("teacher")) === false, "teacher duoc giu");
  assert.ok(shouldDeleteByRole({}) === false, "thieu role duoc giu");
  for (const name of KEEP) assert.ok(!DELETE.has(name), `${name} vua giu vua xoa`);
  console.log("Self-check OK.");
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes("--self-check")) return selfCheck();
  const keyFile = path.resolve(parseFlag(argv, "--key") ?? "");
  const apply = argv.includes("--apply");
  const backupDir = parseFlag(argv, "--backup");
  if (!parseFlag(argv, "--key") || !fs.existsSync(keyFile)) throw new Error("Required: --key <service-account.json> [--backup <dir> --apply]");
  const key = JSON.parse(fs.readFileSync(keyFile, "utf8"));
  if (key.project_id !== PROJECT_ID) throw new Error(`Wrong project: ${key.project_id}`);
  if (apply && !(backupDir && fs.existsSync(path.join(backupDir, "_manifest.json")))) {
    throw new Error("--apply can --backup <thu muc co _manifest.json> tu export-firestore.mjs.");
  }

  const backup = apply ? loadBackup(backupDir) : null;

  const { GoogleAuth } = await import("google-auth-library");
  const client = await new GoogleAuth({ keyFile, scopes: ["https://www.googleapis.com/auth/datastore"] }).getClient();
  const root = `projects/${PROJECT_ID}/databases/(default)/documents`;
  const base = `${API}/${root}`;

  const listed = await client.request({ url: `${base}:listCollectionIds`, method: "POST", data: { pageSize: 300 } });
  const available = listed.data.collectionIds ?? [];
  const unknown = available.filter((name) => !KEEP.has(name) && !DELETE.has(name) && !FILTER_BY_ROLE.has(name));
  if (unknown.length) throw new Error(`Collection chua phan loai, dung lai: ${unknown.join(", ")}`);

  const targets = []; // { name, updateTime } cua document can xoa
  const summary = {};
  for (const collection of available.filter((name) => !KEEP.has(name)).sort()) {
    let pageToken = "";
    let kept = 0;
    let removed = 0;
    do {
      const url = `${base}/${collection}?pageSize=300${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`;
      const page = await client.request({ url });
      for (const doc of page.data.documents ?? []) {
        if (FILTER_BY_ROLE.has(collection) && !shouldDeleteByRole(doc.fields)) { kept += 1; continue; }
        targets.push({ name: doc.name, updateTime: doc.updateTime });
        removed += 1;
      }
      pageToken = page.data.nextPageToken ?? "";
    } while (pageToken);
    summary[collection] = { removed, kept };
  }

  // Subcollection duy nhat trong rules: chat_threads/{id}/messages - xoa doc cha khong xoa con.
  const messages = await client.request({
    url: `${base}:runQuery`, method: "POST",
    data: { structuredQuery: { from: [{ collectionId: "messages", allDescendants: true }], select: { fields: [] } } },
  });
  const messageDocs = (messages.data ?? []).flatMap((row) => row.document ? [{ name: row.document.name, updateTime: row.document.updateTime }] : []);
  for (const doc of messageDocs) targets.push(doc);
  summary["chat_threads/*/messages"] = { removed: messageDocs.length, kept: 0 };

  console.table(summary);
  console.log(`Giu nguyen: ${[...KEEP].join(", ")}`);
  console.log(`Tong can xoa: ${targets.length} document.`);
  if (!apply) return console.log("DRY RUN - chua xoa gi. Them --backup <dir> --apply de xoa that.");

  const missing = notBackedUp(targets, backup);
  if (missing.length) throw new Error(`${missing.length} document chua co trong ban sao luu hoac da thay doi (vd ${missing[0].name.split("/documents/")[1]}). Sao luu lai roi chay tiep. Chua xoa gi.`);

  for (let index = 0; index < targets.length; index += 500) {
    const chunk = targets.slice(index, index + 500);
    await client.request({ url: `${base}:commit`, method: "POST", data: { writes: chunk.map(({ name, updateTime }) => ({ delete: name, currentDocument: { updateTime } })) } });
    console.log(`  da xoa ${Math.min(index + 500, targets.length)}/${targets.length}`);
  }
  console.log("Xong. Tai khoan Firebase Auth cua viewer van con - xoa trong Firebase Console neu can.");
}

main().catch((error) => {
  console.error(error.message ?? error);
  process.exit(1);
});
