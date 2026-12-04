import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { listClasses } from "@/services/firestore/classes";
import { loadSessionDraft } from "@/services/firestore/lessonPlanGeneration";
import { ErrorState } from "@/components/feedback/ErrorState";
import { Modal } from "@/components/ui/Modal";
import { Tabs, Tab } from "@/components/ui/Tabs";
import { LessonPlanForm } from "@/features/lesson-plans/components/LessonPlanForm";
import { CourseCurriculumWorkspace } from "@/features/lesson-plans/components/CourseCurriculumWorkspace";
import { StandardLessonLibrary } from "@/features/lesson-plans/components/StandardLessonLibrary";
import { TeachingSessionWorkspace } from "@/features/lesson-plans/components/TeachingSessionWorkspace";
import type { LessonPlanDoc, SessionDoc, StandardLessonDoc } from "@/types/academic";

type InitialSession = SessionDoc & { id: string; courseId?: string };

export default function LessonPlansPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeWorkspace = searchParams.get("workspace") || "teaching";

  const [formOpen, setFormOpen] = useState(() => searchParams.get("create") === "lesson-plan");
  const [editingPlan, setEditingPlan] = useState<(LessonPlanDoc & { id: string }) | null>(null);
  const [editingStandard, setEditingStandard] = useState<(StandardLessonDoc & { id: string }) | null>(null);
  const [initialSession, setInitialSession] = useState<InitialSession | null>(null);
  const { data: classes = [] } = useQuery({ queryKey: ["classes"], queryFn: listClasses });
  const sessionClass = initialSession ? classes.find((item) => item.id === initialSession.classId) ?? null : null;
  const prefill = useQuery({
    queryKey: ["lesson-plan-prefill", initialSession?.id],
    queryFn: () => loadSessionDraft(initialSession as InitialSession, sessionClass as NonNullable<typeof sessionClass>),
    enabled: !!initialSession?.curriculumItemId && !!sessionClass,
    staleTime: 0,
  });
  const prefillDraft = initialSession ? prefill.data ?? null : null;

  const changeWorkspace = (ws: string) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.set("workspace", ws);
      return next;
    });
  };

  function openCreate() {
    setEditingStandard(null);
    setEditingPlan(null);
    setInitialSession(null);
    setFormOpen(true);
  }

  function openCreateForSession(session: InitialSession) {
    setEditingStandard(null);
    setEditingPlan(null);
    setInitialSession(session);
    setFormOpen(true);
  }

  function openEdit(plan: LessonPlanDoc & { id: string }) {
    setEditingStandard(null);
    setEditingPlan(plan);
    setInitialSession(null);
    setFormOpen(true);
  }

  function openEditStandard(lesson: StandardLessonDoc & { id: string }) {
    setEditingPlan(null);
    setInitialSession(null);
    setEditingStandard(lesson);
    setFormOpen(true);
  }

  function handleDone() {
    setEditingStandard(null);
    setFormOpen(false);
    setEditingPlan(null);
    setInitialSession(null);
  }

  // Pre-fill fields for standard vs session lesson plan in mode
  // Giu tham chieu on dinh: LessonPlanForm reset form moi khi initialValues doi (truoc day doi moi lan render).
  const formInitialValues = useMemo(() => (initialSession
    ? prefillDraft?.values ?? {
        classId: initialSession.classId,
        sessionId: initialSession.id,
        courseId: initialSession.courseId || null,
        isStandardLesson: false,
      }
    : activeWorkspace === "library"
    ? {
        isStandardLesson: true,
      }
    : undefined), [activeWorkspace, initialSession, prefillDraft]);

  return (
    <div className="flex flex-col h-full bg-neutral-50">
      {/* Workspace Tabs Header */}
      <div className="shrink-0 bg-neutral-0 border-b border-neutral-200 px-6 pt-4">
        <h1 className="text-xl font-bold text-neutral-800 mb-2">Quản lý Giáo án & Học liệu</h1>
        <Tabs label="Lesson Plan Workspaces">
          <Tab active={activeWorkspace === "teaching"} onClick={() => changeWorkspace("teaching")}>
            Buổi dạy & Giáo án
          </Tab>
          <Tab active={activeWorkspace === "library"} onClick={() => changeWorkspace("library")}>
            Thư viện bài học chuẩn
          </Tab>
          <Tab active={activeWorkspace === "curriculum"} onClick={() => changeWorkspace("curriculum")}>
            Chương trình khóa
          </Tab>
        </Tabs>
      </div>

      {/* Workspace Content */}
      <div className="flex-1 min-h-0 flex flex-col bg-neutral-50">
        {activeWorkspace === "teaching" && (
          <TeachingSessionWorkspace
            onEditLessonPlan={openEdit}
            onCreateLessonPlan={openCreateForSession}
          />
        )}
        {activeWorkspace === "library" && (
          <StandardLessonLibrary
            onEdit={openEditStandard}
            onCreateNew={openCreate}
          />
        )}
        {activeWorkspace === "curriculum" && (
          <CourseCurriculumWorkspace />
        )}
      </div>

      {/* Editor Modal */}
      <Modal
        open={formOpen}
        onClose={handleDone}
        size="2xl"
        bodyClassName="flex flex-col overflow-hidden"
        title={editingStandard ? "Sửa bài chuẩn" : editingPlan ? "Sửa giáo án" : activeWorkspace === "library" ? "Soạn bài chuẩn" : "Soạn giáo án mới"}
      >
        {prefill.isLoading ? (
          <p className="p-6 text-sm text-neutral-500">Đang điền sẵn từ bài chuẩn…</p>
        ) : prefill.isError ? (
          <ErrorState message="Không tải được bài chuẩn để điền sẵn." onRetry={() => void prefill.refetch()} />
        ) : (
          <LessonPlanForm
            editingPlan={editingPlan}
            editingStandard={editingStandard}
            onDone={handleDone}
            createLinks={prefillDraft?.createLinks ?? null}
            {...(prefillDraft ? { prefillNotice: `Đã điền sẵn từ bài chuẩn: ${prefillDraft.sourceTitle}` } : {})}
            {...(formInitialValues ? { initialValues: formInitialValues } : {})}
          />
        )}
      </Modal>
    </div>
  );
}
