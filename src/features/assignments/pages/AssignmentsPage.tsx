import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Timestamp } from "firebase/firestore";
import { addDays, format, subDays } from "date-fns";
import { Bell, CheckCircle2, Circle, Plus, Send } from "lucide-react";
import { AppShell } from "@/components/layouts/AppShell";
import { Button } from "@/components/ui/Button";
import { SearchInput } from "@/components/ui/SearchInput";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/feedback/EmptyState";
import { ErrorState } from "@/components/feedback/ErrorState";
import { LoadingSkeleton } from "@/components/feedback/LoadingSkeleton";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { listClasses } from "@/services/firestore/classes";
import { listStudents } from "@/services/firestore/students";
import { listSessionsByClass } from "@/services/firestore/sessions";
import { listLessonPlans } from "@/services/firestore/lessonPlans";
import { listSubjects } from "@/services/firestore/subjects";
import { formatSessionLabel } from "@/utils/lessonPlan";
import { createAssignment, gradeSubmission, listAssignmentSummariesByIds, listAssignments, listSubmissions, remindMissing } from "@/services/firestore/assignments";
import type { AssignmentDoc, SubmissionStatus } from "@/types/academic";

export default function AssignmentsPage({ embedded = false }: { embedded?: boolean }) {
  const { firebaseUser, role } = useAuth();
  const client = useQueryClient();
  const classes = useQuery({ queryKey: ["classes"], queryFn: listClasses });
  const students = useQuery({ queryKey: ["students"], queryFn: listStudents });
  const studentNames = new Map(students.data?.map((student) => [student.id, student.fullName]));
  const assignments = useQuery({ queryKey: ["assignments"], queryFn: () => listAssignments() });
  const summaries = useQuery({
    queryKey: ["assignment-summaries", assignments.data?.map((item) => item.id)],
    queryFn: () => listAssignmentSummariesByIds(assignments.data?.map((item) => item.id) ?? []),
    enabled: !!assignments.data,
  });
  const subjects = useQuery({ queryKey: ["subjects"], queryFn: listSubjects });
  const [selected, setSelected] = useState<(AssignmentDoc & { id: string }) | null>(null);
  const [queryText, setQueryText] = useState("");
  const submissions = useQuery({ queryKey: ["submissions", selected?.id], queryFn: () => listSubmissions(selected?.id ?? "", selected?.classId ?? ""), enabled: !!selected });
  const [form, setForm] = useState<AssignmentFormState>(EMPTY_ASSIGNMENT_FORM);
  const [createOpen, setCreateOpen] = useState(false);
  const lessonPlans = useQuery({ queryKey: ["lesson-plans"], queryFn: listLessonPlans });
  const summaryById = useMemo(() => new Map(summaries.data?.map((item) => [item.id, item])), [summaries.data]);
  const filteredAssignments = assignments.data?.filter((item) => item.title.toLocaleLowerCase("vi").includes(queryText.trim().toLocaleLowerCase("vi"))) ?? [];

  useEffect(() => {
    if (!selected && assignments.data?.[0]) setSelected(assignments.data[0]);
  }, [assignments.data, selected]);
  const classSessions = useQuery({
    queryKey: ["sessions-by-class", form.classId],
    queryFn: () => listSessionsByClass(form.classId, subDays(new Date(), 30), addDays(new Date(), 120), 100),
    enabled: !!form.classId,
  });
  const create = useMutation({
    mutationFn: (status: AssignmentDoc["status"]) => {
      return createAssignment({ title: form.title.trim(), description: form.description.trim(), classId: form.classId, subjectId: form.subjectId, lessonPlanId: form.lessonPlanId || null, sessionId: form.sessionId || null, dueAt: Timestamp.fromDate(new Date(form.dueAt)), submissionType: form.submissionType, maxScore: Number(form.maxScore), status, createdBy: firebaseUser?.uid ?? "unknown" });
    },
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["assignments"] });
      client.invalidateQueries({ queryKey: ["assignment-summaries"] });
      setForm(EMPTY_ASSIGNMENT_FORM);
      setCreateOpen(false);
    },
  });
  const grade = useMutation({
    mutationFn: ({ id, score, comment, status }: { id: string; score: number | null; comment: string; status: SubmissionStatus }) =>
      selected ? gradeSubmission(id, selected, { score, teacherComment: comment, status, checkedBy: firebaseUser?.uid ?? "unknown" }) : Promise.reject(new Error("ASSIGNMENT_NOT_SELECTED")),
    onSuccess: () => { submissions.refetch(); client.invalidateQueries({ queryKey: ["assignment-summaries"] }); },
  });
  const remind = useMutation({
    mutationFn: () => selected ? remindMissing(selected, classes.data?.find((item) => item.id === selected.classId)?.studentIds ?? []) : Promise.reject(new Error("ASSIGNMENT_NOT_SELECTED")),
  });

  const content = (
    <>
      <PageHeader actions={<Button variant="primary" icon={<Plus size={18} />} onClick={() => setCreateOpen(true)}>Tạo bài tập</Button>} />
      {role === "admin" && (
        <div className="mb-4 rounded-input border border-warning-200 bg-warning-50 px-4 py-3 text-sm text-warning-800">
          <strong>Chế độ Admin.</strong> Bạn đang xem và thao tác trên bài tập của toàn bộ lớp học.
        </div>
      )}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Tạo bài tập" description="Điền theo 4 bước — khung xem trước cho biết học sinh sẽ thấy gì." size="2xl" bodyClassName="flex flex-col overflow-hidden">
        <CreateAssignmentForm
          form={form}
          setForm={setForm}
          classes={classes.data ?? []}
          subjects={subjects.data ?? []}
          lessonPlans={lessonPlans.data ?? []}
          sessions={classSessions.data ?? []}
          pending={create.isPending}
          pendingStatus={create.isPending ? create.variables ?? null : null}
          error={create.isError}
          onSubmit={(status) => { if (!create.isPending) create.mutate(status); }}
          onCancel={() => setCreateOpen(false)}
        />
      </Modal>

      <div className="grid items-start gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <section className="overflow-hidden rounded-card border border-neutral-200 bg-neutral-0">
          <div className="flex items-center justify-between border-b border-neutral-200 px-4 py-3">
            <h2 className="text-sm font-semibold">Danh sách bài</h2>
            <span className="text-xs text-neutral-500">{assignments.data?.length ?? 0} bài</span>
          </div>
          <div className="border-b border-neutral-200 p-3">
            <SearchInput value={queryText} onChange={setQueryText} placeholder="Tìm bài tập..." />
          </div>
          {assignments.isLoading && <div className="p-4"><LoadingSkeleton rows={4} /></div>}
          {assignments.isError && (
            <div className="p-4"><ErrorState message="Không thể tải danh sách bài tập. Vui lòng kiểm tra kết nối và thử lại." onRetry={() => assignments.refetch()} /></div>
          )}
          {!assignments.isLoading && !assignments.isError && (assignments.data?.length ?? 0) === 0 && (
            <div className="p-4"><EmptyState title="Chưa có bài tập nào" description="Bấm 'Tạo bài tập' để giao bài đầu tiên." /></div>
          )}
          <ul className="divide-y">
            {filteredAssignments.map((item) => {
              const summary = summaryById.get(item.id);
              return (
              <li key={item.id} className={selected?.id === item.id ? "bg-primary-50 shadow-[inset_3px_0_0_theme(colors.primary.500)]" : ""}>
                <button onClick={() => setSelected(item)} className="w-full px-4 py-3 text-left transition hover:bg-neutral-50">
                  <div className="flex items-start justify-between gap-2"><p className="text-sm font-semibold">{item.title}</p><span className={`rounded-full px-2 py-0.5 text-2xs font-semibold ${item.status === "published" ? "bg-success-50 text-success-700" : "bg-neutral-100 text-neutral-600"}`}>{item.status === "published" ? "Đã giao" : "Bản nháp"}</span></div>
                  <p className="mt-1 text-xs text-neutral-500">Hạn {format(item.dueAt.toDate(), "dd/MM HH:mm")}</p>
                  {summary && <p className="mt-2 text-xs font-medium text-neutral-600">{summary.submittedCount}/{summary.totalStudents} đã nộp · {summary.gradedCount} đã chấm</p>}
                </button>
              </li>
            );})}
          </ul>
        </section>
        <section className="overflow-hidden rounded-card border border-neutral-200 bg-neutral-0">
          <div className="flex items-start justify-between gap-3 border-b border-neutral-200 px-4 py-4">
            <div><h2 className="text-base font-semibold">{selected ? selected.title : "Chọn bài tập để chấm"}</h2>{selected && <p className="mt-1 text-xs text-neutral-500">Thang điểm {selected.maxScore} · Hạn {format(selected.dueAt.toDate(), "dd/MM HH:mm")}</p>}</div>
            {selected && (
              <Button
                variant="secondary"
                icon={<Bell size={16} />}
                disabled={remind.isPending}
                onClick={() => remind.mutate()}
              >
                {remind.isPending ? "Đang gửi..." : "Nhắc chưa nộp"}
              </Button>
            )}
          </div>
          {remind.isSuccess && <p aria-live="polite" className="border-b border-success-100 bg-success-50 px-4 py-2 text-sm text-success-700">Đã tạo thông báo nhắc cho học sinh chưa nộp.</p>}
          {remind.isError && <p role="alert" className="border-b border-danger-100 bg-danger-50 px-4 py-2 text-sm text-danger-700">Không thể gửi nhắc bài. Vui lòng thử lại.</p>}
          {selected && submissions.isLoading && <div className="p-4"><LoadingSkeleton rows={3} /></div>}
          {selected && submissions.isError && (
            <div className="p-4"><ErrorState message="Không thể tải bài nộp. Vui lòng kiểm tra kết nối và thử lại." onRetry={() => submissions.refetch()} /></div>
          )}
          {selected && !submissions.isLoading && !submissions.isError && (submissions.data?.length ?? 0) === 0 && (
            <div className="p-4"><EmptyState title="Chưa có bài nộp nào" description="Khi học sinh nộp bài, danh sách sẽ hiển thị ở đây." /></div>
          )}
          <ul className="divide-y px-4">
            {submissions.data?.map((item) => (
              <SubmissionRow key={item.id} item={item} studentName={studentNames.get(item.studentId) ?? item.studentId} maxScore={selected?.maxScore ?? 10} pending={grade.isPending && grade.variables?.id === item.id} succeeded={grade.isSuccess && grade.variables?.id === item.id} error={grade.isError && grade.variables?.id === item.id} onGrade={(score, comment, status) => grade.mutate({ id: item.id, score, comment, status })} />
            ))}
          </ul>
        </section>
      </div>

    </>
  );

  return embedded ? content : <AppShell>{content}</AppShell>;
}

