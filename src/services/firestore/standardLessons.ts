import {
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocsFromServer,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  startAfter,
  where,
  writeBatch,
  type DocumentData,
  type QueryDocumentSnapshot,
} from "firebase/firestore";
import { db } from "@/services/firebase/firestoreClient";
import { COLLECTIONS } from "@/constants/collections";
import { MAX_IMPORT_LESSONS } from "@/constants/standardLessonImport";
import type { StandardLessonDoc, StandardLessonApprovalStatus, StandardLessonInput } from "@/types/academic";

const initialStatus = (approve: boolean) => (approve ? { approvalStatus: "approved", everApproved: true } : { approvalStatus: "draft" });

function newLesson(input: StandardLessonInput, createdBy: string, approve: boolean) {
  return { ...input, ...initialStatus(approve), revision: 1, createdBy, createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
}

export async function createStandardLesson(input: StandardLessonInput, createdBy: string, approve = false): Promise<string> {
  return (await addDoc(collection(db, COLLECTIONS.STANDARD_LESSONS), newLesson(input, createdBy, approve))).id;
}

/** 1 batch duy nhat (<= 300 bai < gioi han 500 thao tac): nhap ca file hoac khong nhap gi. */
export async function importStandardLessons(lessons: StandardLessonInput[], createdBy: string, approve = false): Promise<number> {
  if (lessons.length === 0) return 0;
  if (lessons.length > MAX_IMPORT_LESSONS) throw new Error("IMPORT_TOO_MANY_LESSONS");
  const batch = writeBatch(db);
  lessons.forEach((lesson) => batch.set(doc(collection(db, COLLECTIONS.STANDARD_LESSONS)), newLesson(lesson, createdBy, approve)));
  await batch.commit();
  return lessons.length;
}

export async function getStandardLesson(id: string): Promise<(StandardLessonDoc & { id: string }) | null> {
  const snap = await getDoc(doc(db, COLLECTIONS.STANDARD_LESSONS, id));
  if (!snap.exists()) return null;
  return { id: snap.id, ...(snap.data() as StandardLessonDoc) };
}

export async function updateStandardLesson(id: string, input: StandardLessonInput, approve = false): Promise<void> {
  const lessonRef = doc(db, COLLECTIONS.STANDARD_LESSONS, id);
  await runTransaction(db, async (transaction) => {
    const lessonSnap = await transaction.get(lessonRef);
    if (!lessonSnap.exists()) throw new Error("STANDARD_LESSON_NOT_FOUND");
    const lesson = lessonSnap.data() as StandardLessonDoc;
    if (lesson.approvalStatus !== "draft") throw new Error("STANDARD_LESSON_NOT_EDITABLE");
    transaction.update(lessonRef, {
      ...input,
      programName: input.programName ?? deleteField(),
      sequenceNumber: input.sequenceNumber ?? deleteField(),
      ...(approve ? initialStatus(true) : {}),
      revision: lesson.revision + 1,
      updatedAt: serverTimestamp(),
    });
  });
}

export type StandardLessonAction = "submit" | "approve" | "return" | "pause" | "resume" | "reopen" | "archive";
export const STANDARD_LESSON_ACTIONS: Record<StandardLessonAction, { from: StandardLessonApprovalStatus[]; to: StandardLessonApprovalStatus }> = {
  submit: { from: ["draft"], to: "pending" },
  approve: { from: ["draft", "pending"], to: "approved" },
  return: { from: ["pending"], to: "draft" },
  pause: { from: ["approved"], to: "paused" },
  resume: { from: ["paused"], to: "approved" },
  reopen: { from: ["paused"], to: "draft" },
  archive: { from: ["approved", "paused"], to: "archived" },
};

/** Batch khong doc lai du lieu; rules tu choi ca lo neu co bai vua bi nguoi khac doi. */
export async function transitionStandardLessons(
  lessons: Array<{ id: string; approvalStatus: StandardLessonApprovalStatus }>,
  action: StandardLessonAction,
): Promise<number> {
  const { from, to } = STANDARD_LESSON_ACTIONS[action];
  const eligible = lessons.filter((lesson) => from.includes(lesson.approvalStatus));
  if (eligible.length > MAX_IMPORT_LESSONS) throw new Error("TOO_MANY_LESSONS");
  if (eligible.length === 0) return 0;
  const batch = writeBatch(db);
  eligible.forEach((lesson) => batch.update(doc(db, COLLECTIONS.STANDARD_LESSONS, lesson.id), {
    approvalStatus: to,
    ...(action === "submit" || action === "return" ? {} : { everApproved: true }),
    updatedAt: serverTimestamp(),
  }));
  await batch.commit();
  return eligible.length;
}

export async function deleteStandardLesson(id: string): Promise<void> {
  await deleteDoc(doc(db, COLLECTIONS.STANDARD_LESSONS, id));
}

export async function listStandardLessons(
  filters: { subjectId?: string; approvalStatus?: StandardLessonApprovalStatus } = {},
  pageSize = 25,
  lastVisibleDoc?: QueryDocumentSnapshot<DocumentData>
): Promise<{ lessons: (StandardLessonDoc & { id: string })[]; lastDoc: QueryDocumentSnapshot<DocumentData> | null }> {
  let q = query(
    collection(db, COLLECTIONS.STANDARD_LESSONS),
    orderBy("updatedAt", "desc")
  );

  if (filters.subjectId) {
    q = query(q, where("subjectId", "==", filters.subjectId));
  }
  if (filters.approvalStatus) {
    q = query(q, where("approvalStatus", "==", filters.approvalStatus));
  }
  if (lastVisibleDoc) {
    q = query(q, startAfter(lastVisibleDoc));
  }
  q = query(q, limit(pageSize));

  const snapshot = await getDocsFromServer(q);
  const lessons = snapshot.docs.map((doc) => ({
    id: doc.id,
    ...(doc.data() as StandardLessonDoc),
  }));

  return {
    lessons,
    lastDoc: snapshot.docs[snapshot.docs.length - 1] || null,
  };
}

export async function listAllStandardLessons(
  filters: { subjectId?: string; approvalStatus?: StandardLessonApprovalStatus } = {},
  pageSize = 100,
): Promise<Array<StandardLessonDoc & { id: string }>> {
  const lessons: Array<StandardLessonDoc & { id: string }> = [];
  let cursor: QueryDocumentSnapshot<DocumentData> | undefined;
  do {
    const page = await listStandardLessons(filters, pageSize, cursor);
    lessons.push(...page.lessons);
    cursor = page.lastDoc ?? undefined;
    if (page.lessons.length < pageSize) break;
  } while (cursor);
  return lessons;
}
