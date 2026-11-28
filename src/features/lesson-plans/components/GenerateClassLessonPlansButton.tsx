import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Wand2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useConfirm } from "@/components/feedback/confirmContext";
import { useToast } from "@/components/feedback/toastContext";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { invalidateLessonPlanQueries, invalidateSessionQueries } from "@/hooks/queryInvalidation";
import {
  prepareLessonPlanGeneration,
  runLessonPlanGeneration,
  summarizeSkipped,
} from "@/services/firestore/lessonPlanGeneration";

export function GenerateClassLessonPlansButton({ classId }: { classId: string }) {
  const { firebaseUser } = useAuth();
  const confirm = useConfirm();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  async function handleClick() {
    if (!firebaseUser || progress) return;
    setProgress({ done: 0, total: 0 });
    try {
      const prepared = await prepareLessonPlanGeneration(classId);
      if (prepared.items.length === 0) {
        showToast({
          title: "Không có buổi nào để tạo",
          description: summarizeSkipped(prepared.skipped) || "Mọi buổi đã có giáo án hoặc chưa gắn khung chương trình.",
          tone: "info",
        });
        return;
      }
      const accepted = await confirm({
        title: `Tạo ${prepared.items.length} bản nháp giáo án?`,
        message: "Nội dung lấy từ bài chuẩn đã duyệt trong khung chương trình. Giáo án được lưu ở dạng nháp, chưa hiển thị cho phụ huynh/học sinh.",
        confirmLabel: "Tạo nháp",
        tone: "primary",
      });
      if (!accepted) return;
      const result = await runLessonPlanGeneration(prepared, firebaseUser.uid, (done, total) => setProgress({ done, total }));
      await Promise.all([invalidateLessonPlanQueries(queryClient), invalidateSessionQueries(queryClient)]);
      showToast({
        title: `Đã tạo ${result.created} bản nháp giáo án`,
        description: result.skipped.length > 0
          ? `Bỏ qua ${result.skipped.length} buổi — ${summarizeSkipped(result.skipped)}`
          : "Mở từng buổi để chỉnh sửa trước khi dạy.",
        tone: result.created > 0 ? "success" : "info",
      });
    } catch (error) {
      showToast({
        title: "Không tạo được giáo án",
        description: error instanceof Error ? error.message : String(error),
        tone: "error",
      });
    } finally {
      setProgress(null);
    }
  }

  const label = !progress
    ? "Tạo nháp từ khung chương trình"
    : progress.total > 0
      ? `Đang tạo ${progress.done}/${progress.total}…`
      : "Đang kiểm tra…";

  return (
    <Button icon={<Wand2 size={16} />} disabled={!!progress} onClick={() => void handleClick()}>
      {label}
    </Button>
  );
}