function SubmissionRow({
  item,
  studentName,
  maxScore,
  pending,
  succeeded,
  error,
  onGrade,
}: {
  item: Awaited<ReturnType<typeof listSubmissions>>[number];
  studentName: string;
  maxScore: number;
  pending: boolean;
  succeeded: boolean;
  error: boolean;
  onGrade: (score: number | null, comment: string, status: SubmissionStatus) => void;
}) {
  const [score, setScore] = useState(item.score?.toString() ?? "");
  const [comment, setComment] = useState(item.teacherComment);
  useEffect(() => {
    setScore(item.score?.toString() ?? "");
    setComment(item.teacherComment);
  }, [item.score, item.teacherComment]);
  const scoreNumber = score.trim() === "" ? null : Number(score);
  const scoreInvalid = scoreNumber == null || !Number.isFinite(scoreNumber) || scoreNumber < 0 || scoreNumber > maxScore;
  return (
    <li className="grid gap-2 py-4 md:grid-cols-[minmax(150px,1fr)_100px_minmax(180px,1fr)_auto]">
      <div>
        <p className="text-sm font-medium">{studentName}</p>
        <p className="line-clamp-2 text-xs text-neutral-500">{item.submissionText || item.submissionUrl || "Không có nội dung văn bản"}</p>
      </div>
      <input aria-label={`Điểm ${studentName}`} type="number" min={0} max={maxScore} value={score} onChange={(e) => setScore(e.target.value)} className={`min-h-touch rounded-input border px-2 ${score && scoreInvalid ? "border-danger-400" : ""}`} />
      <input aria-label="Nhận xét" value={comment} onChange={(e) => setComment(e.target.value)} className="min-h-touch rounded-input border px-2" />
      <div className="flex gap-2">
        <Button variant="primary" disabled={pending || scoreInvalid} onClick={() => onGrade(scoreNumber, comment, "graded")}>
          {pending ? "Đang lưu..." : "Chấm"}
        </Button>
        <Button variant="secondary" disabled={pending} onClick={() => onGrade(null, comment, "redo_required")}>
          Làm lại
        </Button>
      </div>
      {(succeeded || error) && <p className={`flex items-center gap-1 text-xs md:col-start-2 md:col-span-3 ${error ? "text-danger-700" : "text-success-700"}`}>{!error && <CheckCircle2 size={14} />}{error ? "Không thể lưu kết quả. Dữ liệu nhập vẫn được giữ lại." : "Đã cập nhật kết quả."}</p>}
    </li>
  );
}

