import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentUserDoc: vi.fn(), getDocs: vi.fn(), runTransaction: vi.fn(),
  transactionDelete: vi.fn(), transactionGet: vi.fn(), transactionSet: vi.fn(), transactionUpdate: vi.fn(),
  assertDeletionAllowed: vi.fn(),
}));

vi.mock("firebase/firestore", () => ({
  arrayRemove: vi.fn((value) => ({ remove: value })),
  arrayUnion: vi.fn((value) => ({ union: value })),
  collection: vi.fn((_db, name: string) => name),
  deleteField: vi.fn(() => "delete-field"),
  doc: vi.fn((_db, name: string, id: string) => ({ id, path: `${name}/${id}` })),
  documentId: vi.fn(() => "__name__"),
  getDoc: vi.fn(), getDocsFromServer: mocks.getDocs, limit: vi.fn(), orderBy: vi.fn(), query: vi.fn(),
  runTransaction: mocks.runTransaction, serverTimestamp: vi.fn(() => "server-time"), startAfter: vi.fn(),
  Timestamp: { fromDate: vi.fn((date: Date) => date.toISOString()) },
  updateDoc: vi.fn(), where: vi.fn(), writeBatch: vi.fn(),
}));
vi.mock("@/services/firebase/firestoreClient", () => ({ db: {} }));
vi.mock("@/services/firestore/authz", () => ({ getCurrentUserDoc: mocks.getCurrentUserDoc }));
vi.mock("@/services/firestore/deletionDependencies", () => ({ assertDeletionAllowed: mocks.assertDeletionAllowed, assertStillDisposable: vi.fn() }));

import { createStudentWithRelations, deleteStudent, importStudents, listStudents, listStudentsByIds, setStudentStatus, updateStudentWithRelations } from "./students";
import type { StudentImportRow } from "@/types/academic";

function snapshot(id: string, data: Record<string, unknown> | null) {
  return { id, ref: { id, path: `documents/${id}` }, exists: () => data !== null, data: () => data };
}

