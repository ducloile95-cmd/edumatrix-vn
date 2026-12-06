import type { Timestamp } from "firebase/firestore";

/** subjects/{subjectId} - ID = ma mon hoc chuan hoa (A13, Section 10.2). */
export type SubjectStatus = "active" | "archived";

export interface SubjectDoc {
  name: string;
  code: string;
  description: string;
  status: SubjectStatus;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/** courses/{courseId} - ID auto, khong co ma nghiep vu rieng (A13, Section 10.3). */
export type CourseStatus = "draft" | "active" | "completed";

export interface CourseDoc {
  name: string;
  subjectIds: string[];
  /** Giao vien duoc Admin phan cong phu trach khoa hoc. */
  teacherIds: string[];
  /** Don gia 1 buoi/1 hoc sinh - so nguyen VND, khong dung float (A7.4). Truong nguon chinh cho hoc phi. */
  pricePerSession: number;
  /** Tong hoc phi du kien = pricePerSession * totalSessions - tu tinh khi luu, khong nhap tay. */
  tuitionFee: number;
  totalSessions: number;
  startDate: Timestamp;
  endDate: Timestamp;
  status: CourseStatus;
  activeCurriculumId?: string | null;
  activeCurriculumVersion?: number | null;
  curriculumVersionCounter?: number | null;
  /** Tang atomically whenever a class definition for this course changes. */
  classRevision?: number;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type BillingItemStatus = "active" | "archived";

/** billing_items/{billingItemId} - do dung hoc tap co muc thu rieng, gan voi mot khoa hoc va mon hoc. */
export interface BillingItemDoc {
  name: string;
  courseId: string;
  subjectId: string;
  unitPrice: number;
  status: BillingItemStatus;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/** classes/{classId} - ID auto (A13, Section 10.4). */
export type ClassStatus = "active" | "completed" | "cancelled";

/** Lich lap theo tuan dung de sinh buoi hoc tu dong. Chi co khi lop duoc tao bang "Lich hoc thong minh". */
export interface ClassRecurrence {
  /** 0=CN..6=T7, cung quy uoc voi DOW_LABEL trong TimetableGrid/MonthGrid. */
  daysOfWeek: number[];
  /** "HH:mm" 24h. */
  startTime: string;
  /** "HH:mm" 24h. */
  endTime: string;
  /** Mốc bắt đầu tìm buổi học; buổi đầu tiên phải khớp daysOfWeek. */
  startDate: Timestamp;
  /** Ngay be giang - tu tinh tu buoi cuoi cung. */
  endDate: Timestamp;
  sessionCount: number;
}

export interface ClassDoc {
  name: string;
  courseId: string;
  subjectIds: string[];
  teacherIds: string[];
  studentIds: string[];
  scheduleText: string;
  location: string;
  status: ClassStatus;
  curriculumId?: string | null;
  curriculumVersion?: number | null;
  /** Lop cu/lop tao thu cong = undefined. */
  recurrence?: ClassRecurrence | null;
  /** Lop da luu tru (an khoi danh sach, giu nguyen du lieu lien quan). null/undefined = chua luu tru. */
  archivedAt?: Timestamp | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/** students/{studentId} - ID = ma hoc sinh chuan hoa (A13, Section 10.1). */
export type StudentStatus = "active" | "inactive";

export interface StudentDoc {
  studentCode: string;
  fullName: string;
  /** Ten goi khac - chi de phan biet hoc sinh trung ten. Hien thi qua studentLabel(). */
  nickname?: string;
  /** "YYYY-MM-DD" - khong can timezone (A7.5). */
  dateOfBirth: string;
  parentUids: string[];
  currentClassIds: string[];
  teacherIds: string[];
  /** Ghi chu cu, chi doc khi chua chuyen sang student_notes: phu huynh doc duoc doc nay, khong ghi moi vao day. */
  staffNote?: string;
  status: StudentStatus;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface StudentImportRow {
  row: number;
  code: string;
  autoCode: boolean;
  fullName: string;
  nickname: string;
  dateOfBirth: string;
  classId: string | null;
  className: string;
  /** "YYYY-MM-DD"; rong = thoi diem may chu. */
  joinedOn: string;
  status: StudentStatus;
  staffNote: string;
  /** Khac null = Admin phai tich chon truoc khi nhap. */
  confirmReason: string | null;
}

export type SessionStatus = "scheduled" | "rescheduled" | "cancelled" | "completed";

export interface SessionDoc {
  classId: string;
  title: string;
  startAt: Timestamp;
  endAt: Timestamp;
  location: string;
  status: SessionStatus;
  note: string;
  makeUpForSessionId: string | null;
  sequenceNumber?: number | null;
  curriculumVersion?: number | null;
  curriculumItemId?: string | null;
  lessonPlanId?: string | null;
  scheduleVersion?: number;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type LessonPlanStatus = "draft" | "published" | "archived";
/** Kieu section tu do cu - chi con dung de doc/chuan hoa giao an cu, khong dung khi tao moi (A: xem normalizeLessonPlan). */
export interface LessonPlanSection { title: string; content: string; }
export interface LessonPlanObjectives { knowledge: string; skills: string; attitude: string; }
export interface LessonPlanPreparation { teacher: string; student: string; }
export interface LessonPlanActivity { name: string; durationMinutes: number; content: string; expectedOutcome: string; }
export interface LessonPlanDriveAttachment {
  driveFileId: string;
  driveFileName: string;
  driveMimeType: string;
  driveWebViewLink: string;
  driveModifiedTime: string;
}
export type LessonPlanReadinessStatus = "draft" | "ready" | "taught";

export interface LessonPlanDoc {
  title: string;
  classId: string | null;
  courseId: string | null;
  subjectId: string | null;
  sessionId: string | null;
  objectives: LessonPlanObjectives;
  preparation: LessonPlanPreparation;
  activities: LessonPlanActivity[];
  homework: string;
  notesAfterTeaching: string;
  /** Link tai lieu dinh kem (Drive/OneDrive da chia se) - KHONG dung Firebase Storage (A: Spark plan da bo Storage tu 03/02/2026). */
  attachmentUrl: string | null;
  attachmentLabel: string;
  /** Metadata Drive rieng tu; khong sao chep sang lesson_plan_public. */
  driveFileId?: string | null;
  driveFileName?: string | null;
  driveMimeType?: string | null;
  driveWebViewLink?: string | null;
  driveModifiedTime?: string | null;
  publicSummary: string;
  status: LessonPlanStatus;
  sourceStandardLessonId?: string | null;
  curriculumItemId?: string | null;
  readinessStatus?: LessonPlanReadinessStatus | null;
  createdBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type LessonPlanTemplateScope = "personal" | "shared";
export type LessonPlanTemplateGovernanceStatus = "active" | "archived";

export interface LessonPlanTemplateDoc {
  name: string;
  objectives: LessonPlanObjectives;
  preparation: LessonPlanPreparation;
  activities: LessonPlanActivity[];
  homework: string;
  ownerUid?: string;
  scope?: LessonPlanTemplateScope;
  subjectId?: string | null;
  durationMinutes?: number | null;
  status?: LessonPlanTemplateGovernanceStatus;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type StandardLessonApprovalStatus = "draft" | "pending" | "approved" | "paused" | "archived";

export interface StandardLessonDoc {
  title: string;
  subjectId: string;
  durationMinutes: number;
  objectives: LessonPlanObjectives;
  preparation: LessonPlanPreparation;
  activities: LessonPlanActivity[];
  homework: string;
  programName?: string;
  sequenceNumber?: number;
  approvalStatus: StandardLessonApprovalStatus;
  /** Tung duoc duyet: khong bao gio xoa duoc nua. */
  everApproved?: true;
  revision: number;
  createdBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/** Du lieu bai chuan do nguoi dung nhap; cac truong con lai do service gan khi ghi. */
export type StandardLessonInput = Omit<StandardLessonDoc, "approvalStatus" | "everApproved" | "revision" | "createdBy" | "createdAt" | "updatedAt">;

export type CourseCurriculumStatus = "draft" | "published" | "superseded" | "archived";

export interface CourseCurriculumDoc {
  courseId: string;
  version: number;
  title: string;
  itemIds: string[];
  itemCount: number;
  totalDurationMinutes: number;
  status: CourseCurriculumStatus;
  publishedBy: string | null;
  publishedAt: Timestamp | null;
  revision: number;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface CourseCurriculumItemDoc {
  courseId: string;
  curriculumVersion: number;
  sequenceNumber: number;
  subjectId: string;
  title: string;
  standardLessonId: string | null;
  durationMinutes: number;
  status: "draft" | "ready";
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type AttendanceStatus = "present" | "absent" | "late" | "excused";
export interface AttendanceDoc {
  sessionId: string;
  classId: string;
  studentId: string;
  status: AttendanceStatus;
  note: string;
  markedBy: string;
  markedAt: Timestamp;
  updatedAt: Timestamp;
}
export interface AttendanceSummaryDoc {
  sessionId: string;
  classId: string;
  total: number;
  present: number;
  absent: number;
  late: number;
  excused: number;
  /** Si so lop luc diem danh day du (C3); du lieu cu khong co. */
  expectedTotal?: number;
  updatedAt: Timestamp;
}

export type ClassroomWorkflowStatus = "draft" | "ready" | "published" | "amended";
export type PreviousHomeworkStatus = "done" | "partial" | "not_done" | "not_assigned";

export interface SessionInteractionDoc {
  sessionId: string;
  classId: string;
  courseId: string;
  teacherId: string;
  workflowStatus: ClassroomWorkflowStatus;
  taughtContent: string;
  quickSummary: string;
  homeworkText: string;
  version: number;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface SessionStudentReviewDoc {
  sessionId: string;
  classId: string;
  studentId: string;
  attendanceStatus: AttendanceStatus;
  previousHomeworkStatus: PreviousHomeworkStatus;
  individualComment: string;
  updatedBy: string;
  updatedAt: Timestamp;
}

export type AssignmentStatus = "draft" | "published" | "closed";
export type SubmissionStatus = "submitted" | "reviewing" | "graded" | "redo_required";
export interface AssignmentDoc { title: string; description: string; classId: string; subjectId?: string; lessonPlanId: string | null; sessionId: string | null; dueAt: Timestamp; submissionType: "link" | "text"; maxScore: number; status: AssignmentStatus; createdBy: string; createdAt: Timestamp; updatedAt: Timestamp; }
export interface SubmissionDoc { assignmentId: string; studentId: string; classId: string; submissionUrl: string; submissionText: string; studentNote: string; status: SubmissionStatus; score: number | null; teacherComment: string; checkedBy: string | null; submittedAt: Timestamp; checkedAt: Timestamp | null; updatedAt: Timestamp; }
export interface AssignmentSummaryDoc { assignmentId: string; totalStudents: number; submittedCount: number; gradedCount: number; redoCount: number; updatedAt: Timestamp; }
export type AssessmentType = "quiz" | "midterm" | "final" | "assignment";
export type ScoreSource = "manual" | "assignment";
export interface ScoreDoc { studentId: string; classId: string; subjectId: string; assessmentName: string; assessmentType: AssessmentType; score: number; maxScore: number; teacherComment: string; source?: ScoreSource; assignmentId?: string | null; submissionId?: string | null; published?: boolean; createdBy: string; createdAt: Timestamp; updatedAt: Timestamp; }
export type InvoiceStatus = "unpaid" | "pending" | "paid" | "overdue" | "rejected" | "void";
export type InvoiceSourceType = "class" | "billing_item";
export interface InvoiceDoc { invoiceCode:string;studentId:string;courseId:string|null;title:string;amount:number;dueAt:Timestamp;paymentContent:string;bankBin:string;accountNumber:string;accountName:string;status:InvoiceStatus;createdBy:string;createdAt:Timestamp;updatedAt:Timestamp;sourceType?:InvoiceSourceType;sourceId?:string;classId?:string|null;subjectId?:string|null;billingItemId?:string|null;itemNameSnapshot?:string;unitPriceSnapshot?:number;quantity?:number; }
export type PaymentStatus = "reported" | "verified" | "rejected";
export interface PaymentDoc { invoiceId:string;studentId:string;amount:number;transactionReference:string;note:string;status:PaymentStatus;reportedBy:string;verifiedBy:string|null;reportedAt:Timestamp;verifiedAt:Timestamp|null;updatedAt:Timestamp; }

export type AnnouncementType = "attendance_alert" | "schedule_change" | "homework_reminder" | "session_summary";
export interface AnnouncementDoc { type: AnnouncementType; sessionId?: string; assignmentId?: string; classId?: string; studentId?: string; title: string; message: string; createdAt: Timestamp; resolvedAt?: Timestamp | null; }
