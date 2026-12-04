/**
 * Ten collection Firestore - tap trung mot noi duy nhat (A4.5, A12).
 * KHONG duoc doi ten sau khi da co production data.
 */
export const COLLECTIONS = {
  USERS: "users",
  INVITES: "invites",
  LINK_REQUESTS: "link_requests",
  STUDENTS: "students",
  STUDENT_NOTES: "student_notes",
  SUBJECTS: "subjects",
  COURSES: "courses",
  CLASSES: "classes",
  ENROLLMENTS: "enrollments",
  BILLING_ITEMS: "billing_items",

  LESSON_PLANS: "lesson_plans",
  LESSON_PLAN_PUBLIC: "lesson_plan_public",
  LESSON_PLAN_TEMPLATES: "lesson_plan_templates",
  STANDARD_LESSONS: "standard_lessons",
  COURSE_CURRICULA: "course_curricula",
  COURSE_CURRICULUM_ITEMS: "course_curriculum_items",
  SESSIONS: "sessions",
  SESSION_INTERACTIONS: "session_interactions",
  SESSION_STUDENT_REVIEWS: "session_student_reviews",

  ATTENDANCE: "attendance",
  ATTENDANCE_SUMMARIES: "attendance_summaries",

  ASSIGNMENTS: "assignments",
  ASSIGNMENT_SUMMARIES: "assignment_summaries",
  SUBMISSIONS: "submissions",

  SCORES: "scores",
  STUDENT_SUMMARIES: "student_summaries",

  INVOICES: "invoices",
  PAYMENTS: "payments",

  ANNOUNCEMENTS: "announcements",
  NOTIFICATION_READS: "notification_reads",
  MESSENGER_CONNECTIONS: "messenger_connections",
  MESSENGER_DELIVERY_EVENTS: "messenger_delivery_events",
  CHAT_THREADS: "chat_threads",
  CHAT_TAGS: "chat_tags",
  VIEWER_DASHBOARD: "viewer_dashboard",

  AUDIT_LOGS: "audit_logs",
} as const;

export const SETTINGS_DOC = {
  GENERAL: "settings/general",
  ACADEMIC: "settings/academic",
  PAYMENT: "settings/payment",
  INTEGRATIONS: "settings/integrations",
  MESSENGER: "settings/messenger",
} as const;