describe("createStudentWithRelations", () => {
  beforeEach(() => {
    mocks.getCurrentUserDoc.mockReset().mockResolvedValue({ uid: "admin-1", role: "admin" });
    mocks.getDocs.mockReset().mockResolvedValue({ empty: false, docs: [{ ref: { id: "parent-1", path: "users/parent-1" } }] });
    mocks.transactionGet.mockReset(); mocks.transactionSet.mockReset(); mocks.transactionUpdate.mockReset();
    mocks.runTransaction.mockReset().mockImplementation(async (_db, callback) => callback({
      get: mocks.transactionGet, set: mocks.transactionSet, update: mocks.transactionUpdate,
    }));
  });

  test("does not write anything when parent or class is invalid", async () => {
    mocks.transactionGet
      .mockResolvedValueOnce(snapshot("HS001", null))
      .mockResolvedValueOnce(snapshot("class-1", { courseId: "course-1", teacherIds: [], status: "cancelled" }))
      .mockResolvedValueOnce(snapshot("parent-1", { email: "parent@example.com", role: "viewer", status: "active" }));
    await expect(createStudentWithRelations({ studentCode: "hs001", fullName: "Student", dateOfBirth: "2015-01-01", classId: "class-1", parentEmail: "PARENT@example.com" }))
      .rejects.toThrow("CLASS_NOT_ACTIVE");
    expect(mocks.transactionSet).not.toHaveBeenCalled();
    expect(mocks.transactionUpdate).not.toHaveBeenCalled();
  });

  test("writes student, enrollment, class and parent in one transaction", async () => {
    mocks.transactionGet
      .mockResolvedValueOnce(snapshot("HS001", null))
      .mockResolvedValueOnce(snapshot("class-1", { courseId: "course-1", teacherIds: ["teacher-1"], status: "active" }))
      .mockResolvedValueOnce(snapshot("parent-1", { email: "parent@example.com", role: "viewer", status: "active" }));
    await createStudentWithRelations({ studentCode: "hs001", fullName: "Student", dateOfBirth: "2015-01-01", classId: "class-1", parentEmail: "PARENT@example.com", staffNote: "note" });
    expect(mocks.transactionSet).toHaveBeenCalledTimes(4);
    expect(mocks.transactionUpdate).toHaveBeenCalledTimes(2);
    expect(mocks.transactionSet).toHaveBeenCalledWith(expect.objectContaining({ path: "students/HS001" }), expect.objectContaining({
      parentUids: ["parent-1"], currentClassIds: ["class-1"], teacherIds: ["teacher-1"],
    }));
    expect(mocks.transactionSet).not.toHaveBeenCalledWith(expect.objectContaining({ path: "students/HS001" }), expect.objectContaining({ staffNote: "note" }));
    expect(mocks.transactionSet).toHaveBeenCalledWith(expect.objectContaining({ path: "student_notes/HS001" }), expect.objectContaining({ staffNote: "note" }));
    expect(mocks.transactionSet).toHaveBeenCalledWith(
      expect.objectContaining({ path: expect.stringContaining("messenger_delivery_events/enrollment_completed:class-1_HS001:v1") }),
      expect.objectContaining({ eventType: "enrollment_completed", entityId: "class-1_HS001", studentId: "HS001" }),
    );
  });

  test("requires a teacher to choose an assigned active class", async () => {
    mocks.getCurrentUserDoc.mockResolvedValue({ uid: "teacher-1", role: "teacher" });
    mocks.transactionGet.mockResolvedValueOnce(snapshot("HS002", null));

    await expect(createStudentWithRelations({ studentCode: "HS002", fullName: "Student", dateOfBirth: "2015-01-01" }))
      .rejects.toThrow("TEACHER_CLASS_REQUIRED");
    expect(mocks.transactionSet).not.toHaveBeenCalled();
  });

  test("rejects a class not assigned to the teacher", async () => {
    mocks.getCurrentUserDoc.mockResolvedValue({ uid: "teacher-1", role: "teacher" });
    mocks.transactionGet
      .mockResolvedValueOnce(snapshot("HS002", null))
      .mockResolvedValueOnce(snapshot("class-2", { courseId: "course-1", teacherIds: ["teacher-2"], status: "active" }));

    await expect(createStudentWithRelations({ studentCode: "HS002", fullName: "Student", dateOfBirth: "2015-01-01", classId: "class-2" }))
      .rejects.toThrow("TEACHER_CLASS_FORBIDDEN");
    expect(mocks.transactionSet).not.toHaveBeenCalled();
  });

  test("does not deactivate a student who is still enrolled", async () => {
    mocks.transactionGet.mockResolvedValueOnce(snapshot("HS001", {
      status: "active", currentClassIds: ["class-1"], teacherIds: ["teacher-1"],
    }))
      .mockResolvedValueOnce(snapshot("class-1", { status: "active" }))
      .mockResolvedValueOnce(snapshot("class-1_HS001", { status: "active" }));

    await expect(setStudentStatus("HS001", "inactive")).rejects.toThrow("STUDENT_HAS_ACTIVE_CLASSES");
    expect(mocks.transactionUpdate).not.toHaveBeenCalled();
  });
});

