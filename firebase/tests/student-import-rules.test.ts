import { afterAll, beforeAll, beforeEach, describe, test } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { arrayUnion, doc, runTransaction, serverTimestamp, setDoc, Timestamp } from "firebase/firestore";

let testEnv: RulesTestEnvironment;
const codes = Array.from({ length: 10 }, (_item, index) => `IMP${index}`);

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: "edumatrix-vn-rules-test-student-import",
    firestore: {
      rules: fs.readFileSync(path.resolve(__dirname, "../firestore.rules"), "utf8"),
      host: "localhost",
      port: Number(process.env.FIRESTORE_EMULATOR_PORT ?? 8091),
    },
  });
});
afterAll(async () => { await testEnv?.cleanup(); });

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const now = Timestamp.now();
    for (const role of ["admin", "teacher", "viewer"]) {
      await setDoc(doc(db, "users", role), {
        email: `${role}@example.com`, displayName: role, photoURL: null, role,
        studentIds: [], status: "active", createdAt: now, updatedAt: now,
      });
    }
    await setDoc(doc(db, "classes", "c1"), {
      name: "Toán A", courseId: "course1", subjectIds: ["TOAN"], teacherIds: ["teacher"], studentIds: [],
      scheduleText: "", location: "", status: "active", createdAt: now, updatedAt: now,
    });
  });
});

const dbAs = (role: string) => testEnv.authenticatedContext(role, { email: `${role}@example.com`, email_verified: true }).firestore();

function importGroup(
  role: string,
  { classId, status = "active", note = "", noteIn = "notes" }: { classId: string | null; status?: string; note?: string; noteIn?: "student" | "notes" },
) {
  const db = dbAs(role);
  return runTransaction(db, async (transaction) => {
    const refs = codes.map((code) => doc(db, "students", code));
    if (classId) await transaction.get(doc(db, "classes", classId));
    await Promise.all(refs.map((ref) => transaction.get(ref)));
    codes.forEach((code, index) => {
      transaction.set(refs[index], {
        studentCode: code, fullName: code, nickname: "", dateOfBirth: "", parentUids: [],
        currentClassIds: classId ? [classId] : [], teacherIds: classId ? ["teacher"] : [],
        ...(noteIn === "student" ? { staffNote: note } : {}),
        status, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      });
      if (note && noteIn === "notes") transaction.set(doc(db, "student_notes", code), { staffNote: note, updatedAt: serverTimestamp() });
      if (classId) transaction.set(doc(db, "enrollments", `${classId}_${code}`), {
        classId, courseId: "course1", studentId: code, status: "active",
        joinedAt: Timestamp.fromDate(new Date("2025-09-01T00:00:00+07:00")), endedAt: null, version: 1, updatedAt: serverTimestamp(),
      });
    });
    if (classId) transaction.update(doc(db, "classes", classId), { studentIds: arrayUnion(...codes), updatedAt: serverTimestamp() });
  });
}

describe("student import group", () => {
  test("admin saves ten students in one class", async () => {
    await assertSucceeds(importGroup("admin", { classId: "c1" }));
  });
  test("admin saves ten inactive students without a class", async () => {
    await assertSucceeds(importGroup("admin", { classId: null, status: "inactive" }));
  });
  test("a staff note inside the student record is rejected", async () => {
    await assertFails(importGroup("admin", { classId: "c1", note: "Lịch T3, T5", noteIn: "student" }));
  });
  test("admin saves ten students in one class with notes in student_notes", async () => {
    await assertSucceeds(importGroup("admin", { classId: "c1", note: "Lịch T3, T5" }));
  });
  test("teacher and viewer cannot create classless students", async () => {
    await assertFails(importGroup("teacher", { classId: null }));
    await assertFails(importGroup("viewer", { classId: null }));
  });
  test("a leftover enrollment blocks the whole group", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "enrollments", "c1_IMP0"), {
        classId: "c1", courseId: "course1", studentId: "IMP0", status: "ended",
        joinedAt: Timestamp.fromDate(new Date("2024-01-01")), endedAt: Timestamp.now(), version: 1, updatedAt: Timestamp.now(),
      });
    });
    await assertFails(importGroup("admin", { classId: "c1" }));
  });
});
