import { useRef, useState, type ChangeEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatInTimeZone } from "date-fns-tz";
import { Download, FileUp } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { ErrorState } from "@/components/feedback/ErrorState";
import { useToast } from "@/components/feedback/toastContext";
import { parseStudentRows, type StudentImportResult } from "@/features/students/utils/studentImport";
import { listClasses } from "@/services/firestore/classes";
import { importStudents, listStudents, type StudentImportOutcome } from "@/services/firestore/students";
import { readXlsxSheet } from "@/utils/readXlsxSheet";

const TOO_BIG = "File quá lớn để đọc trên trình duyệt. Hãy chia thành nhiều file nhỏ hơn rồi nhập lần lượt.";
const showDate = (value: string) => (value ? value.split("-").reverse().join("/") : "Chưa cập nhật");
const OUTCOME_LABEL = { saved: "Đã lưu", failed: "Lỗi", unknown: "Chưa rõ" } as const;

export function StudentImportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const [result, setResult] = useState<StudentImportResult | null>(null);
  const [confirmed, setConfirmed] = useState<number[]>([]);
  const [outcomes, setOutcomes] = useState<StudentImportOutcome[] | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const submitting = useRef(false);

  // Luon doc moi: kiem tra trung ma tren danh sach cu se sai.
  const fresh = { enabled: open && !outcomes, staleTime: 0, refetchOnWindowFocus: false } as const;
  const students = useQuery({ queryKey: ["students", "excel-import"], queryFn: listStudents, ...fresh });
  const classes = useQuery({ queryKey: ["classes", "excel-import"], queryFn: listClasses, ...fresh });
  const loadError = students.isError || classes.isError;
  const ready = students.isSuccess && classes.isSuccess && !students.isFetching && !classes.isFetching;

  const importMutation = useMutation({
    mutationFn: importStudents,
    onSuccess: (items) => { setOutcomes(items); setResult(null); },
    onError: (error) => showToast({ title: "Chưa nhập được học sinh nào", description: error instanceof Error ? error.message : String(error), tone: "error" }),
    onSettled: () => {
      submitting.current = false;
      void queryClient.invalidateQueries({ queryKey: ["students"] });
      void queryClient.invalidateQueries({ queryKey: ["classes"] });
      void queryClient.invalidateQueries({ queryKey: ["class"] });
    },
  });

  function reset() {
    setResult(null); setConfirmed([]); setOutcomes(null); setFileError(null);
  }

  function close() {
    if (submitting.current) return;
    reset();
    onClose();
  }

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    reset();
    setReading(true);
    try {
      const rows = await readXlsxSheet(file, TOO_BIG, true);
      const today = formatInTimeZone(new Date(), "Asia/Ho_Chi_Minh", "yyyy-MM-dd");
      setResult(parseStudentRows(rows, students.data ?? [], classes.data ?? [], today));
    } catch (error) {
      setFileError(error instanceof Error ? error.message : "Không đọc được file Excel.");
    } finally {
      setReading(false);
    }
  }

  const selected = (result?.rows ?? []).filter((item) => item.confirmReason === null || confirmed.includes(item.row));
  const fileLevelError = result?.errors.find((item) => item.row === 0);
  const count = (status: StudentImportOutcome["status"]) => outcomes?.filter((item) => item.status === status).length ?? 0;

  function submit() {
    if (submitting.current || selected.length === 0) return;
    submitting.current = true;
    importMutation.mutate(selected);
  }

  return (
    <Modal open={open} onClose={close} size="2xl" title="Nhập học sinh từ Excel">
      <div className="space-y-4 p-4 sm:p-5">
        {!outcomes && (
          <div className="flex flex-wrap items-center gap-3">
            <a href="/templates/mau-hoc-sinh.xlsx" download className="inline-flex items-center gap-2 text-sm font-semibold text-primary-700 hover:underline">
              <Download size={16} /> Tải file mẫu
            </a>
            <label className={`inline-flex cursor-pointer items-center gap-2 rounded-input border border-neutral-300 px-3 py-2 text-sm font-semibold focus-within:ring-2 focus-within:ring-primary-100 ${ready ? "" : "opacity-50"}`}>
              <FileUp size={16} /> {reading ? "Đang đọc file…" : "Chọn file .xlsx"}
              <input type="file" accept=".xlsx" className="sr-only" onChange={(event) => void handleFile(event)} disabled={!ready || loadError || reading || importMutation.isPending} />
            </label>
            {!ready && !loadError && <span className="text-xs text-neutral-500">Đang tải học sinh và lớp…</span>}
          </div>
        )}

        {loadError && !outcomes && <ErrorState message="Không tải được danh sách học sinh hoặc lớp." onRetry={() => { void students.refetch(); void classes.refetch(); }} />}
        {(fileError || fileLevelError) && <p className="rounded-card bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{fileError ?? fileLevelError?.message}</p>}

        {result && !fileLevelError && (
          <>
            <p className="text-sm text-neutral-700">
              {result.rows.length} em có thể nhập · {result.errors.length} lỗi · {result.skipped.length} bỏ qua · {result.warnings.length} cảnh báo
            </p>
            <div className="max-h-72 overflow-auto rounded-card border border-neutral-200">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 bg-neutral-50 text-xs text-neutral-500">
                  <tr>{["Dòng", "Mã", "Họ tên", "Ngày sinh", "Lớp", "Ngày vào lớp", "Trạng thái", "Cần xác nhận"].map((name) => <th key={name} className="px-3 py-2">{name}</th>)}</tr>
                </thead>
                <tbody>
                  {result.rows.map((item) => (
                    <tr key={item.row} className="border-t border-neutral-100">
                      <td className="px-3 py-1.5">{item.row}</td>
                      <td className="px-3 py-1.5">{item.code}{item.autoCode ? " (tự tạo)" : ""}</td>
                      <td className="px-3 py-1.5">{item.fullName}</td>
                      <td className="px-3 py-1.5">{showDate(item.dateOfBirth)}</td>
                      <td className="px-3 py-1.5">{item.className || "Chưa có lớp"}</td>
                      <td className="px-3 py-1.5">{item.classId ? (item.joinedOn ? showDate(item.joinedOn) : "Ngày nhập") : "—"}</td>
                      <td className="px-3 py-1.5">{item.status === "active" ? "Đang học" : "Đã nghỉ"}</td>
                      <td className="px-3 py-1.5">
                        {item.confirmReason && (
                          <label className="inline-flex items-center gap-2 text-amber-700">
                            <input
                              type="checkbox"
                              checked={confirmed.includes(item.row)}
                              disabled={importMutation.isPending}
                              onChange={(event) => setConfirmed((rows) => event.target.checked ? [...rows, item.row] : rows.filter((row) => row !== item.row))}
                            />
                            {item.confirmReason}. Vẫn nhập
                          </label>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {[
              { items: result.errors, tone: "text-red-700" },
              { items: result.warnings, tone: "text-amber-700" },
              { items: result.skipped, tone: "text-neutral-500" },
            ].filter((group) => group.items.length > 0).map((group) => (
              <ul key={group.tone} className={`max-h-32 space-y-0.5 overflow-auto text-xs ${group.tone}`}>
                {group.items.map((item) => <li key={item.message}>{item.message}</li>)}
              </ul>
            ))}
            <p className="text-xs text-neutral-500">Mã học sinh không đổi được sau khi nhập.</p>
          </>
        )}

        {outcomes && (
          <div role="status" className="space-y-2">
            <p className="text-sm font-semibold">{`Đã lưu ${count("saved")} · Lỗi ${count("failed")} · Chưa rõ ${count("unknown")}`}</p>
            {count("unknown") > 0 && <p className="text-sm text-amber-700">Hãy tải lại trang và kiểm tra các em "Chưa rõ" trước khi nhập lại.</p>}
            <ul className="max-h-72 overflow-auto text-sm">
              {outcomes.map((item) => <li key={item.code}>{`Dòng ${item.row} · ${item.code} · ${OUTCOME_LABEL[item.status]}${item.message ? `: ${item.message}` : ""}`}</li>)}
            </ul>
          </div>
        )}

        <div className="flex justify-end gap-2 border-t border-neutral-200 pt-4">
          <Button onClick={close} disabled={importMutation.isPending}>Đóng</Button>
          {outcomes
            ? <Button onClick={reset}>Chọn file khác</Button>
            : (
              <Button variant="primary" disabled={selected.length === 0 || importMutation.isPending} loading={importMutation.isPending} onClick={submit}>
                {`Nhập ${selected.length} học sinh`}
              </Button>
            )}
        </div>
      </div>
    </Modal>
  );
}
