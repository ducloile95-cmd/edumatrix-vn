// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { TEMPLATE_HEADERS } from "@/features/lesson-plans/utils/standardLessonImport";

const mocks = vi.hoisted(() => ({ list: vi.fn(), write: vi.fn(), rows: [] as unknown[] }));
vi.mock("@/features/auth/hooks/useAuth", () => ({ useAuth: () => ({ firebaseUser: { uid: "u" }, userDoc: { role: "admin" } }) }));
vi.mock("@/components/feedback/toastContext", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("@/services/firestore/subjects", () => ({ listSubjects: async () => [{ id: "s", code: "TOAN", name: "Toán", status: "active" }] }));
vi.mock("@/services/firestore/standardLessons", () => ({ listAllStandardLessons: mocks.list, importStandardLessons: mocks.write }));
vi.mock("@/utils/readXlsxSheet", () => ({ readXlsxSheet: async () => mocks.rows }));
import { StandardLessonImportModal } from "@/features/lesson-plans/components/StandardLessonImportModal";

const VALUES: Record<string, unknown> = { "STT bài": 1, "Mã môn": "TOAN", "Tên bài": "Bài 1", "Thời lượng (phút)": 10, "Tên hoạt động": "A", "Phút hoạt động": 10 };
mocks.rows = [TEMPLATE_HEADERS, TEMPLATE_HEADERS.map((header) => VALUES[header] ?? null)];

async function choose() {
  const input = document.querySelector("input[type=file]") as HTMLInputElement;
  await waitFor(() => expect(input.disabled).toBe(false));
  fireEvent.change(input, { target: { files: [new File(["x"], "a.xlsx")] } });
}
const view = () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 600_000 } } });
  client.setQueryData(["standard-lessons", "all"], []);
  render(<QueryClientProvider client={client}><StandardLessonImportModal open onClose={vi.fn()} /></QueryClientProvider>);
};

beforeEach(() => { mocks.list.mockReset().mockResolvedValue([]); mocks.write.mockReset(); });
afterEach(cleanup);

test("checks duplicates against the server when a file is chosen", async () => {
  mocks.list.mockResolvedValue([{ id: "1", title: "Bài 1", subjectId: "s", approvalStatus: "approved" }]);
  view();
  await choose();
  expect(await screen.findByText(/đã có trong thư viện/)).toBeTruthy();
});

test("a failed write clears the preview so it cannot be sent twice", async () => {
  mocks.write.mockRejectedValue(new Error("unavailable"));
  view();
  await choose();
  fireEvent.click(await screen.findByRole("button", { name: "Nhập 1 bài" }));
  await waitFor(() => expect((screen.getByRole("button", { name: "Nhập 0 bài" }) as HTMLButtonElement).disabled).toBe(true));
});
