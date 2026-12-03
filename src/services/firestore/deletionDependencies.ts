import {
  collection,
  getCountFromServer,
  getDocsFromServer,
  query,
  where,
  type DocumentData,
  type DocumentReference,
  type Transaction,
  type WhereFilterOp,
} from "firebase/firestore";
import { COLLECTIONS } from "@/constants/collections";
import { db } from "@/services/firebase/firestoreClient";

export type DeletionTargetType = "subject" | "course" | "class" | "student" | "user";

export interface DeletionDependencyBlocker {
  key: string;
  label: string;
  count: number;
}

export interface DeletionPreflight {
  allowed: boolean;
  total: number;
  blockers: DeletionDependencyBlocker[];
  /** Ban ghi khong con gia tri nghiep vu, se bi xoa kem. */
  cleanup: { key: string; label: string; refs: DocumentReference[] }[];
}

interface DependencyProbe {
  key: string;
  label: string;
  collectionName: string;
  field: string;
  operator?: WhereFilterOp;
  /** Nhan hien khi xoa kem; co gia tri = ban ghi vo hieu duoc don thay vi chan. */
  cleanupLabel?: string;
}

/** Khop firestore.rules sessions delete. */
function isDisposable(collectionName: string, data: DocumentData): boolean {
  if (collectionName === COLLECTIONS.ENROLLMENTS) return data.status === "ended";
  return data.status === "cancelled" || (data.status !== "completed" && data.startAt.toMillis() > Date.now());
}

