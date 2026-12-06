import { useState, type ChangeEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileUp } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { ErrorState } from "@/components/feedback/ErrorState";
import { useToast } from "@/components/feedback/toastContext";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { parseStandardLessonRows, type StandardLessonImportResult } from "@/features/lesson-plans/utils/standardLessonImport";
import { importStandardLessons, listAllStandardLessons } from "@/services/firestore/standardLessons";
import { listSubjects } from "@/services/firestore/subjects";
import { readXlsxSheet } from "@/utils/readXlsxSheet";

const TOO_BIG_TO_READ = "File quá lớn để đọc trên trình duyệt. Hãy chia thành nhiều file nhỏ hơn (khoảng 100 bài mỗi file) rồi nhập lần lượt.";

export function StandardLessonImportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { firebaseUser, userDoc } = useAuth();
  const isAdmin = userDoc?.role === "admin";
  const [approveNow, setApproveNow] = useState(true);
  const approve = isAdmin && approveNow;
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [fileError, setFileError] = useState<string | null>(null);
  const [result, setResult] = useState<StandardLessonImportResult | null>(null);
  const [reading, setReading] = useState(false);

  const { data: subjects = [], isError: subjectsError, refetch: refetchSubjects } = useQuery({ queryKey: ["subjects"], queryFn: listSubjects, enabled: open });
  const existing = useQuery({ queryKey: ["standard-lessons", "all"], queryFn: () => listAllStandardLessons(), enabled: open });

  function close() {
    setResult(null);
    setFileError(null);
    onClose();
  }

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    setResult(null);
    setFileError(null);
    if (!file) return;
    setReading(true);
    try {
      const rows = await readXlsxSheet(file, TOO_BIG_TO_READ);
      // Doc lai tu may chu: danh sach luu tam co the thieu bai vua nhap o noi khac.
      const library = await existing.refetch();
      if (!library.isSuccess) throw new Error("Không tải được thư viện bài để kiểm tra trùng. Hãy thử lại.");
      setResult(parseStandardLessonRows(rows, subjects, library.data));
    } catch (error) {
      setFileError(error instanceof Error ? error.message : "Không đọc được file Excel.");
    } finally {
      setReading(false);
    }
  }

  const importMutation = useMutation({
    mutationFn: () => importStandardLessons((result?.lessons ?? []).map((lesson) => lesson.input), firebaseUser?.uid ?? "", approve),
    onSuccess: (count) => {
      void queryClient.invalidateQueries({ queryKey: ["standard-lessons"] });
      showToast({ title: `Đã nhập ${count} bài chuẩn`, description: approve ? "Các bài đã được duyệt, dùng được ngay." : "Các bài ở trạng thái nháp. Gửi duyệt để dùng trong khung chương trình.", tone: "success" });
      close();
    },
    onError: (error) => {
      // May chu co the da ghi nhung mat phan hoi: bat chon lai file de kiem tra trung.
      setResult(null);
      void queryClient.invalidateQueries({ queryKey: ["standard-lessons"] });
      showToast({ title: "Nhập chưa thành công. Hãy chọn lại file để kiểm tra", description: error instanceof Error ? error.message : String(error), tone: "error" });
    },
  });

  const lessonCount = result?.lessons.length ?? 0;
  const rowErrorCount = result?.errors.filter((error) => error.row > 0).length ?? 0;
  const fileLevelError = result?.errors.find((error) => error.row === 0);
  const ready = !!subjects.length && existing.isSuccess;

  return (
    <Modal open={open} onClose={close} size="2xl" title="Nhập bài chuẩn từ Excel">
      <div className="space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-3">
          <a href="/templates/mau-bai-chuan.xlsx" download className="inline-flex items-center gap-2 text-sm font-semibold text-primary-700 hover:underline">
            <Download size={16} /> Tải file mẫu
          </a>
          <label className={`inline-flex cursor-pointer items-center gap-2 rounded-input border border-neutral-300 px-3 py-2 text-sm font-semibold ${ready ? "" : "pointer-events-none opacity-50"}`}>
            <FileUp size={16} /> {reading ? "Đang đọc file…" : "Chọn file .xlsx"}
            <input type="file" accept=".xlsx" className="sr-only" onChange={(event) => void handleFile(event)} disabled={!ready || reading} />
          </label>
          {!ready && !subjectsError && !existing.isError && <span className="text-xs text-neutral-500">Đang tải danh mục môn và thư viện…</span>}
        </div>

        {(subjectsError || existing.isError) && <ErrorState message="Không tải được danh mục môn hoặc thư viện bài." onRetry={() => { if (subjectsError) void refetchSubjects(); if (existing.isError) void existing.refetch(); }} />}
        {fileError && <p className="rounded-card bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{fileError}</p>}
        {fileLevelError && <p className="rounded-card bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{fileLevelError.message}</p>}

        {result && !fileLevelError && (
          <>
            <p className="text-sm text-neutral-700">
              <strong>{lessonCount}</strong> bài hợp lệ · <strong>{rowErrorCount}</strong> lỗi · <strong>{result.duplicates.length}</strong> trùng (bỏ qua) · <strong>{result.warnings.length}</strong> cảnh báo
            </p>
            {lessonCount > 0 && (
              <div className="max-h-64 overflow-auto rounded-card border border-neutral-200">
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 bg-neutral-50 text-xs text-neutral-500">
                    <tr><th className="px-3 py-2">Dòng</th><th className="px-3 py-2">Môn</th><th className="px-3 py-2">Bộ</th><th className="px-3 py-2">STT</th><th className="px-3 py-2">Tên bài</th><th className="px-3 py-2">Phút</th><th className="px-3 py-2">Hoạt động</th></tr>
                  </thead>
                  <tbody>
                    {result.lessons.map((lesson) => (
                      <tr key={lesson.row} className="border-t border-neutral-100">
                        <td className="px-3 py-1.5">{lesson.row}</td>
                        <td className="px-3 py-1.5">{lesson.subjectCode}</td>
                        <td className="px-3 py-1.5">{lesson.input.programName ?? "—"}</td>
                        <td className="px-3 py-1.5">{lesson.input.sequenceNumber ?? "—"}</td>
                        <td className="px-3 py-1.5">✓ {lesson.input.title}</td>
                        <td className="px-3 py-1.5">{lesson.input.durationMinutes}</td>
                        <td className="px-3 py-1.5">{lesson.input.activities.length}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {[
              { items: result.errors.map((error) => `✗ ${error.message}`), tone: "text-red-700" },
              { items: result.warnings.map((warning) => `⚠ ${warning.message}`), tone: "text-amber-700" },
              { items: result.duplicates.map((duplicate) => `Dòng ${duplicate.row}: "${duplicate.title}" đã có trong thư viện, bỏ qua`), tone: "text-neutral-500" },
            ].filter((group) => group.items.length > 0).map((group) => (
              <ul key={group.tone} className={`max-h-32 space-y-0.5 overflow-auto text-xs ${group.tone}`}>
                {group.items.map((item) => <li key={item}>{item}</li>)}
              </ul>
            ))}
          </>
        )}

        {isAdmin && lessonCount > 0 && (
          <fieldset className="grid gap-2 sm:grid-cols-2">
            <legend className="mb-1 text-sm font-semibold text-neutral-700">Sau khi nhập</legend>
            {[
              { value: true, label: "Duyệt luôn", hint: "Dùng được ngay, không cần gửi duyệt." },
              { value: false, label: "Lưu nháp", hint: "Xem lại rồi duyệt sau." },
            ].map((option) => (
              <label key={option.label} className="flex min-h-touch cursor-pointer items-start gap-2 rounded-input border border-neutral-300 p-3 text-sm has-[:checked]:border-primary-500 has-[:checked]:bg-primary-50">
                <input type="radio" name="import-status" className="mt-0.5" checked={approveNow === option.value} onChange={() => setApproveNow(option.value)} />
                <span><strong>{option.label}</strong><span className="block text-xs text-neutral-500">{option.hint}</span></span>
              </label>
            ))}
          </fieldset>
        )}

        <div className="flex justify-end gap-2 border-t border-neutral-200 pt-4">
          <Button onClick={close}>Hủy</Button>
          <Button
            variant="primary"
            disabled={lessonCount === 0 || importMutation.isPending}
            loading={importMutation.isPending}
            onClick={() => importMutation.mutate()}
          >
            {`Nhập ${lessonCount} bài${rowErrorCount > 0 ? ` (bỏ qua ${rowErrorCount} dòng lỗi)` : ""}`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