describe("updateStudentWithRelations", () => {
  beforeEach(() => {
    mocks.getDocs.mockReset().mockResolvedValue({ empty: true, docs: [] });
    mocks.transactionDelete.mockReset(); mocks.transactionGet.mockReset(); mocks.transactionSet.mockReset(); mocks.transactionUpdate.mockReset();
    mocks.runTransaction.mockReset().mockImplementation(async (_db, callback) => callback({
      delete: mocks.transactionDelete, get: mocks.transactionGet, set: mocks.transactionSet, update: mocks.transactionUpdate,
    }));
  });

  test("updates profile, classes and enrollments in one transaction", async () => {
    mocks.transactionGet.mockImplementation(async (ref: { id: string; path: string }) => {
      const records: Record<string, Record<string, unknown> | null> = {
        "students/HS001": { status: "active", currentClassIds: ["class-1"], teacherIds: ["teacher-1"], parentUids: [] },
        "classes/class-1": { courseId: "course-1", status: "active", teacherIds: ["teacher-1"] },
        "classes/class-2": { courseId: "course-2", status: "active", teacherIds: ["teacher-2"] },
        "enrollments/class-1_HS001": { status: "active", version: 1 },
        "enrollments/class-2_HS001": null,
      };
      const data = records[ref.path];
      return { id: ref.id, ref, exists: () => data != null, data: () => data };
    });

    await updateStudentWithRelations("HS001", {
      actorUid: "admin-1", classIds: ["class-2"], fullName: "Updated",
      nickname: "Bin", dateOfBirth: "2015-01-01", staffNote: "note",
    });

    expect(mocks.transactionUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ path: "students/HS001" }),
      expect.objectContaining({ currentClassIds: ["class-2"], teacherIds: ["teacher-2"], fullName: "Updated", staffNote: "delete-field" }),
    );
    expect(mocks.transactionSet).toHaveBeenCalledWith(expect.objectContaining({ path: "student_notes/HS001" }), expect.objectContaining({ staffNote: "note" }));
    expect(mocks.transactionUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ path: "classes/class-1" }),
      expect.objectContaining({ studentIds: { remove: "HS001" } }),
    );
    expect(mocks.transactionSet).toHaveBeenCalledWith(
      expect.objectContaining({ path: "enrollments/class-2_HS001" }),
      expect.objectContaining({ status: "active", studentId: "HS001" }),
    );
  });

  test("writes nothing when a selected class no longer exists", async () => {
    mocks.transactionGet.mockImplementation(async (ref: { id: string; path: string }) => {
      const data = ref.path === "students/HS001"
        ? { status: "active", currentClassIds: [], teacherIds: [], parentUids: [] }
        : null;
      return { id: ref.id, ref, exists: () => data != null, data: () => data };
    });

    await expect(updateStudentWithRelations("HS001", {
      actorUid: "admin-1", classIds: ["class-missing"], fullName: "Updated", dateOfBirth: "2015-01-01",
    })).rejects.toThrow("CLASS_NOT_FOUND");
    expect(mocks.transactionSet).not.toHaveBeenCalled();
    expect(mocks.transactionUpdate).not.toHaveBeenCalled();
  });

  test("removes a stale legacy class link while updating the profile", async () => {
    mocks.transactionGet.mockImplementation(async (ref: { id: string; path: string }) => {
      const data = ref.path === "students/HS001"
        ? { status: "active", currentClassIds: ["class-missing"], teacherIds: ["teacher-old"], parentUids: [] }
        : null;
      return { id: ref.id, ref, exists: () => data != null, data: () => data };
    });

    await updateStudentWithRelations("HS001", {
      actorUid: "admin-1", classIds: ["class-missing"], fullName: "Updated", dateOfBirth: "2015-01-01",
    });

    expect(mocks.transactionUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ path: "students/HS001" }),
      expect.objectContaining({ currentClassIds: [], teacherIds: [], fullName: "Updated" }),
    );
  });
});

describe("listStudents pagination", () => {
  test("loads every page instead of truncating after 200 students", async () => {
    const student = (id: string) => ({
      id,
      data: () => ({
        studentCode: id, fullName: id, dateOfBirth: "2015-01-01", parentUids: [],
        currentClassIds: [], teacherIds: [], status: "active", createdAt: "time", updatedAt: "time",
      }),
    });
    mocks.getCurrentUserDoc.mockResolvedValue({ uid: "admin-1", role: "admin" });
    mocks.getDocs
      .mockResolvedValueOnce({ docs: Array.from({ length: 200 }, (_, index) => student(`S${index}`)), size: 200 })
      .mockResolvedValueOnce({ docs: [student("S200")], size: 1 });

    await expect(listStudents()).resolves.toHaveLength(201);
    expect(mocks.getDocs).toHaveBeenCalledTimes(2);
  });

  test("loads a class roster by ids instead of the teacher cache", async () => {
    mocks.getDocs.mockResolvedValueOnce({ docs: [{
      id: "HS001",
      data: () => ({
        studentCode: "HS001", fullName: "Student", dateOfBirth: "2015-01-01", parentUids: [],
        currentClassIds: ["class-1"], teacherIds: [], status: "active", createdAt: "time", updatedAt: "time",
      }),
    }] });

    await expect(listStudentsByIds(["HS001"])).resolves.toEqual([expect.objectContaining({ id: "HS001" })]);
  });
});

