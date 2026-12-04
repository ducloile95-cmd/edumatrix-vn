// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { CurriculumLessonOptions } from "@/features/lesson-plans/components/CurriculumLessonOptions";

afterEach(cleanup);
const lessons = [{ id: "a", title: "Bài 1", programName: "Hệ A", sequenceNumber: 1 }, { id: "b", title: "Bài cũ" }];
const view = (selectedId: string | null) => render(<select><CurriculumLessonOptions lessons={lessons} selectedId={selectedId} /></select>);

test("shows program and STT", () => {
  view("a");
  expect(screen.getAllByRole("option").map((item) => item.textContent)).toEqual(["-- Chọn bài học chuẩn --", "Hệ A · 1 · Bài 1", "Bài cũ"]);
});
test("a linked lesson that is no longer approved stays visible", () => {
  view("paused");
  expect(screen.getByText("Bài đang gắn không còn ở trạng thái đã duyệt")).toBeTruthy();
});
