import { afterAll, beforeAll, beforeEach, describe, test } from "vitest";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { arrayUnion, doc, serverTimestamp, setDoc, Timestamp, updateDoc, writeBatch } from "firebase/firestore";
import fs from "node:fs";
import path from "node:path";

// Giao vien tao hoc sinh vao lop minh: ho so, ghi danh, su kien thong bao va si so lop trong mot lan ghi
// (giong createStudentWithRelations). Su kien thong bao phai chap nhan hoc sinh chi ton tai sau lan ghi do.
let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: "teacher-create-student-rules",
    firestore: {
      rules: fs.readFileSync(path.resolve(__dirname, "../firestore.rules"), "utf8"),
      host: "localhost",
      port: Number(process.env.FIRESTORE_EMULATOR_PORT ?? 8091),
    },
  });
}, 60_000);
afterAll(async () => env.cleanup());

const now = Timestamp.now();
const klass = (teacherIds: string[]) => ({
  name: "Lop", courseId: "course-1", subjectIds: ["m"], teacherIds, studentIds: [], scheduleText: "", location: "",
  status: "active", createdAt: now, updatedAt: now,
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "users/teacher-a"), { role: "teacher", status: "active", studentIds: [] });
    await setDoc(doc(db, "users/teacher-b"), { role: "teacher", status: "active", studentIds: [] });
    await setDoc(doc(db, "courses/course-1"), { status: "active", teacherIds: ["teacher-a", "teacher-b"], subjectIds: ["m"] });
    await setDoc(doc(db, "classes/class-a"), klass(["teacher-a"]));
    await setDoc(doc(db, "classes/class-b"), klass(["teacher-b"]));
    await setDoc(doc(db, "students/OLD"), {
      studentCode: "OLD", fullName: "Cu", dateOfBirth: "2015-01-01", parentUids: [], currentClassIds: ["class-b"],
      teacherIds: ["teacher-b"], status: "active", createdAt: now, updatedAt: now,
    });
  });
});

function createInClass(uid: string, studentId: string, classId: string, teacherIds: string[]) {
  const db = env.authenticatedContext(uid).firestore();
  const batch = writeBatch(db);
  const enrollmentId = `${classId}_${studentId}`;
  const eventId = `enrollment_completed:${enrollmentId}:v1`;
  batch.set(doc(db, "students", studentId), {
    studentCode: studentId, fullName: "Moi", nickname: "", dateOfBirth: "2015-01-01", parentUids: [],
    currentClassIds: [classId], teacherIds, status: "active", createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, "enrollments", enrollmentId), {
    classId, courseId: "course-1", studentId, status: "active", joinedAt: serverTimestamp(), endedAt: null, version: 1,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, "messenger_delivery_events", eventId), {
    eventType: "enrollment_completed", entityId: enrollmentId, sourceId: enrollmentId, studentId, version: 1,
    actorUid: uid, idempotencyKey: eventId, status: "pending", attempts: 0, lastErrorCode: null, leaseUntil: null,
    nextAttemptAt: serverTimestamp(), createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, "classes", classId), { studentIds: arrayUnion(studentId), updatedAt: serverTimestamp() });
  return batch.commit();
}

describe("teacher creates a student in their class", () => {
  test("the whole write succeeds for the class teacher", async () => {
    await assertSucceeds(createInClass("teacher-a", "NEW1", "class-a", ["teacher-a"]));
  });

  test("still refused for another teacher's class", async () => {
    await assertFails(createInClass("teacher-a", "NEW2", "class-b", ["teacher-b"]));
    await assertFails(createInClass("teacher-a", "NEW3", "class-b", ["teacher-a"]));
  });

  test("a teacher cannot queue an event for an existing student they do not teach", async () => {
    const db = env.authenticatedContext("teacher-a").firestore();
    const eventId = "enrollment_completed:x:v1";
    await assertFails(setDoc(doc(db, "messenger_delivery_events", eventId), {
      eventType: "enrollment_completed", entityId: "x", sourceId: "x", studentId: "OLD", version: 1,
      actorUid: "teacher-a", idempotencyKey: eventId, status: "pending", attempts: 0, lastErrorCode: null, leaseUntil: null,
      nextAttemptAt: serverTimestamp(), createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    }));
    await assertFails(updateDoc(doc(db, "students/OLD"), { teacherIds: ["teacher-b", "teacher-a"], updatedAt: serverTimestamp() }));
  });
});
