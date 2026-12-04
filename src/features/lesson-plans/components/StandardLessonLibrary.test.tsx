// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ role: "admin", lessons: [] as unknown[], list: vi.fn(), transition: vi.fn(), usage: vi.fn(), remove: vi.fn(), toast: vi.fn() }));
vi.mock("@/features/auth/hooks/useAuth", () => ({ useAuth: () => ({ firebaseUser: { uid: "t1" }, userDoc: { role: mocks.role } }) }));
vi.mock("@/components/feedback/toastContext", () => ({ useToast: () => ({ showToast: mocks.toast }) }));
vi.mock("@/features/lesson-plans/components/StandardLessonImportModal", () => ({ StandardLessonImportModal: () => null }));
vi.mock("@/services/firestore/subjects", () => ({ listSubjects: async () => [{ id: "s", name: "Toán" }] }));
vi.mock("@/services/firestore/standardLessons", () => ({
  listAllStandardLessons: mocks.list,
  transitionStandardLessons: mocks.transition,
  deleteStandardLesson: mocks.remove,
  STANDARD_LESSON_ACTIONS: {
    submit: { from: ["draft"], to: "pending" }, approve: { from: ["draft", "pending"], to: "approved" }, return: { from: ["pending"], to: "draft" },
    pause: { from: ["approved"], to: "paused" }, resume: { from: ["paused"], to: "approved" }, reopen: { from: ["paused"], to: "draft" },
    archive: { from: ["approved", "paused"], to: "archived" },
  },
}));
vi.mock("@/services/firestore/courseCurricula", () => ({ listCourseIdsUsingStandardLesson: mocks.usage }));
vi.mock("@/services/firestore/courses", () => ({ listCourses: async () => [{ id: "c", name: "Tiền tiểu học 2026" }] }));
import { StandardLessonLibrary } from "@/features/lesson-plans/components/StandardLessonLibrary";

const lesson = (n: number, approvalStatus: string, createdBy = "t1") => ({
  id: `l${n}`, title: `Bài ${n}`, subjectId: "s", programName: "Hệ A", sequenceNumber: n, durationMinutes: 90, approvalStatus, createdBy, revision: 1,
});
const view = () => render(<QueryClientProvider client={new QueryClient()}><StandardLessonLibrary onEdit={vi.fn()} onCreateNew={vi.fn()} /></QueryClientProvider>);
const selectAll = async () => {
  const rows = await screen.findAllByTestId("standard-lesson-row");
  fireEvent.click(screen.getByLabelText(/Chọn tất cả/));
  return rows;
};

beforeEach(() => {
  mocks.role = "admin";
  mocks.lessons = [lesson(10, "draft"), lesson(2, "pending"), lesson(1, "draft", "other"), lesson(3, "approved")];
  mocks.list.mockReset().mockImplementation(async () => mocks.lessons);
  mocks.transition.mockReset().mockResolvedValue(1);
  mocks.usage.mockReset().mockResolvedValue(["c"]);
  mocks.remove.mockReset().mockResolvedValue(undefined);
  mocks.toast.mockReset();
  vi.spyOn(window, "confirm").mockReset().mockReturnValue(true);
});
afterEach(cleanup);

describe("StandardLessonLibrary", () => {
  test("orders by STT and bulk-approves drafts and pending", async () => {
    view();
    const rows = await selectAll();
    expect(rows.map((row) => row.dataset.sequence)).toEqual(["1", "2", "3", "10"]);
    fireEvent.click(screen.getByRole("button", { name: "Duyệt (3)" }));
    await waitFor(() => expect(mocks.transition).toHaveBeenCalled());
    expect(mocks.transition.mock.calls[0][0].map((item: { id: string }) => item.id)).toEqual(["l1", "l2", "l10"]);
    expect(mocks.transition.mock.calls[0][1]).toBe("approve");
  });

  test("teacher only selects own drafts and cannot approve", async () => {
    mocks.role = "teacher";
    view();
    await selectAll();
    expect(screen.getByRole("button", { name: "Gửi duyệt (1)" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Duyệt/ })).toBeNull();
  });

  test("a rejected batch shows an error and reloads", async () => {
    mocks.transition.mockRejectedValue(new Error("permission-denied"));
    view();
    await selectAll();
    fireEvent.click(screen.getByRole("button", { name: "Duyệt (3)" }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ tone: "error" })));
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(2));
  });

  test("changing a filter clears the selection", async () => {
    view();
    await selectAll();
    fireEvent.change(screen.getByLabelText("Trạng thái"), { target: { value: "draft" } });
    expect(screen.queryByText(/Đã chọn/)).toBeNull();
  });

  test("pausing names the courses that use the lesson", async () => {
    view();
    fireEvent.click(await screen.findByRole("button", { name: "Tạm dừng" }));
    await waitFor(() => expect(mocks.transition).toHaveBeenCalled());
    expect(vi.mocked(window.confirm).mock.calls[0][0]).toContain("Tiền tiểu học 2026");
    expect(mocks.transition.mock.calls[0][1]).toBe("pause");
  });

  test("does not pause when usage cannot be read", async () => {
    mocks.usage.mockRejectedValue(new Error("offline"));
    view();
    fireEvent.click(await screen.findByRole("button", { name: "Tạm dừng" }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalled());
    expect(mocks.transition).not.toHaveBeenCalled();
  });

  test("a paused lesson can be resumed, returned to draft or archived", async () => {
    mocks.lessons = [lesson(1, "paused")];
    view();
    for (const name of ["Mở lại", "Đưa về nháp", "Lưu trữ"]) expect(await screen.findByRole("button", { name })).toBeTruthy();
  });

  test("deletes a never-approved draft only", async () => {
    mocks.lessons = [lesson(1, "draft"), { ...lesson(2, "draft"), everApproved: true }, lesson(3, "approved")];
    view();
    await screen.findAllByTestId("standard-lesson-row");
    const buttons = screen.getAllByRole("button", { name: "Xóa" });
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0]);
    await waitFor(() => expect(mocks.remove.mock.calls[0]?.[0]).toBe("l1"));
  });
});
