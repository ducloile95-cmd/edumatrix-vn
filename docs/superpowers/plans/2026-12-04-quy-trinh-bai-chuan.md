# Quy trình bài chuẩn Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bài chuẩn xếp theo Bộ và STT, Admin duyệt luôn, xử lý nhiều bài một lần, xóa và tạm dừng được bài.

**Architecture:** Thêm 3 trường không bắt buộc và trạng thái `paused`. Firestore rules quyết định ai được đổi gì. Mọi lần đổi trạng thái đi qua một hàm ghi theo lô. Trình duyệt lọc và sắp xếp.

**Tech Stack:** React, TypeScript, TanStack Query, react-hook-form, zod, Firestore, vitest.

**Spec:** [2026-12-03-quy-trinh-bai-chuan-design.md](../specs/2026-12-03-quy-trinh-bai-chuan-design.md). Giao diện mẫu: [demo](../../demos/thu-vien-bai-chuan-demo-03-12-2026.html).

## Global Constraints

- Chỉ dùng gói Spark: không Functions, không Storage, không listener thời gian thực.
- Mỗi lần xử lý tối đa 300 bài, trong một `writeBatch`.
- `programName` dài 1–80 ký tự. `sequenceNumber` là số nguyên 1–999. Hai trường đi cùng nhau.
- Bài cũ thiếu trường mới vẫn phải chạy.
- Không thêm thư viện. Chữ trên giao diện là tiếng Việt.
- **Không commit, không triển khai** khi người dùng chưa yêu cầu. Cuối mỗi task chỉ chạy kiểm tra.
- Không đụng `scripts/purge-student-data.mjs` (thay đổi riêng của người dùng).
- Triển khai rules trước, giao diện sau.

## Review Focus

1. Nhập lại đúng file đã nhập: báo trùng và bỏ qua, không báo lỗi STT (Task 3).
2. Tên bộ khác hoa/thường hoặc thừa dấu cách: vẫn là một bộ (Task 2, 3).
3. Bài đang gắn trong khung bị tạm dừng: ô chọn không được trống như chưa gắn (Task 4).
4. Sửa giáo án lớp: không bao giờ ghi sang bài chuẩn (Task 6).
5. Đang duyệt hàng loạt thì một bài bị người khác đổi: cả lô không đổi, báo lỗi, tải lại (Task 1, 5).

## Các file

| File | Việc |
|---|---|
| `firebase/firestore.rules` | Quyền và chuyển trạng thái |
| `src/types/academic.ts` | Trường và trạng thái mới |
| `src/utils/standardLessonOrder.ts` (mới) | Sắp xếp, so khớp tên bộ |
| `src/utils/standardLessonForm.ts` (mới) | Đổi dữ liệu form thành bài chuẩn |
| `src/features/lesson-plans/utils/standardLessonImport.ts` | Đọc cột Bộ giáo án |
| `src/services/firestore/standardLessons.ts` | Tạo, sửa, đổi trạng thái, xóa |
| `src/services/firestore/courseCurricula.ts` | Tìm khóa đang dùng bài |
| `src/features/lesson-plans/**` | Giao diện |

---

## ĐỢT 1: Dữ liệu và quyền

### Task 1: Kiểu dữ liệu, service và Firestore rules

**Files:**
- Modify: `src/types/academic.ts:193-211`, `src/services/firestore/standardLessons.ts`, `firebase/firestore.rules:565,838,1543`, `StandardLessonLibrary.tsx`
- Test: `firebase/tests/curriculum-rules.test.ts`, `src/services/firestore/standardLessons.import.test.ts`, `src/services/firestore/standardLessons.test.ts`

**Interfaces (Produces):**
- `type StandardLessonAction = "submit" | "approve" | "return" | "pause" | "resume" | "reopen" | "archive"`
- `STANDARD_LESSON_ACTIONS: Record<StandardLessonAction, { from: StandardLessonApprovalStatus[]; to: StandardLessonApprovalStatus }>`
- `transitionStandardLessons(lessons: Array<{ id; approvalStatus }>, action): Promise<number>`
- `createStandardLesson(input: StandardLessonInput, createdBy: string, approve = false): Promise<string>`
- `importStandardLessons(lessons: StandardLessonInput[], createdBy: string, approve = false): Promise<number>`
- `updateStandardLesson(id: string, input: StandardLessonInput, approve = false): Promise<void>`
- `deleteStandardLesson(id: string): Promise<void>`

- [ ] **Step 1: Test rules.** Thêm `deleteDoc, updateDoc` vào import `firebase/firestore`, rồi thêm cuối file:

```ts
describe("Standard lesson workflow", () => {
  const seed = (id: string, data: Record<string, unknown>) =>
    env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), "standard_lessons", id), { ...standardLesson, ...data }));
  const db = (uid: string) => env.authenticatedContext(uid).firestore();
  const ref = (uid: string, id = "w") => doc(db(uid), "standard_lessons", id);
  const program = { programName: "TTH - Hệ A", sequenceNumber: 1 };

  test("only an admin creates an approved lesson, and must flag it", async () => {
    const approved = { ...standardLesson, ...program, approvalStatus: "approved" };
    await assertSucceeds(setDoc(ref("admin-1"), { ...approved, createdBy: "admin-1", everApproved: true }));
    await assertFails(setDoc(ref("admin-1", "x"), { ...approved, createdBy: "admin-1" }));
    await assertFails(setDoc(ref("teacher-1", "y"), { ...approved, everApproved: true }));
    await assertFails(setDoc(ref("teacher-1", "z"), { ...standardLesson, everApproved: true }));
  });

  test("rejects bad program fields", async () => {
    for (const bad of [{ programName: "" }, { programName: "x".repeat(81) }, { sequenceNumber: 0 }, { sequenceNumber: 1000 }, { sequenceNumber: 1.5 }, { sequenceNumber: "1" }]) {
      await assertFails(setDoc(ref("teacher-1"), { ...standardLesson, ...program, ...bad }));
    }
    await assertFails(setDoc(ref("teacher-1"), { ...standardLesson, programName: "Chỉ có bộ" }));
  });

  const allowed: Array<[string, string, string]> = [
    ["teacher-1", "draft", "pending"], ["admin-1", "draft", "pending"], ["admin-1", "draft", "approved"],
    ["admin-1", "pending", "approved"], ["admin-1", "pending", "draft"],
    ["admin-1", "approved", "paused"], ["admin-1", "approved", "archived"],
    ["admin-1", "paused", "approved"], ["admin-1", "paused", "draft"], ["admin-1", "paused", "archived"],
  ];
  const statuses = ["draft", "pending", "approved", "paused", "archived"];

  test.each(["teacher-1", "teacher-2", "admin-1"])("transition table for %s", async (uid) => {
    for (const from of statuses) for (const to of statuses) {
      if (from === to) continue;
      const wasApproved = ["approved", "paused", "archived"].includes(from);
      await seed("w", { approvalStatus: from, ...(wasApproved ? { everApproved: true } : {}) });
      const change = updateDoc(ref(uid), {
        approvalStatus: to, updatedAt: Timestamp.now(), ...(wasApproved || to === "approved" ? { everApproved: true } : {}),
      });
      const ok = allowed.some(([who, a, b]) => who === uid && a === from && b === to);
      await (ok ? assertSucceeds(change) : assertFails(change));
    }
  });

  test("legacy approved lesson must be flagged when paused; the old UI can still archive", async () => {
    await seed("w", { approvalStatus: "approved" });
    await assertFails(updateDoc(ref("admin-1"), { approvalStatus: "paused", updatedAt: Timestamp.now() }));
    await assertSucceeds(updateDoc(ref("admin-1"), { approvalStatus: "archived", updatedAt: Timestamp.now() }));
  });

  test("draft edit needs a new revision; only admin approves in the same write", async () => {
    await seed("w", {});
    await assertFails(updateDoc(ref("teacher-1"), { title: "B", updatedAt: Timestamp.now() }));
    await assertFails(updateDoc(ref("teacher-1"), { title: "B", revision: 2, approvalStatus: "approved", everApproved: true, updatedAt: Timestamp.now() }));
    await assertSucceeds(updateDoc(ref("teacher-1"), { title: "B", revision: 2, updatedAt: Timestamp.now() }));
    await assertSucceeds(updateDoc(ref("admin-1"), { title: "C", revision: 3, approvalStatus: "approved", everApproved: true, updatedAt: Timestamp.now() }));
    await assertFails(updateDoc(ref("admin-1"), { title: "D", revision: 4, updatedAt: Timestamp.now() }));
  });

  test("deletes only drafts that were never approved", async () => {
    await seed("w", {});
    await assertFails(deleteDoc(ref("teacher-2")));
    await assertSucceeds(deleteDoc(ref("teacher-1")));
    for (const data of [{ everApproved: true }, { approvalStatus: "pending" }, { approvalStatus: "approved" }, { approvalStatus: "paused" }, { approvalStatus: "archived" }]) {
      await seed("w", data);
      await assertFails(deleteDoc(ref("admin-1")));
    }
    await seed("w", {});
    await assertSucceeds(deleteDoc(ref("admin-1")));
  });

  test("a batch of 300 works, and one bad lesson rejects the whole batch", async () => {
    const database = db("admin-1");
    const ids = Array.from({ length: 300 }, (_, index) => `b${index}`);
    const change = (approvalStatus: string) => {
      const batch = writeBatch(database);
      ids.forEach((id) => batch.update(doc(database, "standard_lessons", id), { approvalStatus, everApproved: true, updatedAt: Timestamp.now() }));
      return batch.commit();
    };
    const create = writeBatch(database);
    ids.forEach((id, index) => create.set(doc(database, "standard_lessons", id), {
      ...standardLesson, createdBy: "admin-1", programName: "A", sequenceNumber: index + 1, approvalStatus: "approved", everApproved: true,
    }));
    await assertSucceeds(create.commit());
    await assertSucceeds(change("paused"));
    await seed("b0", { approvalStatus: "archived", everApproved: true });
    await assertFails(change("approved"));
  }, 60_000);

  test("a batch can mix 8 subjects", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      for (let index = 0; index < 8; index += 1) await setDoc(doc(ctx.firestore(), "subjects", `s${index}`), { name: `S${index}`, code: `s${index}`, status: "active" });
    });
    const database = db("admin-1");
    const batch = writeBatch(database);
    for (let index = 0; index < 8; index += 1) batch.set(doc(database, "standard_lessons", `m${index}`), { ...standardLesson, subjectId: `s${index}`, createdBy: "admin-1" });
    await assertSucceeds(batch.commit());
  });
});
```