describe("deleteStudent", () => {
  beforeEach(() => {
    mocks.assertDeletionAllowed.mockReset().mockResolvedValue([]);
    mocks.getDocs.mockReset().mockResolvedValue({ docs: [] });
    mocks.transactionDelete.mockReset(); mocks.transactionGet.mockReset(); mocks.transactionUpdate.mockReset();
    mocks.runTransaction.mockReset().mockImplementation(async (_db, callback) => callback({
      delete: mocks.transactionDelete, get: mocks.transactionGet, update: mocks.transactionUpdate,
    }));
  });

  test("hard deletes only an unreferenced student", async () => {
    mocks.transactionGet.mockResolvedValueOnce(snapshot("HS001", { parentUids: [], currentClassIds: [] }));

    await deleteStudent("HS001");

    expect(mocks.transactionUpdate).not.toHaveBeenCalled();
    expect(mocks.transactionDelete).toHaveBeenCalledWith(expect.objectContaining({ path: "students/HS001" }));
    expect(mocks.transactionDelete).toHaveBeenCalledWith(expect.objectContaining({ path: "student_notes/HS001" }));
  });

  test("deletes ended enrollments with the student", async () => {
    mocks.assertDeletionAllowed.mockResolvedValue(["enrollments/e1"]);
    mocks.transactionGet.mockResolvedValueOnce(snapshot("HS001", { parentUids: [], currentClassIds: [] }));
    await deleteStudent("HS001");
    expect(mocks.transactionDelete).toHaveBeenCalledWith("enrollments/e1");
  });

  test("unlinks parent accounts before deleting a student", async () => {
    mocks.transactionGet
      .mockResolvedValueOnce(snapshot("HS001", { parentUids: ["parent-1"], currentClassIds: [] }))
      .mockResolvedValueOnce(snapshot("parent-1", { studentIds: ["HS001"] }));

    await deleteStudent("HS001");

    expect(mocks.transactionUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ id: "parent-1" }),
      expect.objectContaining({ updatedAt: expect.anything() }),
    );
    expect(mocks.transactionDelete).toHaveBeenCalledWith(expect.objectContaining({ path: "students/HS001" }));
  });

  test("unlinks accounts and invites that the student record does not list", async () => {
    mocks.getDocs
      .mockResolvedValueOnce({ docs: [{ id: "invited-1" }] })
      .mockResolvedValueOnce({ docs: [{ id: "new@example.com", ref: "invites/new@example.com" }] });
    mocks.transactionGet
      .mockResolvedValueOnce(snapshot("HS001", { parentUids: [], currentClassIds: [] }))
      .mockResolvedValueOnce(snapshot("invited-1", { studentIds: ["HS001"] }));

    await deleteStudent("HS001");

    expect(mocks.transactionUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ id: "invited-1" }),
      expect.objectContaining({ studentIds: { remove: "HS001" } }),
    );
    expect(mocks.transactionUpdate).toHaveBeenCalledWith("invites/new@example.com", { studentIds: { remove: "HS001" } });
  });

  test("does not start a transaction when dependencies exist", async () => {
    mocks.assertDeletionAllowed.mockRejectedValueOnce(new Error("DELETION_BLOCKED"));
    await expect(deleteStudent("HS001")).rejects.toThrow("DELETION_BLOCKED");
    expect(mocks.runTransaction).not.toHaveBeenCalled();
  });
});