const PROBES: Record<DeletionTargetType, DependencyProbe[]> = {
  subject: [
    { key: "courses", label: "Khóa học", collectionName: COLLECTIONS.COURSES, field: "subjectIds", operator: "array-contains" },
    { key: "classes", label: "Lớp học", collectionName: COLLECTIONS.CLASSES, field: "subjectIds", operator: "array-contains" },
    { key: "billing_items", label: "Khoản thu", collectionName: COLLECTIONS.BILLING_ITEMS, field: "subjectId" },
    { key: "lesson_plans", label: "Giáo án", collectionName: COLLECTIONS.LESSON_PLANS, field: "subjectId" },
    { key: "lesson_plan_public", label: "Giáo án đã công bố", collectionName: COLLECTIONS.LESSON_PLAN_PUBLIC, field: "subjectId" },
    { key: "lesson_plan_templates", label: "Mẫu giáo án", collectionName: COLLECTIONS.LESSON_PLAN_TEMPLATES, field: "subjectId" },
    { key: "standard_lessons", label: "Bài học chuẩn", collectionName: COLLECTIONS.STANDARD_LESSONS, field: "subjectId" },
    { key: "curriculum_items", label: "Mục giáo trình", collectionName: COLLECTIONS.COURSE_CURRICULUM_ITEMS, field: "subjectId" },
    { key: "assignments", label: "Bài tập", collectionName: COLLECTIONS.ASSIGNMENTS, field: "subjectId" },
    { key: "scores", label: "Điểm số", collectionName: COLLECTIONS.SCORES, field: "subjectId" },
    { key: "invoices", label: "Hóa đơn", collectionName: COLLECTIONS.INVOICES, field: "subjectId" },
  ],
  course: [
    { key: "classes", label: "Lớp học", collectionName: COLLECTIONS.CLASSES, field: "courseId" },
    { key: "enrollments", label: "Ghi danh", collectionName: COLLECTIONS.ENROLLMENTS, field: "courseId" },
    { key: "billing_items", label: "Khoản thu", collectionName: COLLECTIONS.BILLING_ITEMS, field: "courseId" },
    { key: "curricula", label: "Giáo trình", collectionName: COLLECTIONS.COURSE_CURRICULA, field: "courseId" },
    { key: "curriculum_items", label: "Mục giáo trình", collectionName: COLLECTIONS.COURSE_CURRICULUM_ITEMS, field: "courseId" },
    { key: "lesson_plans", label: "Giáo án", collectionName: COLLECTIONS.LESSON_PLANS, field: "courseId" },
    { key: "lesson_plan_public", label: "Giáo án đã công bố", collectionName: COLLECTIONS.LESSON_PLAN_PUBLIC, field: "courseId" },
    { key: "session_interactions", label: "Tương tác buổi học", collectionName: COLLECTIONS.SESSION_INTERACTIONS, field: "courseId" },
    { key: "invoices", label: "Hóa đơn", collectionName: COLLECTIONS.INVOICES, field: "courseId" },
  ],
  class: [
    { key: "students", label: "Học sinh", collectionName: COLLECTIONS.STUDENTS, field: "currentClassIds", operator: "array-contains" },
    { key: "enrollments", label: "Ghi danh", collectionName: COLLECTIONS.ENROLLMENTS, field: "classId", cleanupLabel: "Ghi danh đã kết thúc" },
    { key: "sessions", label: "Buổi học", collectionName: COLLECTIONS.SESSIONS, field: "classId", cleanupLabel: "Buổi học chưa diễn ra hoặc đã hủy" },
    { key: "lesson_plans", label: "Giáo án", collectionName: COLLECTIONS.LESSON_PLANS, field: "classId" },
    { key: "lesson_plan_public", label: "Giáo án đã công bố", collectionName: COLLECTIONS.LESSON_PLAN_PUBLIC, field: "classId" },
    { key: "session_interactions", label: "Tương tác buổi học", collectionName: COLLECTIONS.SESSION_INTERACTIONS, field: "classId" },
    { key: "student_reviews", label: "Nhận xét học sinh", collectionName: COLLECTIONS.SESSION_STUDENT_REVIEWS, field: "classId" },
    { key: "attendance", label: "Điểm danh", collectionName: COLLECTIONS.ATTENDANCE, field: "classId" },
    { key: "attendance_summaries", label: "Tổng hợp điểm danh", collectionName: COLLECTIONS.ATTENDANCE_SUMMARIES, field: "classId" },
    { key: "assignments", label: "Bài tập", collectionName: COLLECTIONS.ASSIGNMENTS, field: "classId" },
    { key: "submissions", label: "Bài nộp", collectionName: COLLECTIONS.SUBMISSIONS, field: "classId" },
    { key: "scores", label: "Điểm số", collectionName: COLLECTIONS.SCORES, field: "classId" },
    { key: "invoices", label: "Hóa đơn", collectionName: COLLECTIONS.INVOICES, field: "classId" },
    { key: "announcements", label: "Thông báo", collectionName: COLLECTIONS.ANNOUNCEMENTS, field: "classId" },
    { key: "chat_threads", label: "Hội thoại", collectionName: COLLECTIONS.CHAT_THREADS, field: "classId" },
  ],
  student: [
    { key: "classes", label: "Lớp học", collectionName: COLLECTIONS.CLASSES, field: "studentIds", operator: "array-contains" },
    { key: "enrollments", label: "Ghi danh", collectionName: COLLECTIONS.ENROLLMENTS, field: "studentId", cleanupLabel: "Ghi danh đã kết thúc" },
    { key: "attendance", label: "Điểm danh", collectionName: COLLECTIONS.ATTENDANCE, field: "studentId" },
    { key: "student_reviews", label: "Nhận xét buổi học", collectionName: COLLECTIONS.SESSION_STUDENT_REVIEWS, field: "studentId" },
    { key: "submissions", label: "Bài nộp", collectionName: COLLECTIONS.SUBMISSIONS, field: "studentId" },
    { key: "scores", label: "Điểm số", collectionName: COLLECTIONS.SCORES, field: "studentId" },
    { key: "student_summaries", label: "Tổng hợp điểm", collectionName: COLLECTIONS.STUDENT_SUMMARIES, field: "studentId" },
    { key: "invoices", label: "Hóa đơn", collectionName: COLLECTIONS.INVOICES, field: "studentId" },
    { key: "payments", label: "Thanh toán", collectionName: COLLECTIONS.PAYMENTS, field: "studentId" },
    { key: "announcements", label: "Thông báo", collectionName: COLLECTIONS.ANNOUNCEMENTS, field: "studentId" },
    { key: "delivery_events", label: "Sự kiện gửi tin", collectionName: COLLECTIONS.MESSENGER_DELIVERY_EVENTS, field: "studentId" },
    { key: "chat_threads", label: "Hội thoại", collectionName: COLLECTIONS.CHAT_THREADS, field: "studentId" },
  ],
  user: [
    { key: "teacher_students", label: "Học sinh được phân công", collectionName: COLLECTIONS.STUDENTS, field: "teacherIds", operator: "array-contains" },
    { key: "courses", label: "Khóa học được phân công", collectionName: COLLECTIONS.COURSES, field: "teacherIds", operator: "array-contains" },
    { key: "classes", label: "Lớp học được phân công", collectionName: COLLECTIONS.CLASSES, field: "teacherIds", operator: "array-contains" },
    { key: "parent_chats", label: "Hội thoại phụ huynh", collectionName: COLLECTIONS.CHAT_THREADS, field: "parentUid" },
    { key: "assigned_chats", label: "Hội thoại được phân công", collectionName: COLLECTIONS.CHAT_THREADS, field: "assignedTeacherIds", operator: "array-contains" },
  ],
};