- [ ] **Step 2:** `npm run test:rules`. Mong đợi: nhóm mới FAIL, nhóm cũ PASS.

- [ ] **Step 3: Sửa rules.** Trong `validStandardLessonData`: thêm `'programName', 'sequenceNumber', 'everApproved'` vào `hasOnly`; trạng thái thành `['draft', 'pending', 'approved', 'paused', 'archived']`; thêm trước `existsAfter`:

```
        data.keys().hasAny(['programName']) == data.keys().hasAny(['sequenceNumber']) &&
        (!data.keys().hasAny(['programName']) || (data.programName is string && data.programName.size() >= 1 && data.programName.size() <= 80)) &&
        (!data.keys().hasAny(['sequenceNumber']) || (data.sequenceNumber is int && data.sequenceNumber >= 1 && data.sequenceNumber <= 999)) &&
        (!data.keys().hasAny(['everApproved']) || data.everApproved == true) &&
```

Thay hàm chuyển trạng thái:

```
    function validStandardLessonTransition() {
      let from = resource.data.approvalStatus;
      let to = request.resource.data.approvalStatus;
      let wasApproved = resource.data.get('everApproved', false);
      let nowApproved = request.resource.data.get('everApproved', false);
      let statusOnly = request.resource.data.diff(resource.data).affectedKeys().hasOnly(['approvalStatus', 'everApproved', 'updatedAt']);
      let owns = isAdmin() || resource.data.createdBy == request.auth.uid;
      let canEditDraft = from == 'draft' && owns && request.resource.data.revision == resource.data.revision + 1 && (
        (to == 'draft' && nowApproved == wasApproved) || (isAdmin() && to == 'approved' && nowApproved));
      let canSubmit = statusOnly && owns && from == 'draft' && to == 'pending' && nowApproved == wasApproved;
      let canModerate = statusOnly && isAdmin() && (nowApproved || !wasApproved) && (
        (from == 'draft' && to == 'approved' && nowApproved) ||
        (from == 'pending' && to in ['approved', 'draft']) ||
        (from == 'approved' && (to == 'archived' || (to == 'paused' && nowApproved))) ||
        (from == 'paused' && to in ['approved', 'draft', 'archived'] && nowApproved));
      return canEditDraft || canSubmit || canModerate;
    }
```

Thay `allow create` và `allow delete` trong `match /standard_lessons/{lessonId}`:

```
      allow create: if isStaff() && request.resource.data.createdBy == request.auth.uid &&
        request.resource.data.revision == 1 && validStandardLessonData(request.resource.data) && (
          (request.resource.data.approvalStatus == 'draft' && !request.resource.data.keys().hasAny(['everApproved'])) ||
          (isAdmin() && request.resource.data.approvalStatus == 'approved' && request.resource.data.get('everApproved', false)));
      allow delete: if isStaff() && resource.data.approvalStatus == 'draft' && !resource.data.get('everApproved', false) &&
        (isAdmin() || resource.data.createdBy == request.auth.uid);
```

- [ ] **Step 4:** `npm run test:rules`. Mong đợi PASS. Nếu test 300 bài hoặc 8 môn vượt giới hạn rules: dừng và báo người dùng số đo thật.

- [ ] **Step 5: Test service.** Trong `standardLessons.import.test.ts`: thêm `deleteDoc: vi.fn(), deleteField: vi.fn()` vào mock; thêm `batchUpdate` vào `vi.hoisted` và vào `writeBatch` (`update: batchUpdate`); `batchUpdate.mockReset()` trong `beforeEach`; import `transitionStandardLessons`. Thêm:

```ts
test("admin import writes approved lessons directly", async () => {
  await importStandardLessons([input], "admin-1", true);
  expect(batchSet.mock.calls[0][1]).toMatchObject({ approvalStatus: "approved", everApproved: true });
});

describe("transitionStandardLessons", () => {
  const draft = { id: "a", approvalStatus: "draft" as const };
  test("writes one batch and skips ineligible lessons", async () => {
    expect(await transitionStandardLessons([draft, { id: "b", approvalStatus: "archived" }], "approve")).toBe(1);
    expect(batchCommit).toHaveBeenCalledTimes(1);
    expect(batchUpdate.mock.calls.map((call) => call[1])).toEqual([{ approvalStatus: "approved", everApproved: true, updatedAt: "ts" }]);
  });
  test("submit does not mark the lesson as approved", async () => {
    await transitionStandardLessons([draft], "submit");
    expect(batchUpdate.mock.calls[0][1]).toEqual({ approvalStatus: "pending", updatedAt: "ts" });
  });
  test("refuses more than 300", async () => {
    await expect(transitionStandardLessons(Array.from({ length: 301 }, () => draft), "submit")).rejects.toThrow("TOO_MANY_LESSONS");
    expect(batchCommit).not.toHaveBeenCalled();
  });
});
```

Trong `standardLessons.test.ts` thêm `deleteDoc: vi.fn(), deleteField: vi.fn(), writeBatch: vi.fn()` vào mock.

- [ ] **Step 6:** `npx vitest run src/services/firestore/standardLessons`. Mong đợi FAIL.

- [ ] **Step 7: Kiểu dữ liệu:**

```ts
export type StandardLessonApprovalStatus = "draft" | "pending" | "approved" | "paused" | "archived";
// them vao StandardLessonDoc:
  programName?: string;
  sequenceNumber?: number;
  /** Tung duoc duyet: khong bao gio xoa duoc nua. */
  everApproved?: true;
// thay StandardLessonInput:
export type StandardLessonInput = Omit<StandardLessonDoc, "approvalStatus" | "everApproved" | "revision" | "createdBy" | "createdAt" | "updatedAt">;
```

- [ ] **Step 8: Service.** Thay `createStandardLesson`, `importStandardLessons`, `updateStandardLesson`, `transitionStandardLesson` và 4 hàm submit/approve/return/archive. Import thêm `deleteDoc, deleteField`; bỏ `Timestamp`.

```ts
const initialStatus = (approve: boolean) => (approve ? { approvalStatus: "approved", everApproved: true } : { approvalStatus: "draft" });

function newLesson(input: StandardLessonInput, createdBy: string, approve: boolean) {
  return { ...input, ...initialStatus(approve), revision: 1, createdBy, createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
}

export async function createStandardLesson(input: StandardLessonInput, createdBy: string, approve = false): Promise<string> {
  return (await addDoc(collection(db, COLLECTIONS.STANDARD_LESSONS), newLesson(input, createdBy, approve))).id;
}

/** 1 batch duy nhat (<= 300 bai < gioi han 500 thao tac): nhap ca file hoac khong nhap gi. */
export async function importStandardLessons(lessons: StandardLessonInput[], createdBy: string, approve = false): Promise<number> {
  if (lessons.length === 0) return 0;
  if (lessons.length > MAX_IMPORT_LESSONS) throw new Error("IMPORT_TOO_MANY_LESSONS");
  const batch = writeBatch(db);
  lessons.forEach((lesson) => batch.set(doc(collection(db, COLLECTIONS.STANDARD_LESSONS)), newLesson(lesson, createdBy, approve)));
  await batch.commit();
  return lessons.length;
}

export async function updateStandardLesson(id: string, input: StandardLessonInput, approve = false): Promise<void> {
  const lessonRef = doc(db, COLLECTIONS.STANDARD_LESSONS, id);
  await runTransaction(db, async (transaction) => {
    const lessonSnap = await transaction.get(lessonRef);
    if (!lessonSnap.exists()) throw new Error("STANDARD_LESSON_NOT_FOUND");
    const lesson = lessonSnap.data() as StandardLessonDoc;
    if (lesson.approvalStatus !== "draft") throw new Error("STANDARD_LESSON_NOT_EDITABLE");
    transaction.update(lessonRef, {
      ...input,
      programName: input.programName ?? deleteField(),
      sequenceNumber: input.sequenceNumber ?? deleteField(),
      ...(approve ? initialStatus(true) : {}),
      revision: lesson.revision + 1,
      updatedAt: serverTimestamp(),
    });
  });
}

export type StandardLessonAction = "submit" | "approve" | "return" | "pause" | "resume" | "reopen" | "archive";
export const STANDARD_LESSON_ACTIONS: Record<StandardLessonAction, { from: StandardLessonApprovalStatus[]; to: StandardLessonApprovalStatus }> = {
  submit: { from: ["draft"], to: "pending" },
  approve: { from: ["draft", "pending"], to: "approved" },
  return: { from: ["pending"], to: "draft" },
  pause: { from: ["approved"], to: "paused" },
  resume: { from: ["paused"], to: "approved" },
  reopen: { from: ["paused"], to: "draft" },
  archive: { from: ["approved", "paused"], to: "archived" },
};

/** Batch khong doc lai du lieu; rules tu choi ca lo neu co bai vua bi nguoi khac doi. */
export async function transitionStandardLessons(
  lessons: Array<{ id: string; approvalStatus: StandardLessonApprovalStatus }>,
  action: StandardLessonAction,
): Promise<number> {
  const { from, to } = STANDARD_LESSON_ACTIONS[action];
  const eligible = lessons.filter((lesson) => from.includes(lesson.approvalStatus));
  if (eligible.length > MAX_IMPORT_LESSONS) throw new Error("TOO_MANY_LESSONS");
  if (eligible.length === 0) return 0;
  const batch = writeBatch(db);
  eligible.forEach((lesson) => batch.update(doc(db, COLLECTIONS.STANDARD_LESSONS, lesson.id), {
    approvalStatus: to,
    ...(action === "submit" || action === "return" ? {} : { everApproved: true }),
    updatedAt: serverTimestamp(),
  }));
  await batch.commit();
  return eligible.length;
}

export async function deleteStandardLesson(id: string): Promise<void> {
  await deleteDoc(doc(db, COLLECTIONS.STANDARD_LESSONS, id));
}
```