describe("importStudents", () => {
  const importRow = (code: string, extra: Partial<StudentImportRow> = {}): StudentImportRow => ({
    row: 2, code, autoCode: false, fullName: code, nickname: "", dateOfBirth: "", classId: null, className: "",
    joinedOn: "", status: "active", staffNote: "", confirmReason: null, ...extra,
  });
  let records: Record<string, Record<string, unknown>>;

  beforeEach(() => {
    records = { "classes/c1": { courseId: "course-1", teacherIds: ["t1"], status: "active" } };
    mocks.getCurrentUserDoc.mockReset().mockResolvedValue({ uid: "admin-1", role: "admin" });
    mocks.transactionSet.mockReset(); mocks.transactionUpdate.mockReset();
    mocks.transactionGet.mockReset().mockImplementation(async (ref: { id: string; path: string }) => snapshot(ref.id, records[ref.path] ?? null));
    mocks.runTransaction.mockReset().mockImplementation(async (_db, callback) => callback({
      get: mocks.transactionGet, set: mocks.transactionSet, update: mocks.transactionUpdate,
    }));
  });

  test("refuses non-admins, repeated codes and too many rows", async () => {
    await expect(importStudents([importRow("A"), importRow("A")])).rejects.toThrow("IMPORT_DUPLICATE_CODE");
    await expect(importStudents(Array.from({ length: 301 }, (_item, i) => importRow(`A${i}`)))).rejects.toThrow("IMPORT_TOO_MANY_STUDENTS");
    mocks.getCurrentUserDoc.mockResolvedValue({ uid: "t1", role: "teacher" });
    await expect(importStudents([importRow("A")])).rejects.toThrow("ADMIN_REQUIRED");
    expect(mocks.runTransaction).not.toHaveBeenCalled();
  });

  test("splits by class and by ten", async () => {
    const rows = [...Array.from({ length: 11 }, (_item, i) => importRow(`A${i}`, { classId: "c1" })), importRow("B")];
    expect((await importStudents(rows)).every((item) => item.status === "saved")).toBe(true);
    expect(mocks.runTransaction).toHaveBeenCalledTimes(3);
    expect(mocks.transactionUpdate).toHaveBeenCalledTimes(2);
  });

  test("writes student, enrollment and class without messenger events", async () => {
    await importStudents([importRow("A", { classId: "c1", joinedOn: "2025-09-01" })]);
    expect(mocks.transactionSet).toHaveBeenCalledTimes(2);
    expect(mocks.transactionSet).toHaveBeenCalledWith(expect.objectContaining({ path: "students/A" }), expect.objectContaining({
      parentUids: [], currentClassIds: ["c1"], teacherIds: ["t1"], status: "active",
    }));
    expect(mocks.transactionSet).toHaveBeenCalledWith(expect.objectContaining({ path: "enrollments/c1_A" }), expect.objectContaining({
      joinedAt: "2025-08-31T17:00:00.000Z", version: 1,
    }));
  });

  test("keeps staff notes out of the parent-readable student record", async () => {
    await importStudents([importRow("A", { classId: "c1", staffNote: "Lịch T3, T5" }), importRow("B", { classId: "c1" })]);
    const studentWrites = mocks.transactionSet.mock.calls.filter(([ref]) => String(ref.path).startsWith("students/"));
    expect(studentWrites).toHaveLength(2);
    studentWrites.forEach(([, data]) => expect(data).not.toHaveProperty("staffNote"));
    expect(mocks.transactionSet).toHaveBeenCalledWith(expect.objectContaining({ path: "student_notes/A" }), expect.objectContaining({ staffNote: "Lịch T3, T5" }));
    expect(mocks.transactionSet).not.toHaveBeenCalledWith(expect.objectContaining({ path: "student_notes/B" }), expect.anything());
  });

  test("inactive students have no class", async () => {
    await importStudents([importRow("A", { status: "inactive" })]);
    expect(mocks.transactionSet).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: "inactive", currentClassIds: [], teacherIds: [] }));
    expect(mocks.transactionUpdate).not.toHaveBeenCalled();
  });

  test("fails a group before writing when a code exists or the class closed, then continues", async () => {
    records["students/A"] = { studentCode: "A" };
    const outcomes = await importStudents([importRow("A"), importRow("B", { classId: "c1" })]);
    expect(outcomes.map((item) => item.status)).toEqual(["failed", "saved"]);
    records["classes/c1"].status = "completed";
    mocks.transactionSet.mockReset();
    expect((await importStudents([importRow("C", { classId: "c1" })]))[0].status).toBe("failed");
    expect(mocks.transactionSet).not.toHaveBeenCalled();
  });

  test("codes found only on Firebase's own retry leave the result unknown", async () => {
    mocks.runTransaction.mockImplementation(async (_db, callback) => {
      const transaction = { get: mocks.transactionGet, set: mocks.transactionSet, update: mocks.transactionUpdate };
      await callback(transaction);
      records["students/A"] = { studentCode: "A" };
      return callback(transaction);
    });
    expect((await importStudents([importRow("A")]))[0].status).toBe("unknown");
  });

  test.each(["unavailable", "deadline-exceeded", "cancelled", "unknown", "internal"])("%s leaves the result unknown", async (code) => {
    mocks.runTransaction.mockRejectedValueOnce(Object.assign(new Error("net"), { code }));
    expect((await importStudents([importRow("A")]))[0].status).toBe("unknown");
  });
});