async function runProbe(probe: DependencyProbe, targetId: string): Promise<{ count: number; refs: DocumentReference[] }> {
  const probeQuery = query(
    collection(db, probe.collectionName),
    where(probe.field, probe.operator ?? "==", targetId),
  );
  if (!probe.cleanupLabel) return { count: (await getCountFromServer(probeQuery)).data().count, refs: [] };
  const { docs } = await getDocsFromServer(probeQuery);
  const refs = docs.filter((item) => isDisposable(probe.collectionName, item.data())).map((item) => item.ref);
  return { count: docs.length - refs.length, refs };
}

export async function inspectDeletionDependencies(
  targetType: DeletionTargetType,
  targetId: string,
): Promise<DeletionPreflight> {
  const results = await Promise.all(PROBES[targetType].map(async (probe) => ({ probe, ...await runProbe(probe, targetId) })));
  const blockers = results.filter(({ count }) => count > 0).map(({ probe, count }) => ({ key: probe.key, label: probe.label, count }));
  const cleanup = results.filter(({ refs }) => refs.length > 0)
    .map(({ probe, refs }) => ({ key: probe.key, label: probe.cleanupLabel!, refs }));
  const total = blockers.reduce((sum, blocker) => sum + blocker.count, 0);
  return { allowed: total === 0, total, blockers, cleanup };
}

export class DeletionBlockedError extends Error {
  readonly report: DeletionPreflight;

  constructor(report: DeletionPreflight) {
    super("DELETION_BLOCKED");
    this.name = "DeletionBlockedError";
    this.report = report;
  }
}

/** Tra ve cac ban ghi can xoa kem. */
export async function assertDeletionAllowed(targetType: DeletionTargetType, targetId: string): Promise<DocumentReference[]> {
  const report = await inspectDeletionDependencies(targetType, targetId);
  if (!report.allowed) throw new DeletionBlockedError(report);
  return report.cleanup.flatMap(({ refs }) => refs);
}

/** Doc lai trong transaction (goi truoc moi lenh ghi): chan neu ban ghi vua duoc kich hoat lai. */
export async function assertStillDisposable(transaction: Transaction, refs: DocumentReference[]): Promise<void> {
  // shortcut: toi da 500 lan ghi moi transaction (lop toi da 200 buoi), chia dot neu mot lop co hon ~290 ghi danh cu.
  const snaps = await Promise.all(refs.map((ref) => transaction.get(ref)));
  if (snaps.some((snap) => snap.exists() && !isDisposable(snap.ref.parent.id, snap.data()))) throw new Error("DELETION_BLOCKED");
}
