// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { ComponentProps } from "react";

const mocks = vi.hoisted(() => ({ role: "admin", create: vi.fn(), update: vi.fn(), list: vi.fn(), createPlan: vi.fn(), updatePlan: vi.fn() }));
vi.mock("@/features/auth/hooks/useAuth", () => ({ useAuth: () => ({ firebaseUser: { uid: "u" }, userDoc: { role: mocks.role } }) }));
vi.mock("@/services/firestore/classes", () => ({ listClasses: async () => [{ id: "c", name: "Lớp 1", courseId: "k", subjectIds: ["s"] }] }));
vi.mock("@/services/firestore/sessions", () => ({ listSessionsByClass: async () => [] }));
vi.mock("@/services/firestore/subjects", () => ({ listSubjects: async () => [{ id: "s", name: "Toán" }] }));
vi.mock("@/services/firestore/settings", () => ({ getIntegrationSettings: async () => null }));
vi.mock("@/services/integrations/googleDrive", () => ({ connectGoogleDrive: vi.fn(), driveErrorMessage: vi.fn(), isGoogleDriveConfigured: () => false, isGoogleDriveConnected: () => false, mapDriveMetadata: vi.fn(), openGoogleDrivePicker: vi.fn(), uploadGoogleDriveFile: vi.fn() }));
vi.mock("@/services/firestore/lessonPlans", () => ({ createLessonPlan: mocks.createPlan, updateLessonPlan: mocks.updatePlan, createLessonPlanTemplate: vi.fn(), listLessonPlanTemplates: async () => [] }));
vi.mock("@/services/firestore/standardLessons", () => ({ createStandardLesson: mocks.create, updateStandardLesson: mocks.update, listAllStandardLessons: mocks.list }));
import { LessonPlanForm } from "@/features/lesson-plans/components/LessonPlanForm";

type Props = ComponentProps<typeof LessonPlanForm>;
const content = {
  title: "Bài 1", subjectId: "s", objectives: { knowledge: "", skills: "", attitude: "" }, preparation: { teacher: "", student: "" },
  activities: [{ name: "A", durationMinutes: 10, content: "", expectedOutcome: "" }], homework: "",
};
const standard = { ...content, id: "l1", durationMinutes: 90, programName: "Hệ A", sequenceNumber: 1, approvalStatus: "draft", revision: 1, createdBy: "u" } as unknown as NonNullable<Props["editingStandard"]>;
const view = (props: Props, client = new QueryClient()) => render(<QueryClientProvider client={client}><LessonPlanForm {...props} /></QueryClientProvider>);

beforeEach(() => {
  localStorage.clear();
  mocks.role = "admin";
  Object.values(mocks).forEach((mock) => { if (typeof mock !== "string") mock.mockReset().mockResolvedValue(undefined); });
  mocks.list.mockResolvedValue([]);
});
afterEach(cleanup);

test("admin saves and approves a standard lesson", async () => {
  view({ editingStandard: standard });
  fireEvent.click(await screen.findByRole("button", { name: "Lưu và duyệt" }));
  await waitFor(() => expect(mocks.update).toHaveBeenCalledWith("l1", expect.objectContaining({ programName: "Hệ A", sequenceNumber: 1 }), true));
  expect(mocks.updatePlan).not.toHaveBeenCalled();
});

test("teacher can only save a draft", async () => {
  mocks.role = "teacher";
  view({ editingStandard: standard });
  fireEvent.click(await screen.findByRole("button", { name: "Lưu nháp" }));
  await waitFor(() => expect(mocks.update.mock.calls[0]?.[2]).toBe(false));
  expect(screen.queryByRole("button", { name: "Lưu và duyệt" })).toBeNull();
});

test("a used STT blocks saving", async () => {
  mocks.list.mockResolvedValue([{ ...standard, id: "khac" }]);
  view({ editingStandard: standard });
  fireEvent.click(await screen.findByRole("button", { name: "Lưu và duyệt" }));
  expect(await screen.findByText(/STT này đã có/)).toBeTruthy();
  expect(mocks.update).not.toHaveBeenCalled();
});

test("editing a class plan never writes a standard lesson", async () => {
  view({ editingPlan: { ...content, id: "p1", classId: "c", courseId: "k", sessionId: null, notesAfterTeaching: "", attachmentUrl: null, attachmentLabel: "", publicSummary: "", status: "draft" } as unknown as NonNullable<Props["editingPlan"]> });
  fireEvent.click(await screen.findByRole("button", { name: "Lưu thay đổi" }));
  await waitFor(() => expect(mocks.updatePlan).toHaveBeenCalled());
  expect(mocks.update).not.toHaveBeenCalled();
});

test("checks STT against the server, not a cached list", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 600_000 } } });
  client.setQueryData(["standard-lessons", "all"], []);
  mocks.list.mockResolvedValue([{ ...standard, id: "khac" }]);
  view({ editingStandard: standard }, client);
  fireEvent.click(await screen.findByRole("button", { name: "Lưu và duyệt" }));
  expect(await screen.findByText(/STT này đã có/)).toBeTruthy();
});

test("editing an existing lesson keeps the autosaved draft of a new one", async () => {
  localStorage.setItem("edumatrix.lesson-plan-draft:u:standard:none", "x");
  localStorage.setItem("edumatrix.lesson-plan-draft:u:new:none", "x");
  view({ editingStandard: standard });
  fireEvent.click(await screen.findByRole("button", { name: "Hủy" }));
  expect(localStorage.length).toBe(2);
});
