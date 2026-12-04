import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileUp, Plus } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { DataListPanel } from "@/components/ui/dataListLayout";
import { FilterField, FilterSelect, FilterToolbar } from "@/components/ui/FilterToolbar";
import { SearchInput } from "@/components/ui/SearchInput";
import { ErrorState } from "@/components/feedback/ErrorState";
import { useConfirm } from "@/components/feedback/confirmContext";
import { useToast } from "@/components/feedback/toastContext";
import { StandardLessonImportModal } from "@/features/lesson-plans/components/StandardLessonImportModal";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { listSubjects } from "@/services/firestore/subjects";
import { listCourseIdsUsingStandardLesson } from "@/services/firestore/courseCurricula";
import { listCourses } from "@/services/firestore/courses";
import { deleteStandardLesson, listAllStandardLessons, STANDARD_LESSON_ACTIONS, transitionStandardLessons, type StandardLessonAction } from "@/services/firestore/standardLessons";
import { MAX_IMPORT_LESSONS } from "@/constants/standardLessonImport";
import { compareStandardLessons, programKey } from "@/utils/standardLessonOrder";
import type { StandardLessonApprovalStatus, StandardLessonDoc } from "@/types/academic";

type Lesson = StandardLessonDoc & { id: string };

interface StandardLessonLibraryProps {
  onEdit: (lesson: Lesson) => void;
  onCreateNew: () => void;
}

const STATUS: Record<StandardLessonApprovalStatus, { label: string; className: string }> = {
  draft: { label: "Bản nháp", className: "bg-neutral-100 text-neutral-600" },
  pending: { label: "Chờ duyệt", className: "bg-warning-50 text-warning-800" },
  approved: { label: "Đã duyệt", className: "bg-success-50 text-success-700" },
  paused: { label: "Tạm dừng", className: "bg-warning-50 text-warning-800" },
  archived: { label: "Đã lưu trữ", className: "bg-danger-50 text-danger-700" },
};

const ACTION_LABEL: Record<StandardLessonAction, string> = {
  submit: "Gửi duyệt", approve: "Duyệt", return: "Trả về nháp", pause: "Tạm dừng", resume: "Mở lại", reopen: "Đưa về nháp", archive: "Lưu trữ",
};