function FormField({ label, htmlFor, required = false, optional = false, hint, className = "", children }: { label: string; htmlFor: string; required?: boolean; optional?: boolean; hint?: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="mb-1.5 block text-xs font-semibold text-neutral-700">
        {label}
        {required && <span className="text-danger-700" aria-hidden> *</span>}
        {optional && <span className="font-normal text-neutral-500"> (tùy chọn)</span>}
        {hint && <span className="font-normal text-neutral-500"> {hint}</span>}
      </label>
      {children}
    </div>
  );
}

type ClassItem = Awaited<ReturnType<typeof listClasses>>[number];
type SubjectItem = Awaited<ReturnType<typeof listSubjects>>[number];
type LessonPlanItem = Awaited<ReturnType<typeof listLessonPlans>>[number];
type SessionItem = Awaited<ReturnType<typeof listSessionsByClass>>[number];

interface AssignmentFormState {
  title: string;
  description: string;
  classId: string;
  subjectId: string;
  dueAt: string;
  maxScore: number;
  lessonPlanId: string;
  sessionId: string;
  submissionType: AssignmentDoc["submissionType"];
}

const EMPTY_ASSIGNMENT_FORM: AssignmentFormState = { title: "", description: "", classId: "", subjectId: "", dueAt: "", maxScore: 10, lessonPlanId: "", sessionId: "", submissionType: "text" };