- [ ] **Step 9: Giữ thư viện hiện tại chạy được** (thay hẳn ở Task 5). Trong `StandardLessonLibrary.tsx`, bỏ import 4 hàm cũ, import `transitionStandardLessons` và thêm trên component:

```ts
type Lesson = StandardLessonDoc & { id: string };
const submitStandardLessonForApproval = (lesson: Lesson) => transitionStandardLessons([lesson], "submit");
const approveStandardLesson = (lesson: Lesson) => transitionStandardLessons([lesson], "approve");
const returnStandardLesson = (lesson: Lesson) => transitionStandardLessons([lesson], "return");
const archiveStandardLesson = (lesson: Lesson) => transitionStandardLessons([lesson], "archive");
```

Đổi 4 chỗ `.mutate(lesson.id)` thành `.mutate(lesson)`.

- [ ] **Step 10:** `npx vitest run src/services/firestore`, `npm run typecheck`, `npm run lint`. Mong đợi PASS.

---

## ĐỢT 2: Sắp xếp và nhập Excel

### Task 2: Sắp xếp

**Files:** Create `src/utils/standardLessonOrder.ts`, `src/utils/standardLessonOrder.test.ts`

**Interfaces (Produces):**
- `programKey(name?: string): string` (rỗng nếu không có bộ)
- `compareStandardLessons(subjectName: (id: string) => string): (a, b) => number`
- `hasSequenceConflict(lessons, candidate, ignoreId?): boolean`

- [ ] **Step 1: Test:**

```ts
import { describe, expect, test } from "vitest";
import { compareStandardLessons, hasSequenceConflict, programKey } from "@/utils/standardLessonOrder";

const lesson = (title: string, programName?: string, sequenceNumber?: number, subjectId = "s") => ({ title, subjectId, programName, sequenceNumber });
const titles = (list: ReturnType<typeof lesson>[]) => [...list].sort(compareStandardLessons((id) => id)).map((item) => item.title);

describe("compareStandardLessons", () => {
  test("orders 1, 2, 10 inside A, then B, then lessons without a program", () => {
    expect(titles([lesson("cũ"), lesson("B1", "Hệ B", 1), lesson("A10", "Hệ A", 10), lesson("A2", "Hệ A", 2), lesson("A1", "Hệ A", 1)]))
      .toEqual(["A1", "A2", "A10", "B1", "cũ"]);
  });
  test("subject comes first; titles compare numbers naturally", () => {
    expect(titles([lesson("Bài 10"), lesson("Bài 2"), lesson("Z", undefined, undefined, "a")])).toEqual(["Z", "Bài 2", "Bài 10"]);
  });
  test("case and extra spaces do not split a program", () => {
    expect(programKey(" TTH -  Hệ A ")).toBe(programKey("tth - hệ a"));
    expect(titles([lesson("2", "hệ a", 2), lesson("3", "Hệ A", 3), lesson("1", "HỆ  A", 1)])).toEqual(["1", "2", "3"]);
  });
});

test("hasSequenceConflict ignores archived lessons and the lesson itself", () => {
  const existing = [
    { ...lesson("x", "Hệ A", 1), id: "1", approvalStatus: "draft" as const },
    { ...lesson("y", "Hệ A", 2), id: "2", approvalStatus: "archived" as const },
  ];
  expect(hasSequenceConflict(existing, lesson("n", "hệ a", 1))).toBe(true);
  expect(hasSequenceConflict(existing, lesson("n", "hệ a", 1), "1")).toBe(false);
  expect(hasSequenceConflict(existing, lesson("n", "Hệ A", 2))).toBe(false);
  expect(hasSequenceConflict(existing, lesson("n", "Hệ A", 1, "khác"))).toBe(false);
});
```

- [ ] **Step 2:** `npx vitest run src/utils/standardLessonOrder.test.ts`. Mong đợi FAIL.

- [ ] **Step 3: Viết file:**

```ts
import type { StandardLessonDoc } from "@/types/academic";

type Ordered = Pick<StandardLessonDoc, "title" | "subjectId" | "programName" | "sequenceNumber">;
const compareText = (a: string, b: string) => a.localeCompare(b, "vi", { numeric: true });

export function programKey(name?: string): string {
  return (name ?? "").normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
}

/** Mon -> bo (khong bo dung sau) -> STT (khong STT dung sau) -> ten. */
export function compareStandardLessons(subjectName: (id: string) => string) {
  return (a: Ordered, b: Ordered): number => {
    const programA = programKey(a.programName);
    const programB = programKey(b.programName);
    return compareText(subjectName(a.subjectId), subjectName(b.subjectId))
      || Number(!programA) - Number(!programB)
      || compareText(programA, programB)
      || (a.sequenceNumber ?? 1000) - (b.sequenceNumber ?? 1000)
      || compareText(a.title, b.title);
  };
}

export function hasSequenceConflict(
  lessons: Array<Pick<StandardLessonDoc, "subjectId" | "programName" | "sequenceNumber" | "approvalStatus"> & { id: string }>,
  candidate: Pick<StandardLessonDoc, "subjectId" | "programName" | "sequenceNumber">,
  ignoreId?: string,
): boolean {
  return !!candidate.programName && lessons.some((lesson) => lesson.id !== ignoreId && lesson.approvalStatus !== "archived"
    && lesson.subjectId === candidate.subjectId && lesson.sequenceNumber === candidate.sequenceNumber
    && programKey(lesson.programName) === programKey(candidate.programName));
}
```

- [ ] **Step 4:** Chạy lại. Mong đợi PASS.

### Task 3: Đọc Excel có cột Bộ giáo án

**Files:**
- Modify: `standardLessonImport.ts`, `scripts/build-standard-lesson-template.mjs`, `public/templates/mau-bai-chuan.xlsx` (script tạo), 4 file trong `outputs/giao-an-tien-tieu-hoc/`
- Test: `standardLessonImport.test.ts`

**Interfaces:** `existing` nhận thêm `programName?`, `sequenceNumber?`, `approvalStatus?`. `lessons` trả về đã xếp thứ tự.

- [ ] **Step 1: Test** (thêm vào `describe` có sẵn):