export function StandardLessonLibrary({ onEdit, onCreateNew }: StandardLessonLibraryProps) {
  const { showToast } = useToast();
  const confirm = useConfirm();
  const { firebaseUser, userDoc } = useAuth();
  const isAdmin = userDoc?.role === "admin";
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [program, setProgram] = useState("");
  const [status, setStatus] = useState("");
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [importOpen, setImportOpen] = useState(false);

  const subjectsQuery = useQuery({ queryKey: ["subjects"], queryFn: listSubjects });
  const lessonsQuery = useQuery({ queryKey: ["standard-lessons", "all"], queryFn: () => listAllStandardLessons() });
  const subjectNames = useMemo(() => new Map((subjectsQuery.data ?? []).map((subject) => [subject.id, subject.name])), [subjectsQuery.data]);
  const ordered = useMemo(
    () => [...(lessonsQuery.data ?? [])].sort(compareStandardLessons((id) => subjectNames.get(id) ?? id)),
    [lessonsQuery.data, subjectNames],
  );
  const programs = new Map(ordered.flatMap((lesson) => (lesson.programName ? [[programKey(lesson.programName), lesson.programName] as const] : [])));
  const needle = search.normalize("NFC").trim().toLowerCase();
  const visible = ordered.filter((lesson) => (!subjectId || lesson.subjectId === subjectId)
    && (!program || programKey(lesson.programName) === program)
    && (!status || lesson.approvalStatus === status)
    && (!needle || lesson.title.normalize("NFC").toLowerCase().includes(needle)));
  const groups = new Map<string, Lesson[]>();
  visible.forEach((lesson) => {
    const key = `${lesson.subjectId}::${programKey(lesson.programName)}`;
    const group = groups.get(key);
    if (group) group.push(lesson);
    else groups.set(key, [lesson]);
  });

  const owns = (lesson: Lesson) => isAdmin || lesson.createdBy === firebaseUser?.uid;
  const selectable = (lesson: Lesson) => (lesson.approvalStatus === "draft" && owns(lesson)) || (isAdmin && lesson.approvalStatus === "pending");
  const selectableIds = visible.filter(selectable).map((lesson) => lesson.id);
  const chosen = ordered.filter((lesson) => selected.has(lesson.id) && selectable(lesson));
  const allChosen = selectableIds.length > 0 && selectableIds.every((id) => selected.has(id));
  const bulkActions: StandardLessonAction[] = isAdmin ? ["return", "submit", "approve"] : ["submit"];

  const clearSelection = () => setSelected(new Set());
  const filterBy = (setter: (value: string) => void) => (value: string) => { setter(value); clearSelection(); };
  const toggle = (id: string) => setSelected((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["standard-lessons"] });
  const transition = useMutation({
    mutationFn: ({ lessons, action }: { lessons: Lesson[]; action: StandardLessonAction }) => transitionStandardLessons(lessons, action),
    onSuccess: (count, { action }) => { clearSelection(); showToast({ title: `${ACTION_LABEL[action]}: ${count} bài`, tone: "success" }); },
    onError: () => showToast({ title: "Không thực hiện được", description: "Chưa bài nào thay đổi. Danh sách đang tải lại, hãy kiểm tra rồi thử lại.", tone: "error" }),
    onSettled: refresh,
  });

  const remove = useMutation({
    mutationFn: (id: string) => deleteStandardLesson(id),
    onSuccess: () => showToast({ title: "Đã xóa bài nháp", tone: "success" }),
    onError: () => showToast({ title: "Không xóa được bài", description: "Danh sách đang tải lại, hãy kiểm tra trạng thái của bài.", tone: "error" }),
    onSettled: refresh,
  });

  async function confirmDelete(lesson: Lesson) {
    if (await confirm({ title: "Xóa bài nháp?", message: `"${lesson.title}" sẽ bị xóa hẳn và không thể khôi phục.`, confirmLabel: "Xóa" })) remove.mutate(lesson.id);
  }

  /** null = khong doc duoc -> dung lai. */
  async function usageWarning(lesson: Lesson): Promise<string | null> {
    try {
      const ids = await listCourseIdsUsingStandardLesson(lesson.id);
      if (ids.length === 0) return lesson.title;
      const names = new Map((await listCourses()).map((course) => [course.id, course.name]));
      return `"${lesson.title}" đang có trong khung của: ${ids.map((id) => names.get(id) ?? id).join(", ")}. Các buổi dùng bài này sẽ không tạo được giáo án mới từ bài chuẩn. Giáo án lớp đã tạo không bị ảnh hưởng.`;
    } catch {
      showToast({ title: "Không kiểm tra được khóa đang dùng bài", description: "Chưa thay đổi gì. Vui lòng thử lại.", tone: "error" });
      return null;
    }
  }

  async function run(lessons: Lesson[], action: StandardLessonAction, skipped = 0) {
    if (lessons.length > MAX_IMPORT_LESSONS) {
      showToast({ title: `Mỗi lần tối đa ${MAX_IMPORT_LESSONS} bài`, description: "Hãy lọc bớt hoặc chọn ít bài hơn.", tone: "error" });
      return;
    }
    const warning = action === "pause" || action === "archive" ? await usageWarning(lessons[0]) : undefined;
    if (warning === null) return;
    const message = warning ?? (lessons.length === 1 && !skipped ? lessons[0].title : `Xử lý ${lessons.length} bài, bỏ qua ${skipped} bài không phù hợp.`);
    if (await confirm({ title: `${ACTION_LABEL[action]}?`, message, confirmLabel: ACTION_LABEL[action], tone: "primary" })) transition.mutate({ lessons, action });
  }

  function rowActions(lesson: Lesson): StandardLessonAction[] {
    if (lesson.approvalStatus === "draft") return isAdmin ? ["submit", "approve"] : owns(lesson) ? ["submit"] : [];
    if (!isAdmin) return [];
    if (lesson.approvalStatus === "pending") return ["approve", "return"];
    if (lesson.approvalStatus === "approved") return ["pause", "archive"];
    if (lesson.approvalStatus === "paused") return ["resume", "reopen", "archive"];
    return [];
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-neutral-50/50 p-4 sm:p-6">
      {(subjectsQuery.isError || lessonsQuery.isError) && (
        <ErrorState
          message="Không tải được dữ liệu. Danh sách bên dưới có thể bị thiếu."
          onRetry={() => { if (subjectsQuery.isError) void subjectsQuery.refetch(); if (lessonsQuery.isError) void lessonsQuery.refetch(); }}
        />
      )}
      <FilterToolbar label="Bộ lọc thư viện bài học chuẩn" className="[&>div]:xl:grid-cols-[minmax(220px,1fr)_180px_180px_180px_auto]">
        <FilterField label="Tìm bài" htmlFor="library-search">
          <SearchInput id="library-search" value={search} onChange={filterBy(setSearch)} placeholder="Tên bài" />
        </FilterField>
        <FilterSelect id="library-subject-filter" label="Môn học" value={subjectId} onChange={filterBy(setSubjectId)}
          options={[{ value: "", label: "Tất cả môn" }, ...[...subjectNames].map(([value, label]) => ({ value, label }))]} />
        <FilterSelect id="library-program-filter" label="Bộ giáo án" value={program} onChange={filterBy(setProgram)}
          options={[{ value: "", label: "Tất cả bộ" }, ...[...programs].map(([value, label]) => ({ value, label }))]} />
        <FilterSelect id="library-status-filter" label="Trạng thái" value={status} onChange={filterBy(setStatus)}
          options={[{ value: "", label: "Tất cả trạng thái" }, ...Object.entries(STATUS).map(([value, item]) => ({ value, label: item.label }))]} />
        <div className="flex flex-wrap items-end gap-2">
          <Button onClick={() => setImportOpen(true)} icon={<FileUp size={16} />}>Nhập từ Excel</Button>
          <Button onClick={onCreateNew} variant="primary" icon={<Plus size={16} />}>Soạn bài chuẩn</Button>
        </div>
      </FilterToolbar>

      <DataListPanel className="min-h-0 rounded-card border border-neutral-200 bg-neutral-0 shadow-xs">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-neutral-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-neutral-900">Hiện {visible.length} / {ordered.length} bài</h2>
          {selectableIds.length > 0 && (
            <label className="flex min-h-touch items-center gap-2 text-sm">
              <input type="checkbox" checked={allChosen} onChange={() => setSelected(allChosen ? new Set() : new Set(selectableIds))} />
              Chọn tất cả theo bộ lọc ({selectableIds.length})
            </label>
          )}
        </div>
        <div className="flex-1 overflow-y-auto">
          {lessonsQuery.isLoading && <p className="p-6 text-sm text-neutral-500">Đang tải…</p>}
          {lessonsQuery.isSuccess && visible.length === 0 && <p className="p-10 text-center text-sm text-neutral-500">Không có bài chuẩn nào phù hợp.</p>}
          {[...groups].map(([key, lessons]) => (
            <section key={key}>
              <h3 className="sticky top-0 z-10 border-b border-neutral-200 bg-neutral-50 px-4 py-2 text-sm font-bold text-neutral-800">
                {lessons[0].programName || "Chưa xếp bộ"}{" "}
                <span className="font-normal text-neutral-500">· {subjectNames.get(lessons[0].subjectId) ?? "Môn khác"} · {lessons.length} bài</span>
              </h3>
              <ul>
                {lessons.map((lesson) => (
                  <li key={lesson.id} data-testid="standard-lesson-row" data-sequence={lesson.sequenceNumber}
                    className={`flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-neutral-100 px-4 py-2 ${selected.has(lesson.id) ? "bg-primary-50" : ""}`}>
                    <span className="w-5 shrink-0">
                      {selectable(lesson) && <input type="checkbox" aria-label={`Chọn ${lesson.title}`} checked={selected.has(lesson.id)} onChange={() => toggle(lesson.id)} />}
                    </span>
                    <span className="w-9 shrink-0 text-center text-sm font-bold text-primary-700">{lesson.sequenceNumber ?? "—"}</span>
                    <div className="min-w-0 flex-1 basis-40">
                      <p className="text-sm font-medium text-neutral-900">{lesson.title}</p>
                      <p className="text-xs text-neutral-500">{lesson.durationMinutes} phút</p>
                    </div>
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS[lesson.approvalStatus].className}`}>{STATUS[lesson.approvalStatus].label}</span>
                    <div className="flex flex-wrap justify-end gap-1.5 max-sm:w-full sm:min-w-56">
                      {lesson.approvalStatus === "draft" && owns(lesson) && <Button size="sm" onClick={() => onEdit(lesson)}>Sửa</Button>}
                      {lesson.approvalStatus === "draft" && !lesson.everApproved && owns(lesson) && (
                        <Button size="sm" disabled={remove.isPending} onClick={() => void confirmDelete(lesson)}>Xóa</Button>
                      )}
                      {rowActions(lesson).map((action) => (
                        <Button key={action} size="sm" disabled={transition.isPending} onClick={() => void run([lesson], action)}>{ACTION_LABEL[action]}</Button>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        {chosen.length > 0 && (
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-neutral-700 bg-neutral-900 px-4 py-3 text-white">
            <strong className="mr-auto text-sm">Đã chọn {chosen.length} bài</strong>
            {bulkActions.map((action) => {
              const lessons = chosen.filter((lesson) => STANDARD_LESSON_ACTIONS[action].from.includes(lesson.approvalStatus));
              return (
                <Button key={action} size="sm" variant={action === "approve" ? "primary" : "secondary"} disabled={lessons.length === 0} loading={transition.isPending}
                  onClick={() => void run(lessons, action, chosen.length - lessons.length)}>{`${ACTION_LABEL[action]} (${lessons.length})`}</Button>
              );
            })}
            <Button size="sm" onClick={clearSelection}>Bỏ chọn</Button>
          </div>
        )}
      </DataListPanel>
      <StandardLessonImportModal open={importOpen} onClose={() => setImportOpen(false)} />
    </div>
  );
}
