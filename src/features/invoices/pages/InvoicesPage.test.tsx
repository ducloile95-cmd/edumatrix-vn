// @vitest-environment jsdom

import type { ReactNode } from "react";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import InvoicesPage from "@/features/invoices/pages/InvoicesPage";
import { renderWithQueryClient } from "@/test/renderWithQueryClient";
import { InvoiceBatchPartialError } from "@/services/firestore/invoiceErrors";

const authState = vi.hoisted(() => ({
  value: {
    firebaseUser: { uid: "admin-1" },
    role: "admin",
  },
}));

const serviceMocks = vi.hoisted(() => ({
  createInvoices: vi.fn(),
  getPaymentSettings: vi.fn(),
  listBillingItems: vi.fn(),
  listClasses: vi.fn(),
  listCourses: vi.fn(),
  listInvoices: vi.fn(),
  listPayments: vi.fn(),
  listStudents: vi.fn(),
  listSubjects: vi.fn(),
  listAttendanceByClass: vi.fn(),
  reconcilePayment: vi.fn(),
  getUtilityDeliveryStatus: vi.fn(),
  voidInvoice: vi.fn(),
}));

vi.mock("@/services/integrations/messenger", () => ({
  getUtilityDeliveryStatus: serviceMocks.getUtilityDeliveryStatus,
  retryUtilityDeliveryJob: vi.fn(),
  summarizeUtilityDelivery: () => ({ status: "none", detail: "", retryableJobIds: [] }),
  utilityDeliveryRefetchInterval: () => false,
}));

vi.mock("@/features/auth/hooks/useAuth", () => ({
  useAuth: () => authState.value,
}));

vi.mock("@/components/ui/Modal", () => ({
  Modal: ({ children, open }: { children: ReactNode; open: boolean }) =>
    open ? <div>{children}</div> : null,
}));

vi.mock("@/hooks/useReducedMotion", () => ({
  useReducedMotion: () => false,
}));

vi.mock("recharts", () => ({
  Bar: () => null,
  BarChart: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Legend: () => null,
  ResponsiveContainer: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Tooltip: () => null,
  XAxis: () => null,
  YAxis: () => null,
}));

vi.mock("@/services/firestore/invoices", () => ({
  createInvoices: serviceMocks.createInvoices,
  listInvoices: serviceMocks.listInvoices,
  listPayments: serviceMocks.listPayments,
  reconcilePayment: serviceMocks.reconcilePayment,
  voidInvoice: serviceMocks.voidInvoice,
}));

vi.mock("@/services/firestore/settings", () => ({
  getPaymentSettings: serviceMocks.getPaymentSettings,
}));

vi.mock("@/services/firestore/students", () => ({
  listStudents: serviceMocks.listStudents,
}));

vi.mock("@/services/firestore/classes", () => ({
  listClasses: serviceMocks.listClasses,
}));

vi.mock("@/services/firestore/courses", () => ({
  listCourses: serviceMocks.listCourses,
}));

vi.mock("@/services/firestore/subjects", () => ({
  listSubjects: serviceMocks.listSubjects,
}));

vi.mock("@/services/firestore/billingItems", () => ({
  listBillingItems: serviceMocks.listBillingItems,
}));

vi.mock("@/services/firestore/attendance", () => ({
  listAttendanceByClass: serviceMocks.listAttendanceByClass,
}));

async function openAndFillInvoiceForm() {
  fireEvent.click(
    await screen.findByRole("button", { name: "Tạo hóa đơn" }),
  );
  await screen.findByText("Lớp A1");
  fireEvent.click(screen.getByRole("button", { name: "Chọn lớp học Lớp A1" }));
  fireEvent.click(await screen.findByLabelText(/Nguyễn An/));
  fireEvent.change(screen.getByLabelText(/Hạn thanh toán/), {
    target: { value: "2026-08-15" },
  });
}

