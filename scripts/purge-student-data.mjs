// Xoa toan bo du lieu lop hoc / khoa hoc / hoc sinh tren Firestore production.
// GIU LAI: users + invites cua admin/teacher, settings/*, billing_items, cau hinh messenger.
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

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import assert from "node:assert/strict";
import { decodeFirestoreFields, parseFlag } from "./firestore-export-data.mjs";

const API = "https://firestore.googleapis.com/v1";
const PROJECT_ID = "edumatrix-vn-576b1";
const STAFF_ROLES = ["admin", "teacher"];

const KEEP = new Set(["settings", "billing_items", "messenger_private_config", "messenger_template_status"]);
const FILTER_BY_ROLE = new Set(["users", "invites"]); // chi xoa doc role khong phai staff
const DELETE = new Set([
  "link_requests", "students", "subjects", "courses", "classes", "enrollments",
  "lesson_plans", "lesson_plan_public", "lesson_plan_templates", "standard_lessons",
  "course_curricula", "course_curriculum_items", "sessions", "session_interactions", "session_student_reviews",
  "attendance", "attendance_summaries", "assignments", "assignment_summaries", "submissions",
  "scores", "student_summaries", "invoices", "payments",
  "announcements", "notification_reads", "chat_threads", "chat_tags", "viewer_dashboard",
  "messenger_connections", "messenger_delivery_events", "messenger_delivery_jobs", "messenger_link_nonces",
  "messenger_oauth_states", "messenger_psid_links", "messenger_conversation_tombstones",
  "audit_logs", "account_activity", "usage_events",
]);

/** Doc users/invites bi xoa khi role khong phai staff; doc thieu role duoc giu (an toan). */
export function shouldDeleteByRole(fields) {
  const role = decodeFirestoreFields(fields ?? {}).role;
  return typeof role === "string" && !STAFF_ROLES.includes(role);
}

function selfCheck() {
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

  const { GoogleAuth } = await import("google-auth-library");
  const client = await new GoogleAuth({ keyFile, scopes: ["https://www.googleapis.com/auth/datastore"] }).getClient();
  const root = `projects/${PROJECT_ID}/databases/(default)/documents`;
  const base = `${API}/${root}`;

  const listed = await client.request({ url: `${base}:listCollectionIds`, method: "POST", data: { pageSize: 300 } });
  const available = listed.data.collectionIds ?? [];
  const unknown = available.filter((name) => !KEEP.has(name) && !DELETE.has(name) && !FILTER_BY_ROLE.has(name));
  if (unknown.length) throw new Error(`Collection chua phan loai, dung lai: ${unknown.join(", ")}`);

  const targets = []; // ten day du cua document can xoa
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
        targets.push(doc.name);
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
  const messageNames = (messages.data ?? []).map((row) => row.document?.name).filter(Boolean);
  targets.push(...messageNames);
  summary["chat_threads/*/messages"] = { removed: messageNames.length, kept: 0 };

  console.table(summary);
  console.log(`Giu nguyen: ${[...KEEP].join(", ")}`);
  console.log(`Tong can xoa: ${targets.length} document.`);
  if (!apply) return console.log("DRY RUN - chua xoa gi. Them --backup <dir> --apply de xoa that.");

  for (let index = 0; index < targets.length; index += 500) {
    const chunk = targets.slice(index, index + 500);
    await client.request({ url: `${base}:commit`, method: "POST", data: { writes: chunk.map((name) => ({ delete: name })) } });
    console.log(`  da xoa ${Math.min(index + 500, targets.length)}/${targets.length}`);
  }
  console.log("Xong. Tai khoan Firebase Auth cua viewer van con - xoa trong Firebase Console neu can.");
}

main().catch((error) => {
  console.error(error.message ?? error);
  process.exit(1);
});
