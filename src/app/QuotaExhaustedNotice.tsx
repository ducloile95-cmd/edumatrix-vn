import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { onLog } from "firebase/app";
import { useToast } from "@/components/feedback/toastContext";
import { isQuotaExhausted } from "@/app/quotaExhausted";

/** Bao mot lan moi tab khi Firestore het quota. */
export function QuotaExhaustedNotice() {
  const client = useQueryClient();
  const { showToast } = useToast();
  const shown = useRef(false);

  useEffect(() => {
    const show = () => {
      if (shown.current) return;
      shown.current = true;
      showToast({
        tone: "error",
        title: "Hệ thống đã hết lượt truy cập miễn phí hôm nay",
        description: "Dữ liệu có thể không tải được và thay đổi có thể chưa được lưu. Hãy tải lại trang sau khoảng 15:00 (giờ Việt Nam).",
      });
    };
    const notify = (error: unknown) => { if (isQuotaExhausted(error)) show(); };
    // Doc va luu thuong khong nhan duoc ma loi nay (unavailable hoac treo); SDK chi ghi no ra log.
    onLog(({ type, message }) => {
      if (type === "@firebase/firestore" && message.includes("resource-exhausted")) show();
    }, { level: "error" });
    const offQueries = client.getQueryCache().subscribe((event) => {
      if (event.type === "updated" && event.action.type === "error") notify(event.action.error);
    });
    const offMutations = client.getMutationCache().subscribe((event) => {
      if (event.type === "updated" && event.action.type === "error") notify(event.action.error);
    });
    return () => { onLog(null); offQueries(); offMutations(); };
  }, [client, showToast]);

  return null;
}