describe("InvoicesPage", () => {
  beforeEach(() => {
    authState.value = {
      firebaseUser: { uid: "admin-1" },
      role: "admin",
    };
    serviceMocks.listStudents.mockResolvedValue([
      { id: "student-1", fullName: "Nguyễn An" },
    ]);
    serviceMocks.listInvoices.mockResolvedValue([]);
    serviceMocks.listAttendanceByClass.mockResolvedValue([
      { id: "session-1_student-1", classId: "class-1", sessionId: "session-1", studentId: "student-1", status: "present" },
      { id: "session-2_student-1", classId: "class-1", sessionId: "session-2", studentId: "student-1", status: "late" },
      { id: "session-3_student-1", classId: "class-1", sessionId: "session-3", studentId: "student-1", status: "absent" },
    ]);
    serviceMocks.listPayments.mockResolvedValue([]);
    serviceMocks.listClasses.mockResolvedValue([
      { id: "class-1", name: "Lớp A1", courseId: "course-1", subjectIds: ["subject-1"], studentIds: ["student-1"], status: "active" },
    ]);
    serviceMocks.listCourses.mockResolvedValue([
      {
        id: "course-1",
        name: "English Foundation",
        pricePerSession: 100_000,
        tuitionFee: 1_000_000,
        totalSessions: 10,
      },
    ]);
    serviceMocks.getPaymentSettings.mockResolvedValue({
      bankBin: "970436",
      accountNumber: "123456789",
      accountName: "EDUMATRIX",
    });
    serviceMocks.listSubjects.mockResolvedValue([{ id: "subject-1", name: "English", status: "active" }]);
    serviceMocks.listBillingItems.mockResolvedValue([{
      id: "item-1",
      name: "Giáo trình English Foundation",
      courseId: "course-1",
      subjectId: "subject-1",
      unitPrice: 250_000,
      status: "active",
    }]);
    serviceMocks.createInvoices.mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  test("allows an admin to publish an invoice", async () => {
    renderWithQueryClient(<InvoicesPage />);
    await openAndFillInvoiceForm();

    expect(screen.getAllByText("200.000 đ").length).toBeGreaterThan(0);
    fireEvent.click(
      screen.getByRole("button", { name: "Tạo 1 hóa đơn" }),
    );

    await waitFor(() => {
      expect(serviceMocks.createInvoices).toHaveBeenCalledWith([
        expect.objectContaining({
          studentId: "student-1",
          studentName: "Nguyễn An",
          className: "Lớp A1",
          courseId: "course-1",
          amount: 200_000,
          quantity: 2,
          sourceType: "class",
          sourceId: "class-1",
          actorUid: "admin-1",
          accountNumber: "123456789",
        }),
      ]);
    });
  });

  test("keeps invoice input and reports a service failure", async () => {
    serviceMocks.createInvoices.mockRejectedValueOnce(new Error("offline"));
    renderWithQueryClient(<InvoicesPage />);
    await openAndFillInvoiceForm();

    fireEvent.click(
      screen.getByRole("button", { name: "Tạo 1 hóa đơn" }),
    );

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain(
        "Không thể tạo hóa đơn",
      );
    });
    expect(screen.getByLabelText(/Nguyễn An/)).toHaveProperty("checked", true);
  });

  test("creates a learning-supply invoice for eligible students", async () => {
    renderWithQueryClient(<InvoicesPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Tạo hóa đơn" }));
    fireEvent.click(screen.getByRole("tab", { name: "Đồ dùng học tập" }));
    fireEvent.click(screen.getByRole("button", { name: "Chọn đồ dùng học tập Giáo trình English Foundation" }));
    fireEvent.click(screen.getByLabelText(/Nguyễn An/));
    fireEvent.change(screen.getByLabelText(/Hạn thanh toán/), { target: { value: "2026-08-15" } });

    expect(screen.queryByLabelText(/Số buổi/)).toBeNull();
    expect(screen.getByLabelText(/Đơn giá đồ dùng/)).toHaveProperty("value", "250.000 đ");
    fireEvent.click(screen.getByRole("button", { name: "Tạo 1 hóa đơn" }));

    await waitFor(() => {
      expect(serviceMocks.createInvoices).toHaveBeenCalledWith([
        expect.objectContaining({
          studentId: "student-1",
          courseId: "course-1",
          subjectId: "subject-1",
          billingItemId: "item-1",
          classId: "class-1",
          sourceType: "billing_item",
          amount: 250_000,
        }),
      ]);
    });
  });

  test("does not charge absent or excused attendance", async () => {
    serviceMocks.listAttendanceByClass.mockResolvedValue([
      { id: "session-1_student-1", classId: "class-1", sessionId: "session-1", studentId: "student-1", status: "absent" },
      { id: "session-2_student-1", classId: "class-1", sessionId: "session-2", studentId: "student-1", status: "excused" },
    ]);
    renderWithQueryClient(<InvoicesPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Tạo hóa đơn" }));
    fireEvent.click(await screen.findByRole("button", { name: "Chọn lớp học Lớp A1" }));

    const student = await screen.findByLabelText(/Nguyễn An/);
    expect(student).toHaveProperty("disabled", true);
    const submit = screen.getAllByRole("button", { name: "Tạo hóa đơn" }).find((button) => button.getAttribute("type") === "submit");
    expect(submit).toHaveProperty("disabled", true);
  });

  test("subtracts sessions already included in earlier class invoices", async () => {
    serviceMocks.listInvoices.mockResolvedValue([{
      id: "invoice-old",
      studentId: "student-1",
      sourceType: "class",
      sourceId: "class-1",
      status: "paid",
      quantity: 1,
      amount: 100_000,
      dueAt: { toDate: () => new Date("2026-08-15") },
    }]);
    renderWithQueryClient(<InvoicesPage />);
    await openAndFillInvoiceForm();
    fireEvent.click(screen.getByRole("button", { name: "Tạo 1 hóa đơn" }));

    await waitFor(() => expect(serviceMocks.createInvoices).toHaveBeenCalledWith([
      expect.objectContaining({ studentId: "student-1", amount: 100_000, quantity: 1 }),
    ]));
  });

  test("still counts sessions on a rejected invoice (it remains owed) and passes the billed count", async () => {
    serviceMocks.listInvoices.mockResolvedValue([{
      id: "invoice-rejected", studentId: "student-1", sourceType: "class", sourceId: "class-1", status: "rejected",
      quantity: 1, amount: 100_000, dueAt: { toDate: () => new Date("2026-08-15") },
    }]);
    renderWithQueryClient(<InvoicesPage />);
    await openAndFillInvoiceForm();
    fireEvent.click(screen.getByRole("button", { name: "Tạo 1 hóa đơn" }));

    await waitFor(() => expect(serviceMocks.createInvoices).toHaveBeenCalledWith([
      expect.objectContaining({ studentId: "student-1", quantity: 1, billedSessionsBefore: 1 }),
    ]));
  });

  test("re-billing sessions of a void invoice gets a new invoice id", async () => {
    serviceMocks.listInvoices.mockResolvedValue([{
      id: "invoice-void", studentId: "student-1", sourceType: "class", sourceId: "class-1", status: "void",
      quantity: 2, amount: 200_000, dueAt: { toDate: () => new Date("2026-08-15") },
    }]);
    renderWithQueryClient(<InvoicesPage />);
    await openAndFillInvoiceForm();
    fireEvent.click(screen.getByRole("button", { name: "Tạo 1 hóa đơn" }));

    await waitFor(() => expect(serviceMocks.createInvoices).toHaveBeenCalledWith([
      expect.objectContaining({ studentId: "student-1", quantity: 2, billedSessionsBefore: 0, priorClassInvoiceCount: 1 }),
    ]));
  });

  test("lets an admin void an unpaid invoice after confirming", async () => {
    serviceMocks.voidInvoice.mockResolvedValue(undefined);
    serviceMocks.getUtilityDeliveryStatus.mockResolvedValue({ jobs: [], events: [] });
    serviceMocks.listInvoices.mockResolvedValue([{ id: "invoice-1", invoiceCode: "HP-01", title: "Học phí", studentId: "student-1", amount: 300_000, status: "unpaid", dueAt: { toDate: () => new Date("2030-12-01T00:00:00"), toMillis: () => 0 } }]);
    renderWithQueryClient(<InvoicesPage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Công nợ" }));
    fireEvent.click(await screen.findByRole("button", { name: "Huỷ hóa đơn HP-01" }));
    expect(serviceMocks.voidInvoice).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận huỷ" }));
    await waitFor(() => expect(serviceMocks.voidInvoice).toHaveBeenCalledWith("invoice-1"));
  });

  test("unselects already billed students after a partial failure so a retry cannot bill twice", async () => {
    serviceMocks.createInvoices.mockRejectedValue(new InvoiceBatchPartialError(["student-1"], new Error("network")));
    renderWithQueryClient(<InvoicesPage />);
    await openAndFillInvoiceForm();
    const checkbox = screen.getByLabelText(/Nguyễn An/) as HTMLInputElement;
    expect(checkbox.checked).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Tạo 1 hóa đơn" }));

    expect(await screen.findByText(/Đã tạo 1 hóa đơn/)).toBeTruthy();
    expect((screen.getByLabelText(/Nguyễn An/) as HTMLInputElement).checked).toBe(false);
    expect(serviceMocks.listInvoices.mock.calls.length).toBeGreaterThan(1);
  });

  test("asks the worker for delivery status only on the invoice list, for the listed invoices", async () => {
    serviceMocks.getUtilityDeliveryStatus.mockResolvedValue({ jobs: [], events: [] });
    serviceMocks.listInvoices.mockResolvedValue([{ id: "invoice-1", invoiceCode: "HP-01", title: "Học phí", studentId: "student-1", amount: 300_000, status: "unpaid", dueAt: { toDate: () => new Date("2026-12-01T00:00:00"), toMillis: () => 0 } }]);
    renderWithQueryClient(<InvoicesPage />);
    await screen.findByRole("tab", { name: "Công nợ" });
    await waitFor(() => expect(serviceMocks.listInvoices).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(serviceMocks.getUtilityDeliveryStatus).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("tab", { name: "Công nợ" }));
    await waitFor(() => expect(serviceMocks.getUtilityDeliveryStatus).toHaveBeenCalledWith(["invoice-1"]));
  });

  test("a new confirmation does not show the previous reconcile error", async () => {
    serviceMocks.listInvoices.mockResolvedValue([{ id: "invoice-1", invoiceCode: "HP-01", title: "Học phí", studentId: "student-1", amount: 300_000, status: "pending", dueAt: { toDate: () => new Date("2030-12-01T00:00:00"), toMillis: () => 0 } }]);
    serviceMocks.listPayments.mockResolvedValue([{ id: "payment-1", invoiceId: "invoice-1", studentId: "student-1", amount: 300_000, status: "reported", transactionReference: "TX1", note: "" }]);
    serviceMocks.reconcilePayment.mockRejectedValue(new Error("network"));
    renderWithQueryClient(<InvoicesPage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Đối soát" }));
    fireEvent.click(await screen.findByRole("button", { name: "Xác nhận" }));
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận đã nhận tiền" }));
    await waitFor(() => expect(screen.getAllByText("Không thể đối soát. Kiểm tra kết nối và thử lại.").length).toBeGreaterThan(1));
    fireEvent.click(screen.getByRole("button", { name: "Hủy" }));

    fireEvent.click(screen.getByRole("button", { name: "Từ chối" }));
    expect(screen.queryAllByText("Không thể đối soát. Kiểm tra kết nối và thử lại.")).toHaveLength(0);
  });

  test("tells staff to configure the receiving account before invoicing", async () => {
    serviceMocks.getPaymentSettings.mockResolvedValue(null);
    renderWithQueryClient(<InvoicesPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Tạo hóa đơn" }));
    expect(await screen.findByText(/Admin cần cấu hình tài khoản nhận tiền/)).toBeTruthy();
  });

  test("lets a teacher create invoices but not reconcile payments", async () => {
    authState.value = { firebaseUser: { uid: "teacher-1" }, role: "teacher" };
    renderWithQueryClient(<InvoicesPage />);

    await screen.findByRole("button", { name: "Tạo hóa đơn" });
    expect(screen.queryByRole("tab", { name: "Đối soát" })).toBeNull();
    expect(serviceMocks.getPaymentSettings).toHaveBeenCalledTimes(1);
  });

  test("asks an admin to confirm before verifying a payment", async () => {
    serviceMocks.listInvoices.mockResolvedValue([{ id: "invoice-1", invoiceCode: "HP-01", title: "Học phí", studentId: "student-1", amount: 300_000, status: "pending", dueAt: { toDate: () => new Date("2026-12-01T00:00:00"), toMillis: () => 0 } }]);
    serviceMocks.listPayments.mockResolvedValue([{ id: "payment-1", invoiceId: "invoice-1", studentId: "student-1", amount: 300_000, status: "reported", transactionReference: "TX1", note: "" }]);
    serviceMocks.reconcilePayment.mockResolvedValue(undefined);
    renderWithQueryClient(<InvoicesPage />);

    fireEvent.click(await screen.findByRole("tab", { name: "Đối soát" }));
    fireEvent.click(await screen.findByRole("button", { name: "Xác nhận" }));
    expect(serviceMocks.reconcilePayment).not.toHaveBeenCalled();
    expect(screen.getAllByText(/HP-01/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "Xác nhận đã nhận tiền" }));
    await waitFor(() => expect(serviceMocks.reconcilePayment).toHaveBeenCalledWith(
      expect.objectContaining({ id: "payment-1" }), "verified", "admin-1",
    ));
  });
});