const BLOCK = "scroll-mt-4 rounded-card border border-neutral-200 bg-neutral-0 p-4 shadow-[var(--shadow-1)]";
const SECTION_TITLE = "mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-primary-700";
const INPUT = "min-h-touch w-full rounded-input border border-neutral-300 bg-neutral-0 px-3 text-sm focus:border-primary-500 disabled:cursor-not-allowed disabled:bg-neutral-100 disabled:text-neutral-400";
const HELP = "mt-1.5 text-xs text-neutral-500";
const CHIP = "min-h-9 rounded-full border border-neutral-300 bg-neutral-0 px-3 text-xs font-medium text-neutral-700 transition hover:border-primary-300 hover:bg-primary-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500";

const toDateTimeInput = (date: Date) => format(date, "yyyy-MM-dd'T'HH:mm");

function SectionTitle({ step, children, note }: { step: number; children: React.ReactNode; note?: string }) {
  return (
    <h3 className={SECTION_TITLE}>
      <span aria-hidden className="grid size-6 place-items-center rounded-full bg-primary-50 text-xs tracking-normal">{step}</span>
      <span className="sr-only">Bước {step}:</span>
      {children}
      {note && <span className="text-xs font-normal normal-case tracking-normal text-neutral-500">{note}</span>}
    </h3>
  );
}

