// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { renderWithQueryClient } from "@/test/renderWithQueryClient";
import { StudentImportModal } from "@/features/students/components/StudentImportModal";

const mocks = vi.hoisted(() => ({ listStudents: vi.fn(), listClasses: vi.fn(), importStudents: vi.fn(), readXlsxSheet: vi.fn() }));
vi.mock("@/services/firestore/students", () => ({ listStudents: mocks.listStudents, importStudents: mocks.importStudents }));
vi.mock("@/services/firestore/classes", () => ({ listClasses: mocks.listClasses }));
vi.mock("@/utils/readXlsxSheet", () => ({ readXlsxSheet: mocks.readXlsxSheet }));
vi.mock("@/components/feedback/toastContext", () => ({ useToast: () => ({ showToast: vi.fn() }) }));

const onClose = vi.fn();
async function chooseFile() {
  renderWithQueryClient(<StudentImportModal open onClose={onClose} />);
  const input = await screen.findByLabelText(/Chọn file/) as HTMLInputElement;
  await waitFor(() => expect(input.disabled).toBe(false));
  fireEvent.change(input, { target: { files: [new File(["x"], "a.xlsx")] } });
  await screen.findByText("Nguyễn An");
}

describe("StudentImportModal", () => {
  afterEach(cleanup);
  beforeEach(() => {
    onClose.mockReset();
    mocks.listStudents.mockReset().mockResolvedValue([{ id: "HS0001", fullName: "Trùng Tên", dateOfBirth: "" }]);
    mocks.listClasses.mockReset().mockResolvedValue([]);
    mocks.readXlsxSheet.mockReset().mockResolvedValue([["Họ tên", "Ngày sinh"], ["Nguyễn An", "05/03/2015"], ["Trùng Tên", null]]);
    mocks.importStudents.mockReset().mockResolvedValue([{ row: 2, code: "HS0002", status: "saved", message: "" }]);
  });

  test("shows dates in Vietnamese order and leaves doubtful rows unticked", async () => {
    await chooseFile();
    expect(screen.getByText("05/03/2015")).toBeTruthy();
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
    expect(screen.getByRole("button", { name: "Nhập 1 học sinh" })).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox"));
    expect(screen.getByRole("button", { name: "Nhập 2 học sinh" })).toBeTruthy();
  });

  test("two quick clicks save once and closing is locked while saving", async () => {
    let finish: (value: unknown) => void = () => {};
    mocks.importStudents.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    await chooseFile();
    const button = screen.getByRole("button", { name: "Nhập 1 học sinh" });
    fireEvent.click(button); fireEvent.click(button);
    await waitFor(() => expect(mocks.importStudents).toHaveBeenCalledTimes(1));
    const invalidate = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    fireEvent.click(screen.getByRole("button", { name: "Đóng hộp thoại" }));
    expect(onClose).not.toHaveBeenCalled();
    finish([{ row: 2, code: "HS0002", status: "saved", message: "" }]);
    await screen.findByText(/Đã lưu 1/);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["class"] });
    invalidate.mockRestore();
    expect(mocks.readXlsxSheet).toHaveBeenCalledWith(expect.anything(), expect.any(String), true);
    expect(screen.queryByRole("button", { name: /^Nhập \d/ })).toBeNull();
  });

  test("shows partial and unknown results", async () => {
    mocks.importStudents.mockResolvedValue([
      { row: 2, code: "HS0002", status: "unknown", message: "Mất kết nối, có thể đã lưu" },
      { row: 3, code: "HS0003", status: "failed", message: "Lớp không còn hoạt động" },
    ]);
    await chooseFile();
    fireEvent.click(screen.getByRole("button", { name: "Nhập 1 học sinh" }));
    expect(await screen.findByText("Đã lưu 0 · Lỗi 1 · Chưa rõ 1")).toBeTruthy();
    expect(screen.getByText(/Lớp không còn hoạt động/)).toBeTruthy();
  });

  test("does not accept a file when the lists fail to load", async () => {
    mocks.listClasses.mockRejectedValue(new Error("x"));
    renderWithQueryClient(<StudentImportModal open onClose={onClose} />);
    expect(await screen.findByText(/Không tải được/)).toBeTruthy();
    expect((screen.getByLabelText(/Chọn file/) as HTMLInputElement).disabled).toBe(true);
  });
});