```ts
  test("stores program and sequence, sorted, with the same STT allowed in two programs", () => {
    const named = (program: string, no: number, title: string) => lessonRow({ "Bộ giáo án": program, "STT bài": no, "Tên bài": title });
    const result = parseStandardLessonRows([TEMPLATE_HEADERS, named("Hệ B", 1, "B1"), named("Hệ A", 10, "A10"), named("Hệ A", 2, "A2")], subjects, []);
    expect(result.errors).toEqual([]);
    expect(result.lessons.map((item) => [item.input.title, item.input.programName, item.input.sequenceNumber]))
      .toEqual([["A2", "Hệ A", 2], ["A10", "Hệ A", 10], ["B1", "Hệ B", 1]]);
  });

  test("rejects a repeated STT even when the program name differs only by case", () => {
    const result = parseStandardLessonRows([TEMPLATE_HEADERS, lessonRow({ "Bộ giáo án": "Hệ A" }),
      lessonRow({ "Bộ giáo án": "Hệ A", "STT bài": 2, "Tên bài": "Hai" }), lessonRow({ "Bộ giáo án": "hệ  a", "Tên bài": "Khác" })], subjects, []);
    expect(result.errors.map((error) => error.row)).toEqual([4]);
  });

  test("a blank program on fill-down rows stays in the same lesson", () => {
    const result = parseStandardLessonRows([TEMPLATE_HEADERS, lessonRow({ "Bộ giáo án": "Hệ A" }),
      row({ "STT bài": 1, "Tên hoạt động": "Bài mới", "Phút hoạt động": 50 })], subjects, []);
    expect(result.lessons).toHaveLength(1);
    expect(result.lessons[0].input.activities).toHaveLength(2);
  });

  test("STT must be 1-999 only when a program is given", () => {
    const parse = (program: SheetCell, no: SheetCell) => parseStandardLessonRows([TEMPLATE_HEADERS, lessonRow({ "Bộ giáo án": program, "STT bài": no })], subjects, []);
    expect(parse("Hệ A", 0).errors).toHaveLength(1);
    expect(parse("Hệ A", "1a").errors).toHaveLength(1);
    expect(parse("x".repeat(81), 1).errors).toHaveLength(1);
    expect(parse(null, "1a").lessons[0].input).not.toHaveProperty("sequenceNumber");
  });

  test("re-importing is a duplicate; a new title on a used STT is an error; an archived STT is free", () => {
    const existing = { title: "Phân số", subjectId: "toan", programName: "Hệ A", sequenceNumber: 1 };
    const parse = (title: string, approvalStatus: "approved" | "archived") =>
      parseStandardLessonRows([TEMPLATE_HEADERS, lessonRow({ "Bộ giáo án": "Hệ A", "Tên bài": title })], subjects, [{ ...existing, approvalStatus }]);
    expect(parse("Phân số", "approved")).toMatchObject({ errors: [], duplicates: [{ row: 2 }] });
    expect(parse("Tên mới", "approved").errors).toHaveLength(1);
    expect(parse("Tên mới", "archived").lessons).toHaveLength(1);
  });

  test("a file without the program column still works", () => {
    const drop = (cells: SheetCell[]) => cells.filter((_, index) => TEMPLATE_HEADERS[index] !== "Bộ giáo án");
    expect(parseStandardLessonRows([drop(TEMPLATE_HEADERS), drop(lessonRow())], subjects, []).lessons).toHaveLength(1);
  });
```

- [ ] **Step 2:** `npx vitest run src/features/lesson-plans/utils`. Mong đợi FAIL.

- [ ] **Step 3: Sửa parser.**

a) Import `compareStandardLessons, hasSequenceConflict, programKey`. Trong `COLUMNS`, sau `subjectCode`, thêm `programName: "Bộ giáo án",`. Không thêm vào `REQUIRED`.

b) Kiểu tham số:

```ts
existing: Array<Pick<StandardLessonDoc, "title" | "subjectId" | "programName" | "sequenceNumber"> & { approvalStatus?: StandardLessonDoc["approvalStatus"] }>,
```

c) Thêm `subjectKey: string; program: string;` vào `LessonGroup`. Thay khối `if (lessonNo && ...) {...}`:

```ts
    const subjectKey = normalize(text(cellOf(cells, "subjectCode")));
    const program = text(cellOf(cells, "programName")).normalize("NFC").replace(/\s+/g, " ");
    // Dong keo xuong: cung STT, mon va bo trong hoac giong -> van la bai dang xet.
    const sameLesson = current !== null && lessonNo === current.lessonNo && (!subjectKey || subjectKey === current.subjectKey)
      && (!program || programKey(program) === programKey(current.program));
    if (lessonNo && !sameLesson) {
      current = { row: rowNumber, lessonNo, subjectKey, program, cells, activities: [], errors: [] };
      const numberKey = `${subjectKey}::${programKey(program)}::${integer(lessonNo) ?? lessonNo}`;
      if (seenLessonNos.has(numberKey)) current.errors.push({ row: rowNumber, message: `Dòng ${rowNumber}: STT bài "${lessonNo}" bị trùng` });
      seenLessonNos.add(numberKey);
      groups.push(current);
    }
```

d) Trước `for (const group of groups)`:

```ts
  const existingForSequence = existing.map((lesson, index) => ({ ...lesson, id: String(index), approvalStatus: lesson.approvalStatus ?? ("draft" as const) }));
```

e) Sau `const errors = [...group.errors];`:

```ts
    const { program } = group;
    const sequenceNumber = integer(group.lessonNo);
    if (program.length > 80) errors.push({ row, message: `Dòng ${row}: bộ giáo án tối đa 80 ký tự` });
    if (program && (sequenceNumber === null || sequenceNumber < 1 || sequenceNumber > 999)) {
      errors.push({ row, message: `Dòng ${row}: STT bài phải là số nguyên từ 1 đến 999` });
    }
```

f) Ngay sau `seenKeys.add(key);`:

```ts
    const programFields = program && sequenceNumber !== null ? { programName: program, sequenceNumber } : {};
    if (hasSequenceConflict(existingForSequence, { subjectId, ...programFields })) {
      result.errors.push({ row, message: `Dòng ${row}: STT ${sequenceNumber} của bộ "${program}" đã có trong thư viện` });
      continue;
    }
```

Thêm `...programFields,` sau `subjectId,` trong `input`.

g) Trước `return result;` cuối hàm:

```ts
  const codeById = new Map(subjects.map((subject) => [subject.id, subject.code]));
  const compare = compareStandardLessons((id) => codeById.get(id) ?? id);
  result.lessons.sort((a, b) => compare(a.input, b.input));
```

- [ ] **Step 4: File mẫu.** Trong `build-standard-lesson-template.mjs`: thêm `"Bộ giáo án"` sau `"Mã môn"`; thêm `"Toán - Hệ A"` sau `"TOAN"`; thêm một `null` vào đầu 2 dòng hoạt động. Chạy `node scripts/build-standard-lesson-template.mjs`.

- [ ] **Step 5:** `npx vitest run src/features/lesson-plans/utils`. Mong đợi PASS; không sửa test cũ.

- [ ] **Step 6: Thêm cột vào 4 file A/B.** Lưu script sau ở scratchpad thành `add-program.mjs`, chạy `node add-program.mjs <đường dẫn outputs/giao-an-tien-tieu-hoc> <thư mục sao lưu trong scratchpad>`. Script sao lưu trước khi ghi và dừng nếu cấu trúc file khác dự kiến.

```js
import fs from "node:fs"; import path from "node:path"; import assert from "node:assert"; import { createRequire } from "node:module";
const root = path.resolve(process.argv[2]), backup = path.resolve(process.argv[3]);
const { unzipSync, zipSync, strToU8, strFromU8 } = createRequire(path.join(root, "../../package.json"))("fflate");
fs.mkdirSync(backup, { recursive: true });
const done = [];
for (const name of fs.readdirSync(root, { recursive: true }).filter((item) => /(^|[\\/])giao-an-TTH-he-[AB]-buoi-.*\.xlsx$/.test(item))) {
  const file = path.join(root, name), bytes = fs.readFileSync(file), zip = unzipSync(bytes);
  let xml = strFromU8(zip["xl/worksheets/sheet1.xml"]);
  assert(xml.includes('t="inlineStr"') && !xml.includes("Bộ giáo án"), `Cấu trúc khác dự kiến: ${name}`);
  fs.writeFileSync(path.join(backup, path.basename(name)), bytes);
  const label = `TTH - Hệ ${/he-([AB])/.exec(name)[1]}`;
  xml = xml.replace(/<c r="([C-N])(\d+)"/g, (_, column, row) => `<c r="${String.fromCharCode(column.charCodeAt(0) + 1)}${row}"`);
  xml = xml.replace(/<c r="B(\d+)"[^>]*>.*?<\/c>/gs, (cell, row) => `${cell}<c r="C${row}" s="${row === "1" ? 2 : 1}" t="inlineStr"><is><t>${row === "1" ? "Bộ giáo án" : label}</t></is></c>`);
  const widths = [...xml.matchAll(/<col [^>]*width="([\d.]+)"[^>]*\/>/g)].map((match) => match[1]);
  widths.splice(2, 0, "18");
  xml = xml.replace(/<cols>.*?<\/cols>/s, `<cols>${widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join("")}</cols>`);
  assert(Buffer.byteLength(xml) < 524288, `Vượt 512 KB: ${name}`);
  zip["xl/worksheets/sheet1.xml"] = strToU8(xml);
  fs.writeFileSync(file, zipSync(zip)); done.push(name);
}
assert.equal(done.length, 4); console.log(done);
```

- [ ] **Step 7: Kiểm tra 4 file** bằng test tạm `src/tmp-tth.test.ts`:

```ts
import fs from "node:fs"; import path from "node:path";
import { expect, test } from "vitest";
import readXlsxFile from "read-excel-file/node";
import { parseStandardLessonRows, type SheetCell } from "@/features/lesson-plans/utils/standardLessonImport";
test("192 lessons", async () => {
  const root = path.resolve("outputs/giao-an-tien-tieu-hoc");
  const files = fs.readdirSync(root, { recursive: true }).map(String).filter((item) => /giao-an-TTH-he-[AB]-buoi-.*\.xlsx$/.test(item));
  const keys: string[] = [];
  for (const file of files) {
    const sheets = await readXlsxFile(path.join(root, file));
    const result = parseStandardLessonRows(sheets[0].data as SheetCell[][], [{ id: "tth", code: "TTH0001", status: "active" }], []);
    expect(result).toMatchObject({ errors: [], warnings: [], duplicates: [] });
    keys.push(...result.lessons.map((item) => `${item.input.programName}/${item.input.sequenceNumber}`));
  }
  expect(new Set(keys).size).toBe(192);
});
```

`npx vitest run src/tmp-tth.test.ts`: mong đợi PASS. Xóa file tạm.

### Task 4: Hộp thoại nhập và ô chọn bài trong khung