function CreateAssignmentForm({
  form,
  setForm,
  classes,
  subjects,
  lessonPlans,
  sessions,
  pending,
  pendingStatus,
  error,
  onSubmit,
  onCancel,
}: {
  form: AssignmentFormState;
  setForm: React.Dispatch<React.SetStateAction<AssignmentFormState>>;
  classes: ClassItem[];
  subjects: SubjectItem[];
  lessonPlans: LessonPlanItem[];
  sessions: SessionItem[];
  pending: boolean;
  pendingStatus: AssignmentDoc["status"] | null;
  error: boolean;
  onSubmit: (status: AssignmentDoc["status"]) => void;
  onCancel: () => void;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const sectionRefs = useRef<Array<HTMLElement | null>>([]);
  const [filledPlanId, setFilledPlanId] = useState("");

  const selectedClass = classes.find((item) => item.id === form.classId);
  const subjectsForClass = subjects.filter((item) => selectedClass?.subjectIds.includes(item.id));
  const plansForClass = lessonPlans.filter((item) => item.classId === form.classId);
  const selectedPlan = plansForClass.find((item) => item.id === form.lessonPlanId);
  const sortedSessions = useMemo(() => [...sessions].sort((a, b) => a.startAt.toMillis() - b.startAt.toMillis()), [sessions]);
  const selectedSessionIndex = sortedSessions.findIndex((item) => item.id === form.sessionId);
  const nextSession = selectedSessionIndex >= 0 ? sortedSessions[selectedSessionIndex + 1] : undefined;
  // Hạn gợi ý: 1 giờ trước buổi kế tiếp sau buổi đã gắn.
  const suggestedDue = nextSession ? toDateTimeInput(new Date(nextSession.startAt.toMillis() - 60 * 60 * 1000)) : "";
  const showFillBanner = !!selectedPlan?.homework.trim() && filledPlanId !== selectedPlan.id;

  const checks = {
    classId: !!form.classId,
    subjectId: !!form.subjectId,
    title: !!form.title.trim(),
    dueAt: !!form.dueAt,
    description: !!form.description.trim(),
  };
  const missing = [checks.classId, checks.subjectId, checks.title, checks.dueAt, Number(form.maxScore) >= 1].filter((ok) => !ok).length;
  const steps = [
    { label: "Lớp & môn", done: checks.classId && checks.subjectId },
    { label: "Liên kết", done: !!(form.sessionId || form.lessonPlanId) },
    { label: "Nội dung", done: checks.title },
    { label: "Hạn & chấm", done: checks.dueAt },
  ];

  const selectClass = (classId: string) => {
    const klass = classes.find((item) => item.id === classId);
    setFilledPlanId("");
    setForm({ ...form, classId, subjectId: klass?.subjectIds.length === 1 ? klass.subjectIds[0] : "", lessonPlanId: "", sessionId: "" });
  };
  const selectSession = (sessionId: string) => {
    const index = sortedSessions.findIndex((item) => item.id === sessionId);
    const next = index >= 0 ? sortedSessions[index + 1] : undefined;
    const dueAt = !form.dueAt && next ? toDateTimeInput(new Date(next.startAt.toMillis() - 60 * 60 * 1000)) : form.dueAt;
    setForm({ ...form, sessionId, dueAt });
  };
  const selectPlan = (lessonPlanId: string) => {
    const plan = plansForClass.find((item) => item.id === lessonPlanId);
    setForm({ ...form, lessonPlanId, title: !form.title.trim() && plan ? `BTVN – ${plan.title}` : form.title });
  };
  const fillFromPlan = () => {
    if (!selectedPlan) return;
    const homework = selectedPlan.homework.trim();
    setForm({ ...form, description: form.description.trim() ? `${form.description.trim()}\n\n${homework}` : homework });
    setFilledPlanId(selectedPlan.id);
  };
  const setDueInDays = (days: number) => {
    const date = addDays(new Date(), days);
    date.setHours(21, 0, 0, 0);
    setForm({ ...form, dueAt: toDateTimeInput(date) });
  };
  const submitWith = (status: AssignmentDoc["status"]) => {
    if (pending || !formRef.current?.reportValidity()) return;
    onSubmit(status);
  };

  const sessionLabel = sortedSessions[selectedSessionIndex] ? formatSessionLabel(sortedSessions[selectedSessionIndex]) : null;
  const dueLabel = form.dueAt ? format(new Date(form.dueAt), "HH:mm dd/MM/yyyy") : "—";

  return (
    <form
      ref={formRef}
      onSubmit={(event) => {
        event.preventDefault();
        submitWith("published");
      }}
      className="flex h-full min-h-0 flex-col"
    >
      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_minmax(340px,400px)] lg:overflow-hidden">
        {/* Cột chính: 4 bước điền thông tin */}
        <div className="p-4 lg:min-h-0 lg:overflow-y-auto lg:p-6">
          <div className="mx-auto max-w-[920px] space-y-4">
            <nav aria-label="Các bước tạo bài tập" className="flex flex-wrap gap-2">
              {steps.map((step, index) => (
                <button
                  key={step.label}
                  type="button"
                  onClick={() => sectionRefs.current[index]?.scrollIntoView({ behavior: "smooth", block: "start" })}
                  className="inline-flex min-h-9 items-center gap-2 rounded-full border border-neutral-200 bg-neutral-0 px-3 text-xs font-semibold text-neutral-600 transition hover:border-primary-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
                >
                  <span aria-hidden className={`size-2 rounded-full ${step.done ? "bg-success-600" : "bg-neutral-300"}`} />
                  {index + 1}. {step.label}
                  <span className="sr-only">{step.done ? "(đã xong)" : "(chưa xong)"}</span>
                </button>
              ))}
            </nav>

            <section ref={(node) => { sectionRefs.current[0] = node; }} className={BLOCK}>
              <SectionTitle step={1}>Lớp &amp; môn</SectionTitle>
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label="Lớp học" required htmlFor="assignment-class">
                  <select id="assignment-class" required value={form.classId} onChange={(e) => selectClass(e.target.value)} className={INPUT}>
                    <option value="">Chọn lớp</option>
                    {classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                </FormField>
                <FormField label="Môn học" required htmlFor="assignment-subject">
                  <select id="assignment-subject" required disabled={!form.classId} value={form.subjectId} onChange={(e) => setForm({ ...form, subjectId: e.target.value })} className={INPUT}>
                    <option value="">{form.classId ? "Chọn môn" : "Chọn lớp trước"}</option>
                    {subjectsForClass.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                  <p className={`${HELP} ${selectedClass?.subjectIds.length === 1 ? "text-success-700" : ""}`}>
                    {selectedClass?.subjectIds.length === 1 ? "Đã tự chọn vì lớp chỉ có 1 môn." : "Lớp chỉ có 1 môn sẽ được chọn tự động."}
                  </p>
                </FormField>
              </div>
            </section>

            <section ref={(node) => { sectionRefs.current[1] = node; }} className={BLOCK}>
              <SectionTitle step={2} note="— không bắt buộc">Liên kết</SectionTitle>
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label="Buổi học" optional htmlFor="assignment-session">
                  <select id="assignment-session" disabled={!form.classId} value={form.sessionId} onChange={(e) => selectSession(e.target.value)} className={INPUT}>
                    <option value="">Không gắn buổi học</option>
                    {sortedSessions.map((item) => <option key={item.id} value={item.id}>{formatSessionLabel(item)}</option>)}
                  </select>
                  <p className={HELP}>Gợi ý hạn nộp trước buổi kế tiếp.</p>
                </FormField>
                <FormField label="Giáo án" optional htmlFor="assignment-plan">
                  <select id="assignment-plan" disabled={!form.classId} value={form.lessonPlanId} onChange={(e) => selectPlan(e.target.value)} className={INPUT}>
                    <option value="">Không gắn giáo án</option>
                    {plansForClass.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
                  </select>
                  <p className={HELP}>Lấy nhanh phần “Bài tập về nhà” làm yêu cầu.</p>
                </FormField>
              </div>
            </section>

            <section ref={(node) => { sectionRefs.current[2] = node; }} className={BLOCK}>
              <SectionTitle step={3}>Nội dung bài tập</SectionTitle>
              <div className="grid gap-3">
                <FormField label="Tên bài tập" required htmlFor="assignment-title">
                  <input id="assignment-title" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="VD: Unit 5 – Viết đoạn văn 80 từ về gia đình" className={INPUT} />
                </FormField>
                <FormField label="Yêu cầu bài tập" hint="(học sinh sẽ thấy)" htmlFor="assignment-description">
                  <textarea id="assignment-description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Mô tả rõ: làm gì, dài bao nhiêu, tiêu chí chấm…" className="min-h-40 w-full rounded-input border border-neutral-300 bg-neutral-0 p-3 text-sm leading-relaxed focus:border-primary-500" />
                  {showFillBanner && (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-input border border-primary-100 bg-primary-50 px-3 py-2 text-xs text-primary-800">
                      <span>Giáo án đã chọn có phần “Bài tập về nhà”.</span>
                      <button type="button" onClick={fillFromPlan} className="font-bold text-primary-700 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500">
                        Điền vào yêu cầu
                      </button>
                    </div>
                  )}
                </FormField>
              </div>
            </section>

            <section ref={(node) => { sectionRefs.current[3] = node; }} className={BLOCK}>
              <SectionTitle step={4}>Hạn nộp &amp; chấm điểm</SectionTitle>
              <div className="grid gap-4 md:grid-cols-3">
                <FormField label="Hạn nộp" required htmlFor="assignment-due">
                  <input id="assignment-due" required type="datetime-local" value={form.dueAt} onChange={(e) => setForm({ ...form, dueAt: e.target.value })} className={INPUT} />
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button type="button" className={CHIP} onClick={() => setDueInDays(1)}>+1 ngày</button>
                    <button type="button" className={CHIP} onClick={() => setDueInDays(3)}>+3 ngày</button>
                    <button type="button" className={CHIP} onClick={() => setDueInDays(7)}>+1 tuần</button>
                    {suggestedDue && <button type="button" className={CHIP} onClick={() => setForm({ ...form, dueAt: suggestedDue })}>Trước buổi kế tiếp</button>}
                  </div>
                </FormField>
                <FormField label="Điểm tối đa" htmlFor="assignment-max">
                  <input id="assignment-max" type="number" min={1} required value={form.maxScore} onChange={(e) => setForm({ ...form, maxScore: Number(e.target.value) })} className={INPUT} />
                  <div className="mt-2 flex flex-wrap gap-2">
                    {[10, 100].map((value) => <button key={value} type="button" className={CHIP} onClick={() => setForm({ ...form, maxScore: value })}>{value}</button>)}
                  </div>
                </FormField>
                <div>
                  <span id="assignment-type-label" className="mb-1.5 block text-xs font-semibold text-neutral-700">Hình thức nộp</span>
                  <div role="group" aria-labelledby="assignment-type-label" className="flex gap-1 rounded-[10px] border border-neutral-200 bg-neutral-100 p-1">
                    {([["text", "Văn bản"], ["link", "Đường link"]] as const).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={form.submissionType === value}
                        onClick={() => setForm({ ...form, submissionType: value })}
                        className={`min-h-10 flex-1 rounded-input text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 ${form.submissionType === value ? "bg-neutral-0 text-primary-700 shadow-sm" : "text-neutral-600 hover:text-neutral-900"}`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <p className={HELP}>{form.submissionType === "text" ? "Học sinh gõ bài làm trực tiếp." : "Học sinh dán link Google Docs/Drive, video…"}</p>
                </div>
              </div>
            </section>
          </div>
        </div>

        {/* Cột phải: xem trước + kiểm tra sẵn sàng */}
        <aside aria-label="Xem trước bài tập" className="space-y-4 border-t border-neutral-200 bg-neutral-100/70 p-4 lg:min-h-0 lg:overflow-y-auto lg:border-l lg:border-t-0 lg:p-5">
          <div className="overflow-hidden rounded-card border border-neutral-200 bg-neutral-0">
            <p className="border-b border-neutral-200 px-4 py-3 text-xs font-bold uppercase tracking-wide text-neutral-600">Học sinh sẽ thấy</p>
            <div className="p-4">
              <h4 className={`text-base font-semibold ${checks.title ? "text-neutral-900" : "text-neutral-400"}`}>{form.title.trim() || "Tên bài tập"}</h4>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <span className="rounded-full bg-primary-50 px-2 py-0.5 text-2xs font-semibold text-primary-700">{selectedClass?.name ?? "Lớp —"}</span>
                <span className="rounded-full bg-warning-50 px-2 py-0.5 text-2xs font-semibold text-warning-700">Hạn {dueLabel}</span>
                <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-2xs font-semibold text-neutral-700">Thang {form.maxScore || "—"}</span>
                <span className="rounded-full bg-success-50 px-2 py-0.5 text-2xs font-semibold text-success-700">{form.submissionType === "text" ? "Nộp văn bản" : "Nộp đường link"}</span>
              </div>
              <p className={`mt-3 min-h-16 whitespace-pre-wrap rounded-input bg-neutral-50 px-3 py-2.5 text-sm leading-relaxed ${checks.description ? "text-neutral-700" : "text-neutral-400"}`}>
                {form.description.trim() || "Yêu cầu bài tập sẽ hiện ở đây."}
              </p>
              {(sessionLabel || selectedPlan) && (
                <p className="mt-3 text-xs text-neutral-500">Liên kết: {[sessionLabel, selectedPlan?.title].filter(Boolean).join(" · ")}</p>
              )}
            </div>
          </div>
          <div className={BLOCK}>
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-neutral-600">Sẵn sàng giao</h3>
            <ul className="divide-y divide-neutral-100 text-sm">
              {[
                [checks.classId, "Đã chọn lớp"],
                [checks.subjectId, "Đã chọn môn"],
                [checks.title, "Có tên bài tập"],
                [checks.dueAt, "Có hạn nộp"],
                [checks.description, "Có yêu cầu (khuyến nghị)"],
              ].map(([ok, label]) => (
                <li key={label as string} className={`flex items-center gap-2 py-2 ${ok ? "text-neutral-900" : "text-neutral-500"}`}>
                  {ok ? <CheckCircle2 size={18} className="shrink-0 text-success-600" aria-hidden /> : <Circle size={18} className="shrink-0 text-neutral-300" aria-hidden />}
                  {label}
                  <span className="sr-only">{ok ? "— đã xong" : "— chưa xong"}</span>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>

      <div className="flex flex-none flex-wrap items-center justify-between gap-3 border-t border-neutral-200 bg-neutral-0/95 px-4 py-3 shadow-up backdrop-blur sm:px-5">
        <div aria-live="polite" className="text-sm">
          {error ? (
            <p role="alert" className="text-danger-700">Không thể lưu bài tập. Dữ liệu vẫn còn, vui lòng thử lại.</p>
          ) : missing ? (
            <p className="text-neutral-500">Còn <strong className="text-neutral-900">{missing}</strong> trường bắt buộc (<span className="text-danger-700">*</span>) chưa điền.</p>
          ) : (
            <p className="flex items-center gap-1.5 font-semibold text-success-700"><CheckCircle2 size={16} aria-hidden />Đủ thông tin — có thể giao bài.</p>
          )}
        </div>
        <div className="ml-auto flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onCancel}>Hủy</Button>
          <Button type="button" variant="secondary" disabled={pending} onClick={() => submitWith("draft")}>
            {pendingStatus === "draft" ? "Đang lưu..." : "Lưu nháp"}
          </Button>
          <Button type="submit" variant="primary" disabled={pending || missing > 0} icon={<Send size={16} />}>
            {pendingStatus === "published" ? "Đang giao..." : "Giao bài"}
          </Button>
        </div>
      </div>
    </form>
  );
}
