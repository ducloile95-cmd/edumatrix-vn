// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

const auth = vi.hoisted(() => ({ role: "admin" }));
vi.mock("@/features/auth/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/components/ui/PageHeader", () => ({ PageHeader: ({ actions }: { actions: React.ReactNode }) => <div>{actions}</div> }));
vi.mock("@/features/students/components/StudentForm", () => ({ StudentForm: () => null }));
vi.mock("@/features/students/components/StudentsList", () => ({ StudentsList: () => null }));
vi.mock("@/features/students/components/StudentImportModal", () => ({ StudentImportModal: () => null }));

import StudentsPage from "@/features/students/pages/StudentsPage";

afterEach(cleanup);

test.each([["admin", true], ["teacher", false], ["viewer", false]])("%s sees the import button: %s", (role, visible) => {
  auth.role = role as string;
  render(<StudentsPage />);
  expect(screen.queryByRole("button", { name: "Nhập từ Excel" }) !== null).toBe(visible);
});