**Files:** Modify `StandardLessonImportModal.tsx`, `CourseCurriculumWorkspace.tsx`; Create `src/features/lesson-plans/components/CurriculumLessonOptions.tsx`, `CurriculumLessonOptions.test.tsx`

**Interfaces (Produces):** `CurriculumLessonOptions({ lessons, selectedId })`: các `<option>` cho ô chọn bài chuẩn.

- [ ] **Step 1: Hộp thoại nhập.** Đổi `const { firebaseUser } = useAuth()` thành `const { firebaseUser, userDoc } = useAuth()`, thêm:

```tsx
  const isAdmin = userDoc?.role === "admin";
  const [approveNow, setApproveNow] = useState(true);
  const approve = isAdmin && approveNow;
```

`queryKey` của `existing` thành `["standard-lessons", "all"]`. `mutationFn` thành:

```tsx
    mutationFn: () => importStandardLessons((result?.lessons ?? []).map((lesson) => lesson.input), firebaseUser?.uid ?? "", approve),
```

Mô tả thông báo:

```tsx
description: approve ? "Các bài đã được duyệt, dùng được ngay." : "Các bài ở trạng thái nháp. Gửi duyệt để dùng trong khung chương trình.",
```

Bảng xem trước: sau cột "Môn" thêm `<th className="px-3 py-2">Bộ</th><th className="px-3 py-2">STT</th>` và `<td className="px-3 py-1.5">{lesson.input.programName ?? "—"}</td><td className="px-3 py-1.5">{lesson.input.sequenceNumber ?? "—"}</td>`. Trước hàng nút cuối:

```tsx
        {isAdmin && lessonCount > 0 && (
          <fieldset className="grid gap-2 sm:grid-cols-2">
            <legend className="mb-1 text-sm font-semibold text-neutral-700">Sau khi nhập</legend>
            {[
              { value: true, label: "Duyệt luôn", hint: "Dùng được ngay, không cần gửi duyệt." },
              { value: false, label: "Lưu nháp", hint: "Xem lại rồi duyệt sau." },
            ].map((option) => (
              <label key={option.label} className="flex min-h-touch cursor-pointer items-start gap-2 rounded-input border border-neutral-300 p-3 text-sm has-[:checked]:border-primary-500 has-[:checked]:bg-primary-50">
                <input type="radio" name="import-status" className="mt-0.5" checked={approveNow === option.value} onChange={() => setApproveNow(option.value)} />
                <span><strong>{option.label}</strong><span className="block text-xs text-neutral-500">{option.hint}</span></span>
              </label>
            ))}
          </fieldset>
        )}
```

- [ ] **Step 2: Test ô chọn bài** (`CurriculumLessonOptions.test.tsx`):

```tsx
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
```

- [ ] **Step 3: Viết `CurriculumLessonOptions.tsx`:**

```tsx
import type { StandardLessonDoc } from "@/types/academic";

interface CurriculumLessonOptionsProps {
  lessons: Array<Pick<StandardLessonDoc, "title" | "programName" | "sequenceNumber"> & { id: string }>;
  selectedId: string | null;
}

export function CurriculumLessonOptions({ lessons, selectedId }: CurriculumLessonOptionsProps) {
  return (
    <>
      <option value="">-- Chọn bài học chuẩn --</option>
      {selectedId && !lessons.some((lesson) => lesson.id === selectedId) && (
        <option value={selectedId}>Bài đang gắn không còn ở trạng thái đã duyệt</option>
      )}
      {lessons.map((lesson) => (
        <option key={lesson.id} value={lesson.id}>{`${lesson.programName ? `${lesson.programName} · ${lesson.sequenceNumber} · ` : ""}${lesson.title}`}</option>
      ))}
    </>
  );
}
```

- [ ] **Step 4: `CourseCurriculumWorkspace`.** Thay toàn bộ nội dung trong `<select>` bài chuẩn bằng:

```tsx
            <CurriculumLessonOptions
              selectedId={item.standardLessonId}
              lessons={standardLessons.filter((sl) => !selectedCourse?.subjectIds || selectedCourse.subjectIds.includes(sl.subjectId))}
            />
```

Khóa truy vấn bài chuẩn thành `["standard-lessons", "approved"]` (để duyệt xong danh sách tự làm mới). Sau truy vấn đó:

```tsx
  const { data: lessonSubjects = [] } = useQuery({ queryKey: ["subjects"], queryFn: listSubjects });
  const orderedLessons = useMemo(() => {
    const names = new Map(lessonSubjects.map((subject) => [subject.id, subject.name]));
    return [...standardLessons].sort(compareStandardLessons((id) => names.get(id) ?? id));
  }, [standardLessons, lessonSubjects]);
```

Import `useMemo`, `listSubjects` (`@/services/firestore/subjects`), `compareStandardLessons`, `CurriculumLessonOptions`. Truyền `standardLessons={orderedLessons}`.

- [ ] **Step 5:** `npx vitest run src/features/lesson-plans`, `npm run typecheck`, `npm run lint`. Mong đợi PASS.

---

## ĐỢT 3: Thư viện, hàng loạt, form

### Task 5: Thư viện theo dòng

**Files:** Modify `StandardLessonLibrary.tsx` (thay toàn bộ); Create `StandardLessonLibrary.test.tsx`

**Interfaces:** Dùng kết quả của Task 1, 2. Props không đổi.

- [ ] **Step 1: Test:**

```tsx
// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ role: "admin", lessons: [] as unknown[], list: vi.fn(), transition: vi.fn(), toast: vi.fn() }));
vi.mock("@/features/auth/hooks/useAuth", () => ({ useAuth: () => ({ firebaseUser: { uid: "t1" }, userDoc: { role: mocks.role } }) }));
vi.mock("@/components/feedback/toastContext", () => ({ useToast: () => ({ showToast: mocks.toast }) }));
vi.mock("@/features/lesson-plans/components/StandardLessonImportModal", () => ({ StandardLessonImportModal: () => null }));
vi.mock("@/services/firestore/subjects", () => ({ listSubjects: async () => [{ id: "s", name: "Toán" }] }));
vi.mock("@/services/firestore/standardLessons", () => ({
  listAllStandardLessons: mocks.list,
  transitionStandardLessons: mocks.transition,
  STANDARD_LESSON_ACTIONS: {
    submit: { from: ["draft"], to: "pending" }, approve: { from: ["draft", "pending"], to: "approved" }, return: { from: ["pending"], to: "draft" },
    pause: { from: ["approved"], to: "paused" }, resume: { from: ["paused"], to: "approved" }, reopen: { from: ["paused"], to: "draft" },
    archive: { from: ["approved", "paused"], to: "archived" },
  },
}));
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
});
```

- [ ] **Step 2:** `npx vitest run src/features/lesson-plans/components/StandardLessonLibrary.test.tsx`. Mong đợi FAIL.

- [ ] **Step 3: Thay toàn bộ `StandardLessonLibrary.tsx`:**

