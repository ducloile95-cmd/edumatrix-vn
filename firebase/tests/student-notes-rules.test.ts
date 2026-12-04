import { afterAll, beforeAll, beforeEach, describe, test } from "vitest";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, deleteDoc, deleteField, doc, getDoc, getDocs, setDoc, Timestamp, updateDoc, writeBatch } from "firebase/firestore";
import fs from "node:fs";
import path from "node:path";

// Ghi chu noi bo phai nam ngoai ho so hoc sinh, vi phu huynh doc duoc toan bo students/{id}.
let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: "student-notes-rules",
    firestore: {
      rules: fs.readFileSync(path.resolve(__dirname, "../firestore.rules"), "utf8"),
      host: "localhost",
      port: Number(process.env.FIRESTORE_EMULATOR_PORT ?? 8091),
    },
  });
}, 60_000);
afterAll(async () => env.cleanup());

const student = (code: string, extra: Record<string, unknown> = {}) => ({
  studentCode: code, fullName: "Hoc sinh", nickname: "", dateOfBirth: "2015-01-01", parentUids: ["parent"],
  currentClassIds: ["class-a"], teacherIds: ["teacher-a"], status: "active",
  createdAt: Timestamp.now(), updatedAt: Timestamp.now(), ...extra,
});
const note = (staffNote: unknown = "bi mat") => ({ staffNote, updatedAt: Timestamp.now() });

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "users/admin"), { role: "admin", status: "active", studentIds: [] });
    await setDoc(doc(db, "users/teacher-a"), { role: "teacher", status: "active", studentIds: [] });
    await setDoc(doc(db, "users/teacher-b"), { role: "teacher", status: "active", studentIds: [] });
    await setDoc(doc(db, "users/parent"), { role: "viewer", status: "active", studentIds: ["S1", "S2"] });
    await setDoc(doc(db, "classes/class-a"), { teacherIds: ["teacher-a"], studentIds: ["S1"], status: "active" });
    await setDoc(doc(db, "students/S1"), student("S1"));
    await setDoc(doc(db, "students/S2"), student("S2", { staffNote: "ghi chu cu" }));
    await setDoc(doc(db, "student_notes/S1"), note());
  });
});

const as = (uid: string) => env.authenticatedContext(uid).firestore();

describe("student_notes", () => {
  test("parents, other teachers and guests cannot read a note", async () => {
    await assertFails(getDoc(doc(as("parent"), "student_notes/S1")));
    await assertFails(getDoc(doc(as("parent"), "student_notes/S2")));
    await assertFails(getDocs(collection(as("parent"), "student_notes")));
    await assertFails(getDoc(doc(as("teacher-b"), "student_notes/S1")));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), "student_notes/S1")));
  });

  test("the admin and the assigned teacher read notes, including a missing one", async () => {
    for (const uid of ["admin", "teacher-a"]) {
      await assertSucceeds(getDoc(doc(as(uid), "student_notes/S1")));
      await assertSucceeds(getDoc(doc(as(uid), "student_notes/S2")));
    }
  });

  test("only the admin and the assigned teacher write a well-formed note", async () => {
    await assertSucceeds(setDoc(doc(as("admin"), "student_notes/S1"), note("a")));
    await assertSucceeds(setDoc(doc(as("teacher-a"), "student_notes/S2"), note("b")));
    await assertFails(setDoc(doc(as("teacher-b"), "student_notes/S1"), note()));
    await assertFails(setDoc(doc(as("parent"), "student_notes/S1"), note()));
    await assertFails(setDoc(doc(as("admin"), "student_notes/S1"), note(1)));
    await assertFails(setDoc(doc(as("admin"), "student_notes/S1"), { ...note(), extra: true }));
    await assertFails(setDoc(doc(as("admin"), "student_notes/MISSING"), note()));
    await assertFails(deleteDoc(doc(as("teacher-a"), "student_notes/S1")));
    await assertSucceeds(deleteDoc(doc(as("admin"), "student_notes/S1")));
  });

  test("a teacher creates a student and the note in one batch", async () => {
    const db = as("teacher-a");
    const batch = writeBatch(db);
    batch.set(doc(db, "students/S3"), student("S3", { parentUids: [] }));
    batch.set(doc(db, "student_notes/S3"), note());
    await assertSucceeds(batch.commit());
  });
});

describe("students.staffNote", () => {
  test("a note can no longer be written into the parent-readable profile", async () => {
    await assertFails(setDoc(doc(as("admin"), "students/S4"), student("S4", { staffNote: "lo" })));
    await assertFails(updateDoc(doc(as("admin"), "students/S1"), { staffNote: "lo", updatedAt: Timestamp.now() }));
    await assertFails(updateDoc(doc(as("teacher-a"), "students/S2"), { staffNote: "doi", updatedAt: Timestamp.now() }));
    await assertSucceeds(setDoc(doc(as("admin"), "students/S4"), student("S4", { staffNote: "" })));
  });

  test("legacy profiles stay editable and their note can be moved out", async () => {
    await assertSucceeds(updateDoc(doc(as("teacher-a"), "students/S2"), { fullName: "Ten moi", updatedAt: Timestamp.now() }));
    const db = as("teacher-a");
    const batch = writeBatch(db);
    batch.update(doc(db, "students/S2"), { staffNote: deleteField(), updatedAt: Timestamp.now() });
    batch.set(doc(db, "student_notes/S2"), note("ghi chu cu"));
    await assertSucceeds(batch.commit());
  });
});