```tsx
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileUp, Plus } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { DataListPanel } from "@/components/ui/dataListLayout";
import { FilterField, FilterSelect, FilterToolbar } from "@/components/ui/FilterToolbar";
import { SearchInput } from "@/components/ui/SearchInput";
import { ErrorState } from "@/components/feedback/ErrorState";
import { useConfirm } from "@/components/feedback/confirmContext";
import { useToast } from "@/components/feedback/toastContext";
import { StandardLessonImportModal } from "@/features/lesson-plans/components/StandardLessonImportModal";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { listSubjects } from "@/services/firestore/subjects";
import { listAllStandardLessons, STANDARD_LESSON_ACTIONS, transitionStandardLessons, type StandardLessonAction } from "@/services/firestore/standardLessons";
import { MAX_IMPORT_LESSONS } from "@/constants/standardLessonImport";
import { compareStandardLessons, programKey } from "@/utils/standardLessonOrder";
import type { StandardLessonApprovalStatus, StandardLessonDoc } from "@/types/academic";

type Lesson = StandardLessonDoc & { id: string };

interface StandardLessonLibraryProps {
  onEdit: (lesson: Lesson) => void;
  onCreateNew: () => void;
}

const STATUS: Record<StandardLessonApprovalStatus, { label: string; className: string }> = {
  draft: { label: "Bản nháp", className: "bg-neutral-100 text-neutral-600" },
  pending: { label: "Chờ duyệt", className: "bg-warning-50 text-warning-800" },
  approved: { label: "Đã duyệt", className: "bg-success-50 text-success-700" },
  paused: { label: "Tạm dừng", className: "bg-warning-50 text-warning-800" },
  archived: { label: "Đã lưu trữ", className: "bg-danger-50 text-danger-700" },
};

const ACTION_LABEL: Record<StandardLessonAction, string> = {
  submit: "Gửi duyệt", approve: "Duyệt", return: "Trả về nháp", pause: "Tạm dừng", resume: "Mở lại", reopen: "Đưa về nháp", archive: "Lưu trữ",
};

export function StandardLessonLibrary({ onEdit, onCreateNew }: StandardLessonLibraryProps) {
  const { showToast } = useToast();
  const confirm = useConfirm();
  const { firebaseUser, userDoc } = useAuth();
  const isAdmin = userDoc?.role === "admin";
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [program, setProgram] = useState("");
  const [status, setStatus] = useState("");
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [importOpen, setImportOpen] = useState(false);

  const subjectsQuery = useQuery({ queryKey: ["subjects"], queryFn: listSubjects });
  const lessonsQuery = useQuery({ queryKey: ["standard-lessons", "all"], queryFn: () => listAllStandardLessons() });
  const subjectNames = useMemo(() => new Map((subjectsQuery.data ?? []).map((subject) => [subject.id, subject.name])), [subjectsQuery.data]);
  const ordered = useMemo(
    () => [...(lessonsQuery.data ?? [])].sort(compareStandardLessons((id) => subjectNames.get(id) ?? id)),
    [lessonsQuery.data, subjectNames],
  );
  const programs = new Map(ordered.flatMap((lesson) => (lesson.programName ? [[programKey(lesson.programName), lesson.programName] as const] : [])));
  const needle = search.normalize("NFC").trim().toLowerCase();
  const visible = ordered.filter((lesson) => (!subjectId || lesson.subjectId === subjectId)
    && (!program || programKey(lesson.programName) === program)
    && (!status || lesson.approvalStatus === status)
    && (!needle || lesson.title.normalize("NFC").toLowerCase().includes(needle)));
  const groups = new Map<string, Lesson[]>();
  visible.forEach((lesson) => {
    const key = `${lesson.subjectId}::${programKey(lesson.programName)}`;
    const group = groups.get(key);
    if (group) group.push(lesson);
    else groups.set(key, [lesson]);
  });

  const owns = (lesson: Lesson) => isAdmin || lesson.createdBy === firebaseUser?.uid;
  const selectable = (lesson: Lesson) => (lesson.approvalStatus === "draft" && owns(lesson)) || (isAdmin && lesson.approvalStatus === "pending");
  const selectableIds = visible.filter(selectable).map((lesson) => lesson.id);
  const chosen = ordered.filter((lesson) => selected.has(lesson.id) && selectable(lesson));
  const allChosen = selectableIds.length > 0 && selectableIds.every((id) => selected.has(id));
  const bulkActions: StandardLessonAction[] = isAdmin ? ["return", "submit", "approve"] : ["submit"];

  const clearSelection = () => setSelected(new Set());
  const filterBy = (setter: (value: string) => void) => (value: string) => { setter(value); clearSelection(); };
  const toggle = (id: string) => setSelected((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["standard-lessons"] });
  const transition = useMutation({
    mutationFn: ({ lessons, action }: { lessons: Lesson[]; action: StandardLessonAction }) => transitionStandardLessons(lessons, action),
    onSuccess: (count, { action }) => { clearSelection(); showToast({ title: `${ACTION_LABEL[action]}: ${count} bài`, tone: "success" }); },
    onError: () => showToast({ title: "Không thực hiện được", description: "Chưa bài nào thay đổi. Danh sách đang tải lại, hãy kiểm tra rồi thử lại.", tone: "error" }),
    onSettled: refresh,
  });

  async function run(lessons: Lesson[], action: StandardLessonAction, skipped = 0) {
    if (lessons.length > MAX_IMPORT_LESSONS) {
      showToast({ title: `Mỗi lần tối đa ${MAX_IMPORT_LESSONS} bài`, description: "Hãy lọc bớt hoặc chọn ít bài hơn.", tone: "error" });
      return;
    }
    const message = lessons.length === 1 && !skipped ? lessons[0].title : `Xử lý ${lessons.length} bài, bỏ qua ${skipped} bài không phù hợp.`;
    if (await confirm({ title: `${ACTION_LABEL[action]}?`, message, confirmLabel: ACTION_LABEL[action], tone: "primary" })) transition.mutate({ lessons, action });
  }

  function rowActions(lesson: Lesson): StandardLessonAction[] {
    if (lesson.approvalStatus === "draft") return isAdmin ? ["submit", "approve"] : owns(lesson) ? ["submit"] : [];
    if (!isAdmin) return [];
    if (lesson.approvalStatus === "pending") return ["approve", "return"];
    if (lesson.approvalStatus === "approved") return ["archive"];
    return [];
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-neutral-50/50 p-4 sm:p-6">
      {(subjectsQuery.isError || lessonsQuery.isError) && (
        <ErrorState
          message="Không tải được dữ liệu. Danh sách bên dưới có thể bị thiếu."
          onRetry={() => { if (subjectsQuery.isError) void subjectsQuery.refetch(); if (lessonsQuery.isError) void lessonsQuery.refetch(); }}
        />
      )}
      <FilterToolbar label="Bộ lọc thư viện bài học chuẩn" className="[&>div]:xl:grid-cols-[minmax(220px,1fr)_180px_180px_180px_auto]">
        <FilterField label="Tìm bài" htmlFor="library-search">
          <SearchInput id="library-search" value={search} onChange={filterBy(setSearch)} placeholder="Tên bài" />
        </FilterField>
        <FilterSelect id="library-subject-filter" label="Môn học" value={subjectId} onChange={filterBy(setSubjectId)}
          options={[{ value: "", label: "Tất cả môn" }, ...[...subjectNames].map(([value, label]) => ({ value, label }))]} />
        <FilterSelect id="library-program-filter" label="Bộ giáo án" value={program} onChange={filterBy(setProgram)}
          options={[{ value: "", label: "Tất cả bộ" }, ...[...programs].map(([value, label]) => ({ value, label }))]} />
        <FilterSelect id="library-status-filter" label="Trạng thái" value={status} onChange={filterBy(setStatus)}
          options={[{ value: "", label: "Tất cả trạng thái" }, ...Object.entries(STATUS).map(([value, item]) => ({ value, label: item.label }))]} />
        <div className="flex flex-wrap items-end gap-2">
          <Button onClick={() => setImportOpen(true)} icon={<FileUp size={16} />}>Nhập từ Excel</Button>
          <Button onClick={onCreateNew} variant="primary" icon={<Plus size={16} />}>Soạn bài chuẩn</Button>
        </div>
      </FilterToolbar>

      <DataListPanel className="min-h-0 rounded-card border border-neutral-200 bg-neutral-0 shadow-xs">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-neutral-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-neutral-900">Hiện {visible.length} / {ordered.length} bài</h2>
          {selectableIds.length > 0 && (
            <label className="flex min-h-touch items-center gap-2 text-sm">
              <input type="checkbox" checked={allChosen} onChange={() => setSelected(allChosen ? new Set() : new Set(selectableIds))} />
              Chọn tất cả theo bộ lọc ({selectableIds.length})
            </label>
          )}
        </div>
        <div className="flex-1 overflow-y-auto">
          {lessonsQuery.isLoading && <p className="p-6 text-sm text-neutral-500">Đang tải…</p>}
          {lessonsQuery.isSuccess && visible.length === 0 && <p className="p-10 text-center text-sm text-neutral-500">Không có bài chuẩn nào phù hợp.</p>}
          {[...groups].map(([key, lessons]) => (
            <section key={key}>
              <h3 className="sticky top-0 z-10 border-b border-neutral-200 bg-neutral-50 px-4 py-2 text-sm font-bold text-neutral-800">
                {lessons[0].programName || "Chưa xếp bộ"}{" "}
                <span className="font-normal text-neutral-500">· {subjectNames.get(lessons[0].subjectId) ?? "Môn khác"} · {lessons.length} bài</span>
              </h3>
              <ul>
                {lessons.map((lesson) => (
                  <li key={lesson.id} data-testid="standard-lesson-row" data-sequence={lesson.sequenceNumber}
                    className={`flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-neutral-100 px-4 py-2 ${selected.has(lesson.id) ? "bg-primary-50" : ""}`}>
                    <span className="w-5 shrink-0">
                      {selectable(lesson) && <input type="checkbox" aria-label={`Chọn ${lesson.title}`} checked={selected.has(lesson.id)} onChange={() => toggle(lesson.id)} />}
                    </span>
                    <span className="w-9 shrink-0 text-center text-sm font-bold text-primary-700">{lesson.sequenceNumber ?? "—"}</span>
                    <div className="min-w-0 flex-1 basis-40">
                      <p className="text-sm font-medium text-neutral-900">{lesson.title}</p>
                      <p className="text-xs text-neutral-500">{lesson.durationMinutes} phút</p>
                    </div>
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS[lesson.approvalStatus].className}`}>{STATUS[lesson.approvalStatus].label}</span>
                    <div className="flex flex-wrap justify-end gap-1.5 max-sm:w-full sm:min-w-56">
                      {lesson.approvalStatus === "draft" && owns(lesson) && <Button size="sm" onClick={() => onEdit(lesson)}>Sửa</Button>}
                      {rowActions(lesson).map((action) => (
                        <Button key={action} size="sm" disabled={transition.isPending} onClick={() => void run([lesson], action)}>{ACTION_LABEL[action]}</Button>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        {chosen.length > 0 && (
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-neutral-700 bg-neutral-900 px-4 py-3 text-white">
            <strong className="mr-auto text-sm">Đã chọn {chosen.length} bài</strong>
            {bulkActions.map((action) => {
              const lessons = chosen.filter((lesson) => STANDARD_LESSON_ACTIONS[action].from.includes(lesson.approvalStatus));
              return (
                <Button key={action} size="sm" variant={action === "approve" ? "primary" : "secondary"} disabled={lessons.length === 0} loading={transition.isPending}
                  onClick={() => void run(lessons, action, chosen.length - lessons.length)}>{`${ACTION_LABEL[action]} (${lessons.length})`}</Button>
              );
            })}
            <Button size="sm" onClick={clearSelection}>Bỏ chọn</Button>
          </div>
        )}
      </DataListPanel>
      <StandardLessonImportModal open={importOpen} onClose={() => setImportOpen(false)} />
    </div>
  );
}
```

- [ ] **Step 4:** Chạy lại test, `npm run typecheck`, `npm run lint`. Mong đợi PASS.

### Task 6: Form soạn bài chuẩn

**Files:** Modify `src/schemas/lessonPlan.ts`, `src/services/firestore/lessonPlans.ts:30`, `LessonPlanForm.tsx`, `LessonPlanBasicsSection.tsx`, `LessonPlansPage.tsx`; Create `src/utils/standardLessonForm.ts`, `src/utils/standardLessonForm.test.ts`, `LessonPlanForm.test.tsx`; Test `src/services/firestore/lessonPlans.test.ts`

**Interfaces (Produces):** `toStandardLessonInput(values: LessonPlanFormValues): StandardLessonInput`; prop `editingStandard?: (StandardLessonDoc & { id: string }) | null`.

- [ ] **Step 1: Test dữ liệu** (`standardLessonForm.test.ts`):

```ts
import { describe, expect, test } from "vitest";
import { lessonPlanFormSchema } from "@/schemas/lessonPlan";
import { toStandardLessonInput } from "@/utils/standardLessonForm";

const base = {
  title: "Bài 1", subjectId: "s", objectives: {}, preparation: {}, activities: [{ name: "A", durationMinutes: 10 }],
  status: "draft", isStandardLesson: true, durationMinutes: "90", programName: " TTH -  Hệ A ", sequenceNumber: "5",
};
const ok = (extra = {}) => lessonPlanFormSchema.safeParse({ ...base, ...extra }).success;

describe("standard lesson form", () => {
  test("builds only standard lesson fields", () => {
    const input = toStandardLessonInput(lessonPlanFormSchema.parse(base));
    expect(input).toMatchObject({ title: "Bài 1", subjectId: "s", durationMinutes: 90, programName: "TTH - Hệ A", sequenceNumber: 5 });
    for (const key of ["classId", "status", "isStandardLesson", "publicSummary"]) expect(input).not.toHaveProperty(key);
  });
  test("program and STT go together", () => {
    expect(ok({ programName: "", sequenceNumber: "" })).toBe(true);
    for (const extra of [{ programName: "" }, { sequenceNumber: "" }, { sequenceNumber: "0" }, { sequenceNumber: "1.5" }, { sequenceNumber: "1000" }]) expect(ok(extra)).toBe(false);
  });
  test("needs subject, duration and a title of at most 160", () => {
    for (const extra of [{ subjectId: "" }, { durationMinutes: "0" }, { title: "x".repeat(161) }]) expect(ok(extra)).toBe(false);
  });
  test("class plans ignore the standard fields", () => {
    expect(ok({ isStandardLesson: false, classId: "c", durationMinutes: "", subjectId: "" })).toBe(true);
  });
});
```

Trong `lessonPlans.test.ts`, ở test tạo giáo án có kiểm tra dữ liệu ghi, truyền thêm `programName: "A", sequenceNumber: "1", durationMinutes: "90"` và kiểm tra dữ liệu ghi `not.toHaveProperty` cho từng trường.

- [ ] **Step 2: Test form** (`src/features/lesson-plans/components/LessonPlanForm.test.tsx`):

```tsx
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
vi.mock("@/services/integrations/googleDrive", () => ({ connectGoogleDrive: vi.fn(), driveErrorMessage: vi.fn(), isGoogleDriveConfigured: () => false, mapDriveMetadata: vi.fn(), openGoogleDrivePicker: vi.fn(), uploadGoogleDriveFile: vi.fn() }));
vi.mock("@/services/firestore/lessonPlans", () => ({ createLessonPlan: mocks.createPlan, updateLessonPlan: mocks.updatePlan, createLessonPlanTemplate: vi.fn(), listLessonPlanTemplates: async () => [] }));
vi.mock("@/services/firestore/standardLessons", () => ({ createStandardLesson: mocks.create, updateStandardLesson: mocks.update, listAllStandardLessons: mocks.list }));
import { LessonPlanForm } from "@/features/lesson-plans/components/LessonPlanForm";

type Props = ComponentProps<typeof LessonPlanForm>;
const content = {
  title: "Bài 1", subjectId: "s", objectives: { knowledge: "", skills: "", attitude: "" }, preparation: { teacher: "", student: "" },
  activities: [{ name: "A", durationMinutes: 10, content: "", expectedOutcome: "" }], homework: "",
};
const standard = { ...content, id: "l1", durationMinutes: 90, programName: "Hệ A", sequenceNumber: 1, approvalStatus: "draft", revision: 1, createdBy: "u" } as unknown as NonNullable<Props["editingStandard"]>;
const view = (props: Props) => render(<QueryClientProvider client={new QueryClient()}><LessonPlanForm {...props} /></QueryClientProvider>);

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
```

- [ ] **Step 3:** Chạy 3 test. Mong đợi FAIL.

- [ ] **Step 4: Schema.** Sau `isStandardLesson`:

```ts
    programName: z.string().trim().max(80, "Bộ giáo án tối đa 80 ký tự").optional(),
    sequenceNumber: z.string().trim().optional(),
    durationMinutes: z.string().trim().optional(),
```

Sau refine cuối:

```ts
  .superRefine((value, context) => {
    if (!value.isStandardLesson) return;
    const issue = (path: string, message: string) => context.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
    if (!value.subjectId) issue("subjectId", "Chọn môn học");
    if (value.title.length > 160) issue("title", "Tên bài tối đa 160 ký tự");
    const duration = Number(value.durationMinutes);
    if (!Number.isInteger(duration) || duration < 1 || duration > 600) issue("durationMinutes", "Thời lượng từ 1 đến 600 phút");
    if (value.programName && !/^[1-9]\d{0,2}$/.test(value.sequenceNumber ?? "")) issue("sequenceNumber", "STT là số nguyên từ 1 đến 999");
    if (!value.programName && value.sequenceNumber) issue("programName", "Nhập bộ giáo án khi có STT");
  });
```

- [ ] **Step 5: `src/utils/standardLessonForm.ts`:**

```ts
import type { LessonPlanFormValues } from "@/schemas/lessonPlan";
import type { StandardLessonInput } from "@/types/academic";

export function toStandardLessonInput(values: LessonPlanFormValues): StandardLessonInput {
  const programName = (values.programName ?? "").normalize("NFC").trim().replace(/\s+/g, " ");
  return {
    title: values.title,
    subjectId: values.subjectId ?? "",
    durationMinutes: Number(values.durationMinutes),
    objectives: values.objectives,
    preparation: values.preparation,
    activities: values.activities,
    homework: values.homework,
    ...(programName ? { programName, sequenceNumber: Number(values.sequenceNumber) } : {}),
  };
}
```

`lessonPlanFields` trong `lessonPlans.ts`:

```ts
  const { isStandardLesson, programName, sequenceNumber, durationMinutes, ...fields } = input;
  void [isStandardLesson, programName, sequenceNumber, durationMinutes];
```

- [ ] **Step 6: Form.** Import `createStandardLesson, listAllStandardLessons, updateStandardLesson`, `toStandardLessonInput`, `hasSequenceConflict`, kiểu `StandardLessonDoc`. Thêm prop `editingStandard`. `DEFAULT_VALUES` thêm `programName: "", sequenceNumber: "", durationMinutes: "90"`. Đầu component:

```tsx
  const { firebaseUser, userDoc } = useAuth();
  const isAdmin = userDoc?.role === "admin";
  const isEditing = !!editingPlan || !!editingStandard;
  // Lay che do tu trang goi, khong lay tu ban nhap tu luu: tranh ghi nham bo suu tap.
  const isStandardLesson = !!editingStandard || (!editingPlan && !!initialValues?.isStandardLesson);
```

Bỏ `const isStandardLesson = watchedValues.isStandardLesson`. Trong effect `reset`, nhánh `editingPlan` đổi `isStandardLesson: !editingPlan.classId` thành `isStandardLesson: false`. Ngay trước `if (editingPlan)` thêm:

```tsx
    if (editingStandard) {
      reset({
        ...DEFAULT_VALUES,
        title: editingStandard.title,
        subjectId: editingStandard.subjectId,
        objectives: editingStandard.objectives,
        preparation: editingStandard.preparation,
        activities: editingStandard.activities,
        homework: editingStandard.homework,
        programName: editingStandard.programName ?? "",
        sequenceNumber: editingStandard.sequenceNumber ? String(editingStandard.sequenceNumber) : "",
        durationMinutes: String(editingStandard.durationMinutes),
        isStandardLesson: true,
      });
      return;
    }
```

Thêm `editingStandard`, `isStandardLesson` vào mảng phụ thuộc. Khôi phục nháp: `reset({ ...DEFAULT_VALUES, ...saved, isStandardLesson })`. Thay `saveMutation`:

```tsx
  const saveMutation = useMutation({
    mutationFn: async ({ values, approve }: { values: LessonPlanFormValues; approve: boolean }) => {
      if (isStandardLesson) {
        const input = toStandardLessonInput(values);
        const lessons = await queryClient.fetchQuery({ queryKey: ["standard-lessons", "all"], queryFn: () => listAllStandardLessons() });
        if (hasSequenceConflict(lessons, input, editingStandard?.id)) throw new Error("SEQUENCE_CONFLICT");
        if (editingStandard) await updateStandardLesson(editingStandard.id, input, approve);
        else await createStandardLesson(input, uid, approve);
      } else if (editingPlan) await updateLessonPlan(editingPlan.id, values, driveAttachment);
      else await createLessonPlan(values, firebaseUser?.uid ?? "unknown", driveAttachment, pickCreateLinks(createLinks, values.sessionId));
    },
    onSuccess: () => {
      removeLessonPlanDraft(uid, watchedValues.classId, watchedValues.sessionId);
      reset(DEFAULT_VALUES);
      if (isStandardLesson) void queryClient.invalidateQueries({ queryKey: ["standard-lessons"] });
      else invalidateLessonPlanQueries(queryClient);
      onDone?.();
    },
  });
  const save = (approve: boolean) => handleSubmit((values) => saveMutation.mutate({ values, approve }));
```

Thẻ form: `onSubmit={save(isStandardLesson && isAdmin)}`. Dòng lỗi:

```tsx
{saveMutation.error?.message === "SEQUENCE_CONFLICT" ? "STT này đã có trong bộ giáo án. Hãy chọn số khác." : "Không thể lưu giáo án. Vui lòng thử lại."}
```

Bọc `LessonPlanDriveSection` và khối "Tóm tắt công khai" bằng `{!isStandardLesson && (...)}`. Thay nút gửi:

```tsx
          {isStandardLesson && isAdmin && <Button disabled={saveMutation.isPending} onClick={save(false)}>Lưu nháp</Button>}
          <Button type="submit" variant="primary" disabled={saveMutation.isPending} icon={<Save size={16} />}>
            {saveMutation.isPending ? "Đang lưu..." : isStandardLesson ? (isAdmin ? "Lưu và duyệt" : "Lưu nháp") : isEditing ? "Lưu thay đổi" : "Lưu giáo án"}
          </Button>
```

- [ ] **Step 7: Thông tin chung.** Bọc ô "Trạng thái" bằng `{!isStandardLesson && (...)}`. Trong nhánh bài chuẩn, bọc ô Môn học và khối sau bằng `<>...</>`:

```tsx
            <div className="grid grid-cols-2 gap-3">
              {([["programName", "Bộ giáo án", "col-span-2"], ["sequenceNumber", "STT trong bộ", ""], ["durationMinutes", "Thời lượng (phút)", ""]] as const).map(([name, label, span]) => (
                <div key={name} className={span}>
                  <label htmlFor={`lp-${name}`} className={LABEL}>{label}</label>
                  <input id={`lp-${name}`} inputMode={name === "programName" ? "text" : "numeric"} className={INPUT} {...register(name)} />
                  {errors[name] && <p role="alert" className="mt-1 text-xs text-danger-700">{errors[name]?.message}</p>}
                </div>
              ))}
            </div>
```

- [ ] **Step 8: Trang.** Trong `LessonPlansPage` thêm:

```tsx
  const [editingStandard, setEditingStandard] = useState<(StandardLessonDoc & { id: string }) | null>(null);

  function openEditStandard(lesson: StandardLessonDoc & { id: string }) {
    setEditingPlan(null);
    setInitialSession(null);
    setEditingStandard(lesson);
    setFormOpen(true);
  }
```

(thay `openEditStandard` cũ). `openCreate`, `openCreateForSession`, `openEdit`, `handleDone` gọi thêm `setEditingStandard(null)`. Truyền `editingStandard={editingStandard}`. Tiêu đề:

```tsx
title={editingStandard ? "Sửa bài chuẩn" : editingPlan ? "Sửa giáo án" : activeWorkspace === "library" ? "Soạn bài chuẩn" : "Soạn giáo án mới"}
```

- [ ] **Step 9:** `npm run test`, `npm run typecheck`, `npm run lint`. Mong đợi PASS.

---

## ĐỢT 4: Xóa, tạm dừng, mở lại

### Task 7: Cảnh báo khóa đang dùng và các nút

**Files:** Modify `courseCurricula.ts`, `StandardLessonLibrary.tsx`, `StandardLessonLibrary.test.tsx`

**Interfaces (Produces):** `listCourseIdsUsingStandardLesson(lessonId: string): Promise<string[]>`

- [ ] **Step 1: Test.** Thêm `usage: vi.fn(), remove: vi.fn()` vào `mocks`; `deleteStandardLesson: mocks.remove` vào mock service; hai mock mới:

```tsx
vi.mock("@/services/firestore/courseCurricula", () => ({ listCourseIdsUsingStandardLesson: mocks.usage }));
vi.mock("@/services/firestore/courses", () => ({ listCourses: async () => [{ id: "c", name: "Tiền tiểu học 2026" }] }));
```

`beforeEach` thêm `mocks.usage.mockReset().mockResolvedValue(["c"]); mocks.remove.mockReset().mockResolvedValue(undefined);`. Thêm test:

```tsx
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
```

- [ ] **Step 2:** Chạy test. Mong đợi FAIL.

- [ ] **Step 3: Service** (cuối `courseCurricula.ts`):

```ts
export async function listCourseIdsUsingStandardLesson(lessonId: string): Promise<string[]> {
  const items = await listAllQueryDocuments(COLLECTIONS.COURSE_CURRICULUM_ITEMS, [where("standardLessonId", "==", lessonId)], 100);
  return [...new Set(items.map((item) => item.data().courseId as string))];
}
```

- [ ] **Step 4: Thư viện.** Import `deleteStandardLesson`, `listCourseIdsUsingStandardLesson`, `listCourses`. Sau `transition`:

```tsx
  const remove = useMutation({
    mutationFn: (id: string) => deleteStandardLesson(id),
    onSuccess: () => showToast({ title: "Đã xóa bài nháp", tone: "success" }),
    onError: () => showToast({ title: "Không xóa được bài", description: "Danh sách đang tải lại, hãy kiểm tra trạng thái của bài.", tone: "error" }),
    onSettled: refresh,
  });

  async function confirmDelete(lesson: Lesson) {
    if (await confirm({ title: "Xóa bài nháp?", message: `"${lesson.title}" sẽ bị xóa hẳn và không thể khôi phục.`, confirmLabel: "Xóa" })) remove.mutate(lesson.id);
  }

  /** null = khong doc duoc -> dung lai. */
  async function usageWarning(lesson: Lesson): Promise<string | null> {
    try {
      const ids = await listCourseIdsUsingStandardLesson(lesson.id);
      if (ids.length === 0) return lesson.title;
      const names = new Map((await listCourses()).map((course) => [course.id, course.name]));
      return `"${lesson.title}" đang có trong khung của: ${ids.map((id) => names.get(id) ?? id).join(", ")}. Các buổi dùng bài này sẽ không tạo được giáo án mới từ bài chuẩn. Giáo án lớp đã tạo không bị ảnh hưởng.`;
    } catch {
      showToast({ title: "Không kiểm tra được khóa đang dùng bài", description: "Chưa thay đổi gì. Vui lòng thử lại.", tone: "error" });
      return null;
    }
  }
```

Trong `run`, thay dòng `const message`:

```tsx
    const warning = action === "pause" || action === "archive" ? await usageWarning(lessons[0]) : undefined;
    if (warning === null) return;
    const message = warning ?? (lessons.length === 1 && !skipped ? lessons[0].title : `Xử lý ${lessons.length} bài, bỏ qua ${skipped} bài không phù hợp.`);
```

(Tạm dừng và Lưu trữ không có trong thao tác hàng loạt, nên luôn chỉ một bài.) `rowActions`: `approved` trả `["pause", "archive"]`; thêm `if (lesson.approvalStatus === "paused") return ["resume", "reopen", "archive"];`. Sau nút Sửa:

```tsx
                      {lesson.approvalStatus === "draft" && !lesson.everApproved && owns(lesson) && (
                        <Button size="sm" disabled={remove.isPending} onClick={() => void confirmDelete(lesson)}>Xóa</Button>
                      )}
```

- [ ] **Step 5:** Chạy test, `npm run typecheck`, `npm run lint`. Mong đợi PASS.

### Task 8: Kiểm tra cuối

- [ ] **Step 1:** `npm run lint`, `npm run typecheck`, `npm run test`, `npm run test:rules`, `npm run check:mojibake`.
- [ ] **Step 2:** `npm run build`, `npm run check:bundle-budget`. Thiếu biến môi trường production thì báo rõ.
- [ ] **Step 3: Thử với emulator** (không dùng dữ liệu thật): nhập 4 file; thấy Hệ A 1→96 rồi Hệ B 1→96, tất cả Đã duyệt; nhập lại file 1 thấy 48 trùng, 0 lỗi; tạm dừng, mở lại, xóa nháp, duyệt hàng loạt; thử lại bằng tài khoản giáo viên; xem ở 375 px và 1280 px; không lỗi console.
- [ ] **Step 4: Đo rủi ro ngoài phạm vi:** khung 96 buổi đã gắn 96 bài, thử "tạo phiên bản mới" trên emulator. Rules đọc từng bài chuẩn nên có thể vượt giới hạn đọc. Chỉ báo kết quả, không sửa.
- [ ] **Step 5:** Báo thứ tự triển khai: rules, giao diện, rồi nhập 4 file. Chờ người dùng đồng ý trước mỗi bước.
