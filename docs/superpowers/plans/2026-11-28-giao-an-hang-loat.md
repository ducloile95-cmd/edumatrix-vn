# Tạo giáo án hàng loạt + Nhập bài chuẩn từ Excel — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Giáo viên tạo nháp giáo án cho cả lớp từ khung chương trình bằng 1 nút, đồng thời nhập hàng loạt bài chuẩn vào thư viện từ file Excel.

**Architecture:**
- Toàn bộ xử lý chạy phía client (React + Firestore SDK), không có backend.
- Phần A gồm một hàm thuần (`standardLessonToDraft`) và một service điều phối (`lessonPlanGeneration.ts`). Service này gọi lại `createLessonPlan` hiện có, nên giữ nguyên cơ chế chặn trùng trong transaction.
- Phần C gồm một parser thuần (`standardLessonImport.ts`) chạy trên mảng 2 chiều do `read-excel-file/universal` trả về (tải lười), cùng một service ghi bằng một `writeBatch`.

**Tech Stack:** React 19, TypeScript, React Query 5, react-hook-form + zod, Firebase JS SDK 12 (Firestore), Vitest, Tailwind, `read-excel-file@9.3.20` (mới).

**Spec:** `docs/superpowers/specs/2026-11-28-giao-an-hang-loat-design.md`

## Global Constraints

- Chỉ dùng Firebase Spark Plan: không Cloud Functions, không Firebase Storage, không trigger/job phía server.
- File Excel được đọc tại trình duyệt và không tải lên đâu cả.
- Không thêm listener realtime (`onSnapshot`) cho giáo án hay bài chuẩn.
- Không sửa `firebase/firestore.rules`. Payload ghi phải qua được `validLessonPlanData` / `lessonPlanLinksBelongTogether` / `validStandardLessonData` hiện có.
- Giáo án tạo tự động luôn có `status: "draft"`. Bài chuẩn nhập từ file luôn có `approvalStatus: "draft"`, `revision: 1`.
- Chỉ dùng bài chuẩn có `approvalStatus === "approved"` làm nguồn cho giáo án.
- Giới hạn nhập: file ≤ 2 MB, ≤ 300 bài mỗi file. Tên bài 1–160 ký tự, thời lượng là số nguyên 1–600, bài tập về nhà ≤ 10.000 ký tự.
- Dependency mới duy nhất: `read-excel-file`, dùng đường dẫn `read-excel-file/universal`. Không dùng `read-excel-file/browser` vì nó tạo Web Worker và có thể bị CSP `default-src 'self'` chặn.
- Chữ hiển thị cho người dùng viết bằng tiếng Việt có dấu. Comment trong code theo phong cách hiện có (tiếng Việt không dấu, chỉ giải thích lý do).
- `npm run lint` dùng `--max-warnings 0`: không để biến thừa (rule `no-unused-vars` chỉ bỏ qua **tham số** bắt đầu bằng `_`).

## Điều chỉnh so với spec (đã cập nhật vào spec)

1. `standardLessonToDraft` đặt ở `src/utils/standardLessonToDraft.ts` thay vì `features/…/utils`, vì service trong `src/services` không import từ `src/features`.
2. `TeachingSessionWorkspace` chỉ tải các buổi trong khoảng −30/+14 ngày, nên không tính được N từ dữ liệu sẵn có. Nút chỉ hiện khi đã chọn **một lớp cụ thể**. Khi bấm, app gọi `prepareLessonPlanGeneration` để đếm N, rồi mới hiện hộp xác nhận "Tạo N bản nháp?".
3. `importStandardLessons` dùng **một** `writeBatch`. Mỗi file tối đa 300 bài, dưới giới hạn 500 thao tác của một batch, nên lần nhập là nguyên tử: ghi được hết hoặc không ghi bài nào. Không cần chia batch.
4. **Sửa lỗi có sẵn:** `createLessonPlan` / `updateLessonPlan` đang spread `...input`, kéo theo trường `isStandardLesson` (cờ chỉ dùng trên UI) lên Firestore. `validLessonPlanData` dùng `hasOnly` nên rules sẽ từ chối trường này. Task 1 bỏ trường này khỏi payload ở cả hai hàm.

## Review Focus

1. **Môn của bài chuẩn không thuộc `subjectIds` của lớp.** Rules `lessonPlanLinksBelongTogether` sẽ từ chối, nên giáo án nháp phải có `subjectId: null` thay vì làm hỏng lần tạo (test ở Task 2).
2. **Giáo viên đổi buổi trong form sau khi đã điền sẵn.** Không được ghi `curriculumItemId` / `sourceStandardLessonId` của buổi cũ vào giáo án của buổi mới (test ở Task 2: `pickCreateLinks`).
3. **Ô Excel có kiểu số hoặc ngày** (STT bài = `1`, mã môn = `101`, ô ngày tháng). Parser phải đổi thành chữ và không crash (test ở Task 6).
4. **Tiêu đề cột khác chuẩn Unicode (NFD), khác hoa thường hoặc thừa khoảng trắng.** Cột vẫn phải được nhận ra (test ở Task 6).
5. **Buổi vừa có giáo án giữa lúc chuẩn bị và lúc chạy** (hai giáo viên cùng bấm, hoặc bấm lại sau khi đóng tab). `createLessonPlan` ném `SESSION_ALREADY_HAS_LESSON_PLAN`; app phải bỏ qua buổi đó với lý do "Buổi đã có giáo án" và chạy tiếp (test ở Task 3).

---

## File Structure

| File | Trách nhiệm |
|---|---|
| `src/services/firestore/lessonPlans.ts` (sửa) | Bỏ `isStandardLesson` khỏi payload; `createLessonPlan` nhận thêm `links` |
| `src/utils/standardLessonToDraft.ts` (mới) | Chuyển bài chuẩn + buổi + lớp thành `LessonPlanFormValues`; `pickCreateLinks` |
| `src/services/firestore/courseCurricula.ts` (sửa) | Thêm `getCourseCurriculumItem(id)` |
| `src/services/firestore/lessonPlanGeneration.ts` (mới) | `loadSessionDraft`, `prepareLessonPlanGeneration`, `runLessonPlanGeneration`, `summarizeSkipped` |
| `src/features/lesson-plans/pages/LessonPlansPage.tsx` (sửa) | Điền sẵn khi soạn một buổi |
| `src/features/lesson-plans/components/LessonPlanForm.tsx` (sửa) | Props `createLinks`, `prefillNotice` |
| `src/features/lesson-plans/components/GenerateClassLessonPlansButton.tsx` (mới) | Nút tạo nháp cho cả lớp |
| `src/features/lesson-plans/components/TeachingSessionWorkspace.tsx` (sửa) | Gắn nút vào thanh lọc |
| `src/types/academic.ts` (sửa), `src/constants/standardLessonImport.ts` (mới) | `StandardLessonInput`, `MAX_IMPORT_LESSONS` dùng chung giữa parser và service |
| `src/features/lesson-plans/utils/standardLessonImport.ts` (mới) | Parser thuần cho các dòng Excel |
| `src/services/firestore/standardLessons.ts` (sửa) | `importStandardLessons` |
| `scripts/build-standard-lesson-template.mjs` (mới) | Sinh file mẫu `.xlsx` (dùng `fflate`) |
| `public/templates/mau-bai-chuan.xlsx` (sinh ra, commit) | File mẫu |
| `src/features/lesson-plans/components/StandardLessonImportModal.tsx` (mới) | Modal chọn file, xem trước, nhập |
| `src/features/lesson-plans/components/StandardLessonLibrary.tsx` (sửa) | Nút "Nhập từ Excel" |

Lệnh test dùng trong plan: `npx vitest run <đường dẫn>` (chạy trong thư mục `edumatrix-vn`).

**Lưu ý git:** working tree đang có các thay đổi dở **không liên quan** (`firebase/firestore.rules`, `firebase/tests/security-rules.test.ts`, `src/features/users/*`). Mỗi commit chỉ `git add` đúng các file của task, không dùng `git add -A` hay `git commit -a`.

---

### Task 1: Làm sạch payload giáo án và thêm tham số `links`

**Files:**
- Modify: `src/services/firestore/lessonPlans.ts` (đầu file, `createLessonPlan` dòng 24–57, `updateLessonPlan` dòng 59–100)
- Test: `src/services/firestore/lessonPlans.test.ts`

**Interfaces:**
- Produces:
  - `export interface LessonPlanLinks { sourceStandardLessonId: string | null; curriculumItemId: string | null; }`
  - `createLessonPlan(input: LessonPlanFormValues, actorUid: string, driveAttachment?: LessonPlanDriveAttachment | null, links?: LessonPlanLinks): Promise<string>`

- [ ] **Step 1: Viết test lỗi**

Thêm vào cuối `describe("listLessonPlans", …)` trong `src/services/firestore/lessonPlans.test.ts`. Các test này dùng lại `beforeEach` đã mock `runTransaction`:

```ts
  test("createLessonPlan never writes the UI-only isStandardLesson flag", async () => {
    transactionGet.mockResolvedValue({ exists: () => false });
    await createLessonPlan({ status: "draft", classId: "class-1", sessionId: null, isStandardLesson: false } as never, "teacher-1");
    const written = transactionSet.mock.calls[0][1] as Record<string, unknown>;
    expect(written).not.toHaveProperty("isStandardLesson");
  });

  test("createLessonPlan writes curriculum links when given", async () => {
    transactionGet.mockResolvedValue({ exists: () => false });
    await createLessonPlan(
      { status: "draft", classId: "class-1", sessionId: null } as never,
      "teacher-1",
      null,
      { sourceStandardLessonId: "std-1", curriculumItemId: "course-1_v1_s001" },
    );
    const written = transactionSet.mock.calls[0][1] as Record<string, unknown>;
    expect(written.sourceStandardLessonId).toBe("std-1");
    expect(written.curriculumItemId).toBe("course-1_v1_s001");
  });

  test("updateLessonPlan never writes the UI-only isStandardLesson flag", async () => {
    transactionGet.mockResolvedValue({ exists: () => true, data: () => ({ sessionId: null }) });
    await updateLessonPlan("plan-1", { status: "draft", classId: "class-1", sessionId: null, isStandardLesson: false } as never);
    const written = transactionUpdate.mock.calls[0][1] as Record<string, unknown>;
    expect(written).not.toHaveProperty("isStandardLesson");
  });
```

- [ ] **Step 2: Chạy test, phải FAIL**

Run: `npx vitest run src/services/firestore/lessonPlans.test.ts`
Expected: FAIL ở 3 test mới. Hai test đầu báo `expected {…} not to have property "isStandardLesson"` và `expected undefined to be "std-1"`.

- [ ] **Step 3: Cài đặt**

Trong `src/services/firestore/lessonPlans.ts`, thêm ngay sau hàm `driveFields`:

```ts
export interface LessonPlanLinks {
  sourceStandardLessonId: string | null;
  curriculumItemId: string | null;
}

/** isStandardLesson chi la co UI; rules validLessonPlanData (hasOnly) tu choi truong nay. */
function lessonPlanFields(input: LessonPlanFormValues) {
  const { isStandardLesson, ...fields } = input;
  void isStandardLesson;
  return {
    ...fields,
    classId: nullable(input.classId),
    courseId: nullable(input.courseId),
    subjectId: nullable(input.subjectId),
    sessionId: nullable(input.sessionId),
    attachmentUrl: nullable(input.attachmentUrl),
  };
}
```

Sửa chữ ký và lệnh `transaction.set` trong `createLessonPlan`:

```ts
export async function createLessonPlan(
  input: LessonPlanFormValues,
  actorUid: string,
  driveAttachment?: LessonPlanDriveAttachment | null,
  links?: LessonPlanLinks,
): Promise<string> {
```

```ts
    transaction.set(ref, {
      ...lessonPlanFields(input),
      ...driveFields(driveAttachment),
      ...(links ? { sourceStandardLessonId: links.sourceStandardLessonId, curriculumItemId: links.curriculumItemId } : {}),
      createdBy: actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
```

Sửa `transaction.update(planRef, …)` trong `updateLessonPlan`:

```ts
    transaction.update(planRef, {
      ...lessonPlanFields(input),
      ...(driveAttachment === undefined ? {} : driveFields(driveAttachment)),
      updatedAt: serverTimestamp(),
    });
```

- [ ] **Step 4: Chạy test, phải PASS**

Run: `npx vitest run src/services/firestore/lessonPlans.test.ts`
Expected: PASS toàn bộ file, kể cả các test cũ.

- [ ] **Step 5: Commit**

```bash
git add src/services/firestore/lessonPlans.ts src/services/firestore/lessonPlans.test.ts
git commit -m "fix(lesson-plans): khong ghi isStandardLesson len Firestore; them links cho createLessonPlan"
```

---

### Task 2: Hàm chuyển bài chuẩn thành nháp giáo án

**Files:**
- Create: `src/utils/standardLessonToDraft.ts`
- Test: `src/utils/standardLessonToDraft.test.ts`

**Interfaces:**
- Consumes: `LessonPlanLinks` (Task 1).
- Produces:
  - `standardLessonToDraft(lesson: StandardLessonDoc & { id: string }, session: SessionDoc & { id: string }, klass: Pick<ClassDoc, "courseId" | "subjectIds">): LessonPlanFormValues`
  - `export interface SessionCreateLinks { sessionId: string; links: LessonPlanLinks }`
  - `pickCreateLinks(createLinks: SessionCreateLinks | null | undefined, submittedSessionId: string | null): LessonPlanLinks | undefined`

- [ ] **Step 1: Viết test lỗi**

`src/utils/standardLessonToDraft.test.ts`:

```ts
import { describe, expect, test } from "vitest";
import { pickCreateLinks, standardLessonToDraft } from "@/utils/standardLessonToDraft";
import type { SessionDoc, StandardLessonDoc } from "@/types/academic";

const lesson = {
  id: "std-1",
  title: "Phân số",
  subjectId: "toan",
  durationMinutes: 90,
  objectives: { knowledge: "Hiểu phân số", skills: "So sánh", attitude: "Chăm chỉ" },
  preparation: { teacher: "Bảng phụ", student: "Vở" },
  activities: [{ name: "Khởi động", durationMinutes: 10, content: "Trò chơi", expectedOutcome: "Hứng thú" }],
  homework: "Bài 1-3",
  approvalStatus: "approved",
  revision: 3,
} as unknown as StandardLessonDoc & { id: string };

const session = { id: "sess-1", classId: "class-1" } as unknown as SessionDoc & { id: string };

describe("standardLessonToDraft", () => {
  test("copies teaching content and links to the session as a draft", () => {
    const draft = standardLessonToDraft(lesson, session, { courseId: "course-1", subjectIds: ["toan"] });
    expect(draft).toMatchObject({
      title: "Phân số",
      classId: "class-1",
      courseId: "course-1",
      subjectId: "toan",
      sessionId: "sess-1",
      objectives: lesson.objectives,
      preparation: lesson.preparation,
      activities: lesson.activities,
      homework: "Bài 1-3",
      status: "draft",
      isStandardLesson: false,
      attachmentUrl: null,
    });
    expect(draft).not.toHaveProperty("approvalStatus");
    expect(draft).not.toHaveProperty("revision");
  });

  test("does not share activity objects with the source lesson", () => {
    const draft = standardLessonToDraft(lesson, session, { courseId: "course-1", subjectIds: ["toan"] });
    expect(draft.activities[0]).not.toBe(lesson.activities[0]);
  });

  test("drops subjectId when the class does not teach that subject (rules would reject it)", () => {
    const draft = standardLessonToDraft(lesson, session, { courseId: "course-1", subjectIds: ["van"] });
    expect(draft.subjectId).toBeNull();
  });
});

describe("pickCreateLinks", () => {
  const createLinks = { sessionId: "sess-1", links: { sourceStandardLessonId: "std-1", curriculumItemId: "item-1" } };

  test("returns links when the plan is saved for the prefilled session", () => {
    expect(pickCreateLinks(createLinks, "sess-1")).toEqual(createLinks.links);
  });

  test("drops links when the teacher switched to another session", () => {
    expect(pickCreateLinks(createLinks, "sess-2")).toBeUndefined();
    expect(pickCreateLinks(createLinks, null)).toBeUndefined();
  });

  test("returns undefined without prefill", () => {
    expect(pickCreateLinks(null, "sess-1")).toBeUndefined();
  });
});
```

- [ ] **Step 2: Chạy test, phải FAIL**

Run: `npx vitest run src/utils/standardLessonToDraft.test.ts`
Expected: FAIL, `Failed to resolve import "@/utils/standardLessonToDraft"`.

- [ ] **Step 3: Cài đặt**

`src/utils/standardLessonToDraft.ts`:

```ts
import type { LessonPlanFormValues } from "@/schemas/lessonPlan";
import type { LessonPlanLinks } from "@/services/firestore/lessonPlans";
import type { ClassDoc, SessionDoc, StandardLessonDoc } from "@/types/academic";

export interface SessionCreateLinks {
  sessionId: string;
  links: LessonPlanLinks;
}

export function standardLessonToDraft(
  lesson: StandardLessonDoc & { id: string },
  session: SessionDoc & { id: string },
  klass: Pick<ClassDoc, "courseId" | "subjectIds">,
): LessonPlanFormValues {
  return {
    title: lesson.title,
    classId: session.classId,
    courseId: klass.courseId || null,
    // Rules lessonPlanLinksBelongTogether chi chap nhan mon thuoc lop.
    subjectId: klass.subjectIds.includes(lesson.subjectId) ? lesson.subjectId : null,
    sessionId: session.id,
    objectives: { ...lesson.objectives },
    preparation: { ...lesson.preparation },
    activities: lesson.activities.map((activity) => ({ ...activity })),
    homework: lesson.homework,
    notesAfterTeaching: "",
    attachmentUrl: null,
    attachmentLabel: "",
    publicSummary: "",
    status: "draft",
    isStandardLesson: false,
  };
}

/** Lien ket chi dung khi luu dung buoi da dien san; doi buoi thi bo lien ket cu. */
export function pickCreateLinks(
  createLinks: SessionCreateLinks | null | undefined,
  submittedSessionId: string | null,
): LessonPlanLinks | undefined {
  if (!createLinks || createLinks.sessionId !== submittedSessionId) return undefined;
  return createLinks.links;
}
```

- [ ] **Step 4: Chạy test, phải PASS**

Run: `npx vitest run src/utils/standardLessonToDraft.test.ts`
Expected: PASS (6 test).

- [ ] **Step 5: Commit**

```bash
git add src/utils/standardLessonToDraft.ts src/utils/standardLessonToDraft.test.ts
git commit -m "feat(lesson-plans): chuyen bai chuan thanh nhap giao an theo buoi"
```

---

### Task 3: Service tạo giáo án từ khung chương trình

**Files:**
- Modify: `src/services/firestore/courseCurricula.ts`, thêm hàm sau `listCourseCurriculumItems` (khoảng dòng 121)
- Create: `src/services/firestore/lessonPlanGeneration.ts`
- Test: `src/services/firestore/lessonPlanGeneration.test.ts`

**Interfaces:**
- Consumes: `createLessonPlan(input, actorUid, driveAttachment, links)` và `LessonPlanLinks` (Task 1); `standardLessonToDraft` và `SessionCreateLinks` (Task 2); `getClass(classId)` (classes.ts:356); `listSessionsByClass(classId, from, to, pageSize)` (sessions.ts:108); `listCourseCurriculumItems(courseId, version)` (courseCurricula.ts:109); `getStandardLesson(id)` (standardLessons.ts:43).
- Produces:
  - `getCourseCurriculumItem(id: string): Promise<(CourseCurriculumItemDoc & { id: string }) | null>`
  - `export interface GenerationSkip { sessionId: string; sequenceNumber: number | null; reason: string }`
  - `export interface GenerationItem { session: SessionDoc & { id: string }; values: LessonPlanFormValues; links: LessonPlanLinks }`
  - `export interface PreparedGeneration { items: GenerationItem[]; skipped: GenerationSkip[] }`
  - `prepareLessonPlanGeneration(classId: string): Promise<PreparedGeneration>`
  - `runLessonPlanGeneration(prepared: PreparedGeneration, actorUid: string, onProgress?: (done: number, total: number) => void): Promise<{ created: number; skipped: GenerationSkip[] }>`
  - `loadSessionDraft(session: SessionDoc & { id: string }, klass: ClassDoc & { id: string }): Promise<{ values: LessonPlanFormValues; createLinks: SessionCreateLinks; sourceTitle: string } | null>`
  - `summarizeSkipped(skipped: GenerationSkip[]): string`
  - Hằng lý do: `SKIP_REASONS = { noStandardLesson: "Buổi chưa gắn bài chuẩn", notApproved: "Bài chuẩn chưa được duyệt", alreadyHasPlan: "Buổi đã có giáo án" }`

- [ ] **Step 1: Thêm `getCourseCurriculumItem`**

Thêm vào `src/services/firestore/courseCurricula.ts`, ngay sau `listCourseCurriculumItems`. `getDoc`, `doc`, `db`, `COLLECTIONS` và `decodeCourseCurriculumItemDoc` đều đã được import sẵn trong file này:

```ts
export async function getCourseCurriculumItem(id: string): Promise<(CourseCurriculumItemDoc & { id: string }) | null> {
  const snap = await getDoc(doc(db, COLLECTIONS.COURSE_CURRICULUM_ITEMS, id));
  if (!snap.exists()) return null;
  return { id: snap.id, ...decodeCourseCurriculumItemDoc(snap.data(), `${COLLECTIONS.COURSE_CURRICULUM_ITEMS}/${snap.id}`) };
}
```

- [ ] **Step 2: Viết test lỗi**

`src/services/firestore/lessonPlanGeneration.test.ts`:

```ts
import { beforeEach, describe, expect, test, vi } from "vitest";

const { createLessonPlan, getClass, getCourseCurriculumItem, getStandardLesson, listCourseCurriculumItems, listSessionsByClass } = vi.hoisted(() => ({
  createLessonPlan: vi.fn(),
  getClass: vi.fn(),
  getCourseCurriculumItem: vi.fn(),
  getStandardLesson: vi.fn(),
  listCourseCurriculumItems: vi.fn(),
  listSessionsByClass: vi.fn(),
}));

vi.mock("@/services/firestore/lessonPlans", () => ({ createLessonPlan }));
vi.mock("@/services/firestore/classes", () => ({ getClass }));
vi.mock("@/services/firestore/sessions", () => ({ listSessionsByClass }));
vi.mock("@/services/firestore/courseCurricula", () => ({ getCourseCurriculumItem, listCourseCurriculumItems }));
vi.mock("@/services/firestore/standardLessons", () => ({ getStandardLesson }));

import {
  SKIP_REASONS,
  loadSessionDraft,
  prepareLessonPlanGeneration,
  runLessonPlanGeneration,
  summarizeSkipped,
} from "@/services/firestore/lessonPlanGeneration";

const klass = { id: "class-1", courseId: "course-1", subjectIds: ["toan"] };

function session(id: string, sequenceNumber: number, extra: Record<string, unknown> = {}) {
  return {
    id,
    classId: "class-1",
    status: "scheduled",
    sequenceNumber,
    curriculumVersion: 1,
    curriculumItemId: `item-${sequenceNumber}`,
    lessonPlanId: null,
    ...extra,
  };
}

function lesson(id: string, approvalStatus = "approved") {
  return {
    id,
    title: `Bài ${id}`,
    subjectId: "toan",
    durationMinutes: 90,
    objectives: { knowledge: "", skills: "", attitude: "" },
    preparation: { teacher: "", student: "" },
    activities: [{ name: "Khởi động", durationMinutes: 10, content: "", expectedOutcome: "" }],
    homework: "",
    approvalStatus,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  getClass.mockResolvedValue(klass);
});

describe("prepareLessonPlanGeneration", () => {
  test("keeps only scheduled sessions without a plan, in sequence order", async () => {
    listSessionsByClass.mockResolvedValue([
      session("s2", 2),
      session("s1", 1),
      session("s3", 3, { lessonPlanId: "plan-x" }),
      session("s4", 4, { status: "cancelled" }),
      session("s5", 5, { curriculumItemId: null }),
    ]);
    listCourseCurriculumItems.mockResolvedValue([
      { id: "item-1", standardLessonId: "std-a" },
      { id: "item-2", standardLessonId: "std-a" },
    ]);
    getStandardLesson.mockResolvedValue(lesson("std-a"));

    const prepared = await prepareLessonPlanGeneration("class-1");

    expect(prepared.items.map((item) => item.session.id)).toEqual(["s1", "s2"]);
    expect(prepared.items[0].values.status).toBe("draft");
    expect(prepared.items[0].links).toEqual({ sourceStandardLessonId: "std-a", curriculumItemId: "item-1" });
    expect(listCourseCurriculumItems).toHaveBeenCalledTimes(1);
    expect(listCourseCurriculumItems).toHaveBeenCalledWith("course-1", 1);
  });

  test("reads each standard lesson only once", async () => {
    listSessionsByClass.mockResolvedValue([session("s1", 1), session("s2", 2), session("s3", 3)]);
    listCourseCurriculumItems.mockResolvedValue([
      { id: "item-1", standardLessonId: "std-a" },
      { id: "item-2", standardLessonId: "std-a" },
      { id: "item-3", standardLessonId: "std-b" },
    ]);
    getStandardLesson.mockImplementation(async (id: string) => lesson(id));

    await prepareLessonPlanGeneration("class-1");

    expect(getStandardLesson).toHaveBeenCalledTimes(2);
  });

  test("skips items without a standard lesson or with an unapproved one", async () => {
    listSessionsByClass.mockResolvedValue([session("s1", 1), session("s2", 2), session("s3", 3)]);
    listCourseCurriculumItems.mockResolvedValue([
      { id: "item-1", standardLessonId: null },
      { id: "item-2", standardLessonId: "std-draft" },
      { id: "item-3", standardLessonId: "std-missing" },
    ]);
    getStandardLesson.mockImplementation(async (id: string) => (id === "std-draft" ? lesson(id, "pending") : null));

    const prepared = await prepareLessonPlanGeneration("class-1");

    expect(prepared.items).toEqual([]);
    expect(prepared.skipped).toEqual([
      { sessionId: "s1", sequenceNumber: 1, reason: SKIP_REASONS.noStandardLesson },
      { sessionId: "s2", sequenceNumber: 2, reason: SKIP_REASONS.notApproved },
      { sessionId: "s3", sequenceNumber: 3, reason: SKIP_REASONS.notApproved },
    ]);
  });

  test("throws when the class does not exist", async () => {
    getClass.mockResolvedValue(null);
    await expect(prepareLessonPlanGeneration("missing")).rejects.toThrow("CLASS_NOT_FOUND");
  });
});

describe("runLessonPlanGeneration", () => {
  const item = (id: string, sequenceNumber: number) => ({
    session: session(id, sequenceNumber),
    values: { title: id } as never,
    links: { sourceStandardLessonId: "std-a", curriculumItemId: `item-${sequenceNumber}` },
  });

  test("creates each draft with links and reports progress", async () => {
    createLessonPlan.mockResolvedValue("plan");
    const onProgress = vi.fn();

    const result = await runLessonPlanGeneration({ items: [item("s1", 1), item("s2", 2)], skipped: [] }, "teacher-1", onProgress);

    expect(result.created).toBe(2);
    expect(createLessonPlan).toHaveBeenCalledWith({ title: "s1" }, "teacher-1", null, { sourceStandardLessonId: "std-a", curriculumItemId: "item-1" });
    expect(onProgress).toHaveBeenLastCalledWith(2, 2);
  });

  test("keeps going when one session fails and merges prepare-time skips", async () => {
    createLessonPlan
      .mockRejectedValueOnce(new Error("SESSION_ALREADY_HAS_LESSON_PLAN"))
      .mockRejectedValueOnce(new Error("permission-denied"))
      .mockResolvedValueOnce("plan");
    const earlier = { sessionId: "s0", sequenceNumber: 0, reason: SKIP_REASONS.notApproved };

    const result = await runLessonPlanGeneration(
      { items: [item("s1", 1), item("s2", 2), item("s3", 3)], skipped: [earlier] },
      "teacher-1",
    );

    expect(result.created).toBe(1);
    expect(result.skipped).toEqual([
      earlier,
      { sessionId: "s1", sequenceNumber: 1, reason: SKIP_REASONS.alreadyHasPlan },
      { sessionId: "s2", sequenceNumber: 2, reason: "Lỗi: permission-denied" },
    ]);
  });
});

describe("loadSessionDraft", () => {
  test("returns prefill values from the approved standard lesson", async () => {
    getCourseCurriculumItem.mockResolvedValue({ id: "item-1", standardLessonId: "std-a" });
    getStandardLesson.mockResolvedValue(lesson("std-a"));

    const draft = await loadSessionDraft(session("s1", 1) as never, klass as never);

    expect(draft?.sourceTitle).toBe("Bài std-a");
    expect(draft?.values.sessionId).toBe("s1");
    expect(draft?.createLinks).toEqual({ sessionId: "s1", links: { sourceStandardLessonId: "std-a", curriculumItemId: "item-1" } });
  });

  test("returns null for unapproved lessons, missing links, or read errors", async () => {
    getCourseCurriculumItem.mockResolvedValue({ id: "item-1", standardLessonId: "std-a" });
    getStandardLesson.mockResolvedValue(lesson("std-a", "draft"));
    expect(await loadSessionDraft(session("s1", 1) as never, klass as never)).toBeNull();

    expect(await loadSessionDraft(session("s1", 1, { curriculumItemId: null }) as never, klass as never)).toBeNull();

    getCourseCurriculumItem.mockRejectedValue(new Error("offline"));
    expect(await loadSessionDraft(session("s1", 1) as never, klass as never)).toBeNull();
  });
});

describe("summarizeSkipped", () => {
  test("groups skipped sessions by reason", () => {
    expect(summarizeSkipped([
      { sessionId: "a", sequenceNumber: 1, reason: SKIP_REASONS.notApproved },
      { sessionId: "b", sequenceNumber: 2, reason: SKIP_REASONS.notApproved },
      { sessionId: "c", sequenceNumber: 3, reason: SKIP_REASONS.alreadyHasPlan },
    ])).toBe("2 buổi: Bài chuẩn chưa được duyệt; 1 buổi: Buổi đã có giáo án");
    expect(summarizeSkipped([])).toBe("");
  });
});
```

- [ ] **Step 3: Chạy test, phải FAIL**

Run: `npx vitest run src/services/firestore/lessonPlanGeneration.test.ts`
Expected: FAIL, `Failed to resolve import "@/services/firestore/lessonPlanGeneration"`.

- [ ] **Step 4: Cài đặt**

`src/services/firestore/lessonPlanGeneration.ts`:

```ts
import { getClass } from "@/services/firestore/classes";
import { getCourseCurriculumItem, listCourseCurriculumItems } from "@/services/firestore/courseCurricula";
import { createLessonPlan, type LessonPlanLinks } from "@/services/firestore/lessonPlans";
import { listSessionsByClass } from "@/services/firestore/sessions";
import { getStandardLesson } from "@/services/firestore/standardLessons";
import { standardLessonToDraft, type SessionCreateLinks } from "@/utils/standardLessonToDraft";
import type { LessonPlanFormValues } from "@/schemas/lessonPlan";
import type { ClassDoc, SessionDoc, StandardLessonDoc } from "@/types/academic";

type Session = SessionDoc & { id: string };
type StandardLesson = StandardLessonDoc & { id: string };

export const SKIP_REASONS = {
  noStandardLesson: "Buổi chưa gắn bài chuẩn",
  notApproved: "Bài chuẩn chưa được duyệt",
  alreadyHasPlan: "Buổi đã có giáo án",
} as const;

export interface GenerationSkip { sessionId: string; sequenceNumber: number | null; reason: string }
export interface GenerationItem { session: Session; values: LessonPlanFormValues; links: LessonPlanLinks }
export interface PreparedGeneration { items: GenerationItem[]; skipped: GenerationSkip[] }

// Lay toan bo buoi cua lop: listSessionsByClass bat buoc khoang thoi gian.
const ALL_TIME_FROM = new Date(2000, 0, 1);
const ALL_TIME_TO = new Date(2100, 0, 1);

function skip(session: Session, reason: string): GenerationSkip {
  return { sessionId: session.id, sequenceNumber: session.sequenceNumber ?? null, reason };
}

export async function prepareLessonPlanGeneration(classId: string): Promise<PreparedGeneration> {
  const klass = await getClass(classId);
  if (!klass) throw new Error("CLASS_NOT_FOUND");

  const sessions = (await listSessionsByClass(classId, ALL_TIME_FROM, ALL_TIME_TO, 200))
    .filter((session) => session.status === "scheduled" && !session.lessonPlanId && !!session.curriculumItemId)
    .sort((a, b) => (a.sequenceNumber ?? 0) - (b.sequenceNumber ?? 0));

  const versions = [...new Set(sessions.map((session) => session.curriculumVersion).filter((value): value is number => typeof value === "number"))];
  const itemGroups = await Promise.all(versions.map((version) => listCourseCurriculumItems(klass.courseId, version)));
  const itemById = new Map(itemGroups.flat().map((item) => [item.id, item]));

  // Moi bai chuan chi doc 1 lan (quota Spark).
  const lessonCache = new Map<string, Promise<StandardLesson | null>>();
  const readLesson = (id: string) => {
    if (!lessonCache.has(id)) lessonCache.set(id, getStandardLesson(id));
    return lessonCache.get(id) as Promise<StandardLesson | null>;
  };

  const prepared: PreparedGeneration = { items: [], skipped: [] };
  for (const session of sessions) {
    const item = itemById.get(session.curriculumItemId as string);
    if (!item?.standardLessonId) {
      prepared.skipped.push(skip(session, SKIP_REASONS.noStandardLesson));
      continue;
    }
    const lesson = await readLesson(item.standardLessonId);
    if (!lesson || lesson.approvalStatus !== "approved") {
      prepared.skipped.push(skip(session, SKIP_REASONS.notApproved));
      continue;
    }
    prepared.items.push({
      session,
      values: standardLessonToDraft(lesson, session, klass),
      links: { sourceStandardLessonId: lesson.id, curriculumItemId: item.id },
    });
  }
  return prepared;
}

export async function runLessonPlanGeneration(
  prepared: PreparedGeneration,
  actorUid: string,
  onProgress?: (done: number, total: number) => void,
): Promise<{ created: number; skipped: GenerationSkip[] }> {
  const skipped = [...prepared.skipped];
  let created = 0;
  const total = prepared.items.length;
  // Chay tuan tu: moi buoi la 1 transaction rieng, loi 1 buoi khong chan buoi khac.
  for (const [index, item] of prepared.items.entries()) {
    try {
      await createLessonPlan(item.values, actorUid, null, item.links);
      created += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      skipped.push(skip(item.session, message === "SESSION_ALREADY_HAS_LESSON_PLAN" ? SKIP_REASONS.alreadyHasPlan : `Lỗi: ${message}`));
    }
    onProgress?.(index + 1, total);
  }
  return { created, skipped };
}

export async function loadSessionDraft(
  session: Session,
  klass: ClassDoc & { id: string },
): Promise<{ values: LessonPlanFormValues; createLinks: SessionCreateLinks; sourceTitle: string } | null> {
  if (!session.curriculumItemId) return null;
  try {
    const item = await getCourseCurriculumItem(session.curriculumItemId);
    if (!item?.standardLessonId) return null;
    const lesson = await getStandardLesson(item.standardLessonId);
    if (!lesson || lesson.approvalStatus !== "approved") return null;
    return {
      values: standardLessonToDraft(lesson, session, klass),
      createLinks: { sessionId: session.id, links: { sourceStandardLessonId: lesson.id, curriculumItemId: item.id } },
      sourceTitle: lesson.title,
    };
  } catch {
    // Dien san la tien ich; doc loi thi mo form trong nhu cu.
    return null;
  }
}

export function summarizeSkipped(skipped: GenerationSkip[]): string {
  const counts = new Map<string, number>();
  skipped.forEach((item) => counts.set(item.reason, (counts.get(item.reason) ?? 0) + 1));
  return [...counts.entries()].map(([reason, count]) => `${count} buổi: ${reason}`).join("; ");
}
```

- [ ] **Step 5: Chạy test, phải PASS**

Run: `npx vitest run src/services/firestore/lessonPlanGeneration.test.ts`
Expected: PASS (10 test).

- [ ] **Step 6: Typecheck**

Run: `npx tsc --noEmit -p tsconfig.app.json`
Expected: không có lỗi.

- [ ] **Step 7: Commit**

```bash
git add src/services/firestore/courseCurricula.ts src/services/firestore/lessonPlanGeneration.ts src/services/firestore/lessonPlanGeneration.test.ts
git commit -m "feat(lesson-plans): service tao nhap giao an tu khung chuong trinh"
```

---

### Task 4: Điền sẵn khi soạn giáo án cho một buổi

**Files:**
- Modify: `src/features/lesson-plans/components/LessonPlanForm.tsx` (props dòng 37–41, `saveMutation` dòng 181–192, mở thẻ `<form>` dòng 256)
- Modify: `src/features/lesson-plans/pages/LessonPlansPage.tsx`

**Interfaces:**
- Consumes: `loadSessionDraft` (Task 3); `pickCreateLinks` và `SessionCreateLinks` (Task 2); `createLessonPlan(..., links)` (Task 1).
- Produces: `LessonPlanForm` nhận thêm 2 props tùy chọn `createLinks?: SessionCreateLinks | null` và `prefillNotice?: string`.

- [ ] **Step 1: Thêm props vào `LessonPlanForm`**

Thêm import:

```ts
import { pickCreateLinks, type SessionCreateLinks } from "@/utils/standardLessonToDraft";
```

Thay interface props:

```ts
interface LessonPlanFormProps {
  /** Neu co gia tri => form o che do sua. */
  editingPlan?: (LessonPlanDoc & { id: string }) | null;
  onDone?: () => void;
  initialValues?: Partial<LessonPlanFormValues>;
  /** Lien ket khung chuong trinh khi form duoc dien san tu bai chuan. */
  createLinks?: SessionCreateLinks | null;
  prefillNotice?: string;
}
```

Đổi chữ ký component:

```ts
export function LessonPlanForm({ editingPlan, onDone, initialValues, createLinks, prefillNotice }: LessonPlanFormProps) {
```

Thay dòng `else await createLessonPlan(...)` trong `saveMutation.mutationFn`:

```ts
      else await createLessonPlan(values, firebaseUser?.uid ?? "unknown", driveAttachment, pickCreateLinks(createLinks, values.sessionId));
```

Ngay sau thẻ mở `<form onSubmit=… className="flex h-full min-h-0 flex-col">`, thêm:

```tsx
      {prefillNotice && !isEditing && (
        <p className="shrink-0 border-b border-primary-100 bg-primary-50 px-4 py-2 text-sm text-primary-800" role="status">
          {prefillNotice}
        </p>
      )}
```

- [ ] **Step 2: Nạp dữ liệu điền sẵn trong `LessonPlansPage`**

Thêm import:

```ts
import { useQuery } from "@tanstack/react-query";
import { listClasses } from "@/services/firestore/classes";
import { loadSessionDraft } from "@/services/firestore/lessonPlanGeneration";
```

Trong component, sau các `useState`, thêm:

```ts
  const { data: classes = [] } = useQuery({ queryKey: ["classes"], queryFn: listClasses });
  const sessionClass = initialSession ? classes.find((item) => item.id === initialSession.classId) ?? null : null;
  const prefill = useQuery({
    queryKey: ["lesson-plan-prefill", initialSession?.id],
    queryFn: () => loadSessionDraft(initialSession as InitialSession, sessionClass as NonNullable<typeof sessionClass>),
    enabled: !!initialSession?.curriculumItemId && !!sessionClass,
    staleTime: 0,
  });
  const prefillDraft = initialSession ? prefill.data ?? null : null;
```

Thay `formInitialValues` (giữ `useMemo` để tham chiếu ổn định):

```ts
  const formInitialValues = useMemo(() => (initialSession
    ? prefillDraft?.values ?? {
        classId: initialSession.classId,
        sessionId: initialSession.id,
        courseId: initialSession.courseId || null,
        isStandardLesson: false,
      }
    : activeWorkspace === "library"
    ? {
        isStandardLesson: true,
      }
    : undefined), [activeWorkspace, initialSession, prefillDraft]);
```

Thay phần `<LessonPlanForm … />` trong `<Modal>`:

```tsx
        {prefill.isLoading ? (
          <p className="p-6 text-sm text-neutral-500">Đang điền sẵn từ bài chuẩn…</p>
        ) : (
          <LessonPlanForm
            editingPlan={editingPlan}
            onDone={handleDone}
            createLinks={prefillDraft?.createLinks ?? null}
            {...(prefillDraft ? { prefillNotice: `Đã điền sẵn từ bài chuẩn: ${prefillDraft.sourceTitle}` } : {})}
            {...(formInitialValues ? { initialValues: formInitialValues } : {})}
          />
        )}
```

Form chỉ được render sau khi dữ liệu điền sẵn đã về. Nhờ vậy `LessonPlanForm` không phải reset hai lần và hộp "Khôi phục bản nháp?" không hiện hai lần.

- [ ] **Step 3: Chạy test liên quan + typecheck + lint**

Run: `npx vitest run src/features/lesson-plans src/utils && npx tsc --noEmit -p tsconfig.app.json && npx eslint src/features/lesson-plans src/utils --max-warnings 0`
Expected: PASS, không có lỗi hay cảnh báo.

- [ ] **Step 4: Kiểm tra trên trình duyệt**

Dùng `preview_start` (dev server từ `.claude/launch.json`; nếu chưa có thì tạo cấu hình `npm run dev`).
1. Đăng nhập tài khoản giáo viên test (seed/emulator của dự án).
2. Vào tab "Buổi dạy & Giáo án", bấm soạn giáo án cho một buổi thuộc lớp có khung chương trình gắn bài chuẩn đã duyệt.
3. Kiểm tra: form có dòng "Đã điền sẵn từ bài chuẩn: …", các hoạt động trùng với bài chuẩn.
4. Lưu, rồi kiểm tra trong console không có `permission-denied`.
5. Buổi không gắn khung: form trống, không có dòng thông báo.

- [ ] **Step 5: Commit**

```bash
git add src/features/lesson-plans/components/LessonPlanForm.tsx src/features/lesson-plans/pages/LessonPlansPage.tsx
git commit -m "feat(lesson-plans): dien san giao an tu bai chuan cua buoi hoc"
```

---

### Task 5: Nút "Tạo nháp từ khung chương trình" cho cả lớp

**Files:**
- Create: `src/features/lesson-plans/components/GenerateClassLessonPlansButton.tsx`
- Modify: `src/features/lesson-plans/components/TeachingSessionWorkspace.tsx` (trong `<FilterToolbar>`, khoảng dòng 125–136)

**Interfaces:**
- Consumes: `prepareLessonPlanGeneration`, `runLessonPlanGeneration`, `summarizeSkipped` (Task 3); `useConfirm` (`@/components/feedback/confirmContext`); `useToast` (`@/components/feedback/toastContext`); `invalidateLessonPlanQueries`, `invalidateSessionQueries` (`@/hooks/queryInvalidation`).
- Produces: `<GenerateClassLessonPlansButton classId: string />`.

- [ ] **Step 1: Tạo component**

`src/features/lesson-plans/components/GenerateClassLessonPlansButton.tsx`:

```tsx
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Wand2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useConfirm } from "@/components/feedback/confirmContext";
import { useToast } from "@/components/feedback/toastContext";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { invalidateLessonPlanQueries, invalidateSessionQueries } from "@/hooks/queryInvalidation";
import {
  prepareLessonPlanGeneration,
  runLessonPlanGeneration,
  summarizeSkipped,
} from "@/services/firestore/lessonPlanGeneration";

export function GenerateClassLessonPlansButton({ classId }: { classId: string }) {
  const { firebaseUser } = useAuth();
  const confirm = useConfirm();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  async function handleClick() {
    if (!firebaseUser || progress) return;
    setProgress({ done: 0, total: 0 });
    try {
      const prepared = await prepareLessonPlanGeneration(classId);
      if (prepared.items.length === 0) {
        showToast({
          title: "Không có buổi nào để tạo",
          description: summarizeSkipped(prepared.skipped) || "Mọi buổi đã có giáo án hoặc chưa gắn khung chương trình.",
          tone: "info",
        });
        return;
      }
      const accepted = await confirm({
        title: `Tạo ${prepared.items.length} bản nháp giáo án?`,
        message: "Nội dung lấy từ bài chuẩn đã duyệt trong khung chương trình. Giáo án được lưu ở dạng nháp, chưa hiển thị cho phụ huynh/học sinh.",
        confirmLabel: "Tạo nháp",
        tone: "primary",
      });
      if (!accepted) return;
      const result = await runLessonPlanGeneration(prepared, firebaseUser.uid, (done, total) => setProgress({ done, total }));
      await Promise.all([invalidateLessonPlanQueries(queryClient), invalidateSessionQueries(queryClient)]);
      showToast({
        title: `Đã tạo ${result.created} bản nháp giáo án`,
        description: result.skipped.length > 0
          ? `Bỏ qua ${result.skipped.length} buổi — ${summarizeSkipped(result.skipped)}`
          : "Mở từng buổi để chỉnh sửa trước khi dạy.",
        tone: result.created > 0 ? "success" : "info",
      });
    } catch (error) {
      showToast({
        title: "Không tạo được giáo án",
        description: error instanceof Error ? error.message : String(error),
        tone: "error",
      });
    } finally {
      setProgress(null);
    }
  }

  const label = !progress
    ? "Tạo nháp từ khung chương trình"
    : progress.total > 0
      ? `Đang tạo ${progress.done}/${progress.total}…`
      : "Đang kiểm tra…";

  return (
    <Button icon={<Wand2 size={16} />} disabled={!!progress} onClick={() => void handleClick()}>
      {label}
    </Button>
  );
}
```

- [ ] **Step 2: Gắn vào `TeachingSessionWorkspace`**

Thêm import:

```ts
import { GenerateClassLessonPlansButton } from "@/features/lesson-plans/components/GenerateClassLessonPlansButton";
```

Trong `<FilterToolbar label="Bộ lọc tiến độ giảng dạy" …>`, ngay sau `<FilterSelect id="workspace-class-filter" … />`, thêm:

```tsx
            {selectedClassId !== "all" && (
              <div className="flex items-end">
                <GenerateClassLessonPlansButton classId={selectedClassId} />
              </div>
            )}
```

- [ ] **Step 3: Typecheck + lint**

Run: `npx tsc --noEmit -p tsconfig.app.json && npx eslint src/features/lesson-plans --max-warnings 0`
Expected: không có lỗi.

- [ ] **Step 4: Kiểm tra trên trình duyệt**

1. Chọn một lớp có khung chương trình. Bấm nút → hộp xác nhận "Tạo N bản nháp giáo án?" hiện ra → bấm "Tạo nháp".
2. Nhãn nút đổi thành "Đang tạo X/N…"; chạy xong hiện toast "Đã tạo N bản nháp giáo án".
3. Bấm lại lần hai → toast "Không có buổi nào để tạo" (không tạo trùng).
4. Dùng `read_network_requests` / console để xác nhận không có lỗi `permission-denied`.
5. Chọn "Tất cả lớp học" → nút ẩn.

- [ ] **Step 5: Commit**

```bash
git add src/features/lesson-plans/components/GenerateClassLessonPlansButton.tsx src/features/lesson-plans/components/TeachingSessionWorkspace.tsx
git commit -m "feat(lesson-plans): nut tao nhap giao an cho ca lop tu khung chuong trinh"
```

---

### Task 6: Parser các dòng Excel thành bài chuẩn

**Files:**
- Modify: `src/types/academic.ts` (thêm `StandardLessonInput` ngay sau `interface StandardLessonDoc`)
- Create: `src/constants/standardLessonImport.ts`
- Create: `src/features/lesson-plans/utils/standardLessonImport.ts`
- Test: `src/features/lesson-plans/utils/standardLessonImport.test.ts`

**Interfaces:**
- Produces:
  - `export type SheetCell = string | number | boolean | Date | null | undefined`
  - `StandardLessonInput` trong `src/types/academic.ts`: `export type StandardLessonInput = Omit<StandardLessonDoc, "approvalStatus" | "revision" | "createdBy" | "createdAt" | "updatedAt">`
  - `MAX_IMPORT_LESSONS = 300` trong `src/constants/standardLessonImport.ts`; parser re-export lại để test và modal import từ một chỗ
  - `export interface ImportIssue { row: number; message: string }` (`row: 0` nghĩa là lỗi chung của cả file)
  - `export interface StandardLessonImportResult { lessons: Array<{ row: number; subjectCode: string; input: StandardLessonInput }>; errors: ImportIssue[]; warnings: ImportIssue[]; duplicates: Array<{ row: number; title: string }> }`
  - `export const TEMPLATE_HEADERS: string[]` (14 tiêu đề, đúng thứ tự cột của file mẫu)
  - `parseStandardLessonRows(rows: SheetCell[][], subjects: Array<Pick<SubjectDoc, "code" | "status"> & { id: string }>, existing: Array<Pick<StandardLessonDoc, "title" | "subjectId">>): StandardLessonImportResult`

- [ ] **Step 1: Thêm type và hằng dùng chung**

Trong `src/types/academic.ts`, thêm ngay sau `interface StandardLessonDoc { … }`:

```ts
/** Du lieu bai chuan do nguoi dung nhap; cac truong con lai do service gan khi ghi. */
export type StandardLessonInput = Omit<StandardLessonDoc, "approvalStatus" | "revision" | "createdBy" | "createdAt" | "updatedAt">;
```

Tạo `src/constants/standardLessonImport.ts`:

```ts
/** <= 300 bai de 1 writeBatch (gioi han 500 thao tac) ghi tron ca file. */
export const MAX_IMPORT_LESSONS = 300;
```

Spec có nhắc việc dùng chung `activitySchema` nhưng plan bỏ: parser tự kiểm tra từng trường của hoạt động với thông báo lỗi kèm số dòng, nên không cần export `activitySchema`.

- [ ] **Step 2: Viết test lỗi**

`src/features/lesson-plans/utils/standardLessonImport.test.ts`:

```ts
import { describe, expect, test } from "vitest";
import { MAX_IMPORT_LESSONS, TEMPLATE_HEADERS, parseStandardLessonRows, type SheetCell } from "@/features/lesson-plans/utils/standardLessonImport";

const subjects = [
  { id: "toan", code: "TOAN", status: "active" as const },
  { id: "ly", code: "101", status: "active" as const },
  { id: "cu", code: "CU", status: "archived" as const },
];

/** Tao 1 dong theo TEMPLATE_HEADERS tu object { tieu de: gia tri }. */
function row(values: Record<string, SheetCell>): SheetCell[] {
  return TEMPLATE_HEADERS.map((header) => values[header] ?? null);
}

const lessonRow = (extra: Record<string, SheetCell> = {}) => row({
  "STT bài": 1,
  "Mã môn": "TOAN",
  "Tên bài": "Phân số",
  "Thời lượng (phút)": 60,
  "Mục tiêu kiến thức": "Hiểu phân số",
  "Bài tập về nhà": "Bài 1-3",
  "Tên hoạt động": "Khởi động",
  "Phút hoạt động": 10,
  "Nội dung": "Trò chơi",
  ...extra,
});
const activityRow = (name: SheetCell, minutes: SheetCell = 50) => row({ "Tên hoạt động": name, "Phút hoạt động": minutes });

describe("parseStandardLessonRows", () => {
  test("groups follow-up activity rows under the lesson above", () => {
    const result = parseStandardLessonRows([TEMPLATE_HEADERS, lessonRow(), activityRow("Bài mới")], subjects, []);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.lessons).toHaveLength(1);
    expect(result.lessons[0]).toMatchObject({
      row: 2,
      subjectCode: "TOAN",
      input: {
        title: "Phân số",
        subjectId: "toan",
        durationMinutes: 60,
        objectives: { knowledge: "Hiểu phân số", skills: "", attitude: "" },
        preparation: { teacher: "", student: "" },
        homework: "Bài 1-3",
        activities: [
          { name: "Khởi động", durationMinutes: 10, content: "Trò chơi", expectedOutcome: "" },
          { name: "Bài mới", durationMinutes: 50, content: "", expectedOutcome: "" },
        ],
      },
    });
  });

  test("recognises headers regardless of case, extra spaces and Unicode normalization", () => {
    const messyHeaders = TEMPLATE_HEADERS.map((header) => `  ${header.toUpperCase().normalize("NFD")} `);
    const result = parseStandardLessonRows([messyHeaders, lessonRow(), activityRow("Bài mới")], subjects, []);
    expect(result.errors).toEqual([]);
    expect(result.lessons).toHaveLength(1);
  });

  test("accepts numeric and date-typed cells without crashing", () => {
    const result = parseStandardLessonRows(
      [TEMPLATE_HEADERS, lessonRow({ "Mã môn": 101, "Nội dung": new Date("2026-01-02T00:00:00Z") }), activityRow("Bài mới")],
      subjects,
      [],
    );
    expect(result.errors).toEqual([]);
    expect(result.lessons[0].input.subjectId).toBe("ly");
    expect(typeof result.lessons[0].input.activities[0].content).toBe("string");
  });

  test("reports missing required columns once for the whole file", () => {
    const headers = TEMPLATE_HEADERS.filter((header) => header !== "Mã môn" && header !== "Tên bài");
    const result = parseStandardLessonRows([headers], subjects, []);
    expect(result.lessons).toEqual([]);
    expect(result.errors).toEqual([{ row: 0, message: "Thiếu cột bắt buộc: Mã môn, Tên bài" }]);
  });

  test("reports an empty file", () => {
    expect(parseStandardLessonRows([], subjects, []).errors).toEqual([{ row: 0, message: "File không có dữ liệu" }]);
    expect(parseStandardLessonRows([TEMPLATE_HEADERS], subjects, []).errors).toEqual([{ row: 0, message: "File không có bài nào" }]);
  });

  test("rejects unknown or archived subjects, bad title and bad duration", () => {
    const result = parseStandardLessonRows([
      TEMPLATE_HEADERS,
      lessonRow({ "STT bài": 1, "Mã môn": "HOA" }),
      lessonRow({ "STT bài": 2, "Mã môn": "CU" }),
      lessonRow({ "STT bài": 3, "Tên bài": "" }),
      lessonRow({ "STT bài": 4, "Thời lượng (phút)": 0 }),
      lessonRow({ "STT bài": 5, "Thời lượng (phút)": 45.5 }),
      lessonRow({ "STT bài": 6, "Tên bài": "x".repeat(161) }),
    ], subjects, []);
    expect(result.lessons).toEqual([]);
    expect(result.errors.map((error) => error.row)).toEqual([2, 3, 4, 5, 6, 7]);
    expect(result.errors[0].message).toBe("Dòng 2: mã môn \"HOA\" không tồn tại hoặc đã lưu trữ");
    expect(result.errors[3].message).toBe("Dòng 5: thời lượng phải là số nguyên từ 1 đến 600");
  });

  test("rejects an activity row before the first lesson, missing activity names and bad minutes", () => {
    const result = parseStandardLessonRows([
      TEMPLATE_HEADERS,
      activityRow("Mồ côi"),
      lessonRow(),
      activityRow(""),
      activityRow("Âm", -5),
    ], subjects, []);
    expect(result.lessons).toEqual([]);
    expect(result.errors).toEqual([
      { row: 2, message: "Dòng 2: có hoạt động nhưng chưa có STT bài ở dòng trên" },
      { row: 4, message: "Dòng 4: thiếu tên hoạt động" },
      { row: 5, message: "Dòng 5: phút hoạt động phải là số nguyên không âm" },
    ]);
  });

  test("rejects a repeated lesson number", () => {
    const result = parseStandardLessonRows([TEMPLATE_HEADERS, lessonRow(), lessonRow({ "Tên bài": "Khác" })], subjects, []);
    expect(result.lessons).toHaveLength(1);
    expect(result.errors).toEqual([{ row: 3, message: "Dòng 3: STT bài \"1\" bị trùng" }]);
  });

  test("skips duplicates of the library and of earlier lessons in the file", () => {
    const result = parseStandardLessonRows([
      TEMPLATE_HEADERS,
      lessonRow({ "STT bài": 1, "Tên bài": "Phân Số" }),
      lessonRow({ "STT bài": 2, "Tên bài": "Hình học" }),
      lessonRow({ "STT bài": 3, "Tên bài": "hình học" }),
    ], subjects, [{ title: "phân số", subjectId: "toan" }]);
    expect(result.lessons.map((lesson) => lesson.input.title)).toEqual(["Hình học"]);
    expect(result.duplicates).toEqual([{ row: 2, title: "Phân Số" }, { row: 4, title: "hình học" }]);
  });

  test("warns but keeps the lesson when activity minutes differ from the duration", () => {
    const result = parseStandardLessonRows([TEMPLATE_HEADERS, lessonRow({ "Thời lượng (phút)": 90 })], subjects, []);
    expect(result.lessons).toHaveLength(1);
    expect(result.warnings).toEqual([{ row: 2, message: "Dòng 2: tổng phút hoạt động (10) khác thời lượng bài (90)" }]);
  });

  test("ignores fully empty rows and treats empty activity minutes as 0", () => {
    const result = parseStandardLessonRows([TEMPLATE_HEADERS, lessonRow({ "Phút hoạt động": null, "Thời lượng (phút)": 1 }), row({}), activityRow("Tiếp", null)], subjects, []);
    expect(result.errors).toEqual([]);
    expect(result.lessons[0].input.activities.map((activity) => activity.durationMinutes)).toEqual([0, 0]);
  });

  test(`refuses files with more than ${MAX_IMPORT_LESSONS} lessons`, () => {
    const rows: SheetCell[][] = [TEMPLATE_HEADERS];
    for (let index = 1; index <= MAX_IMPORT_LESSONS + 1; index += 1) rows.push(lessonRow({ "STT bài": index, "Tên bài": `Bài ${index}` }));
    const result = parseStandardLessonRows(rows, subjects, []);
    expect(result.lessons).toEqual([]);
    expect(result.errors).toEqual([{ row: 0, message: `File có ${MAX_IMPORT_LESSONS + 1} bài, vượt giới hạn ${MAX_IMPORT_LESSONS} bài mỗi lần nhập` }]);
  });
});
```

- [ ] **Step 3: Chạy test, phải FAIL**

Run: `npx vitest run src/features/lesson-plans/utils/standardLessonImport.test.ts`
Expected: FAIL, `Failed to resolve import "@/features/lesson-plans/utils/standardLessonImport"`.

- [ ] **Step 4: Cài đặt**

`src/features/lesson-plans/utils/standardLessonImport.ts`:

```ts
import { MAX_IMPORT_LESSONS } from "@/constants/standardLessonImport";
import type { StandardLessonDoc, StandardLessonInput, SubjectDoc } from "@/types/academic";

export { MAX_IMPORT_LESSONS };
export type SheetCell = string | number | boolean | Date | null | undefined;
export interface ImportIssue { row: number; message: string }
export interface StandardLessonImportResult {
  lessons: Array<{ row: number; subjectCode: string; input: StandardLessonInput }>;
  errors: ImportIssue[];
  warnings: ImportIssue[];
  duplicates: Array<{ row: number; title: string }>;
}

const COLUMNS = {
  lessonNo: "STT bài",
  subjectCode: "Mã môn",
  title: "Tên bài",
  duration: "Thời lượng (phút)",
  knowledge: "Mục tiêu kiến thức",
  skills: "Mục tiêu kỹ năng",
  attitude: "Mục tiêu thái độ",
  teacherPrep: "Chuẩn bị GV",
  studentPrep: "Chuẩn bị HS",
  homework: "Bài tập về nhà",
  activityName: "Tên hoạt động",
  activityMinutes: "Phút hoạt động",
  activityContent: "Nội dung",
  activityOutcome: "Kết quả mong đợi",
} as const;
type ColumnKey = keyof typeof COLUMNS;

export const TEMPLATE_HEADERS: string[] = Object.values(COLUMNS);
const REQUIRED: ColumnKey[] = ["lessonNo", "subjectCode", "title", "duration", "activityName"];

function normalize(value: string): string {
  return value.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
}

function text(cell: SheetCell): string {
  if (cell === null || cell === undefined) return "";
  if (cell instanceof Date) return cell.toISOString().slice(0, 10);
  return String(cell).trim();
}

/** null = khong phai so nguyen. */
function integer(cell: SheetCell): number | null {
  const raw = text(cell);
  if (raw === "") return null;
  const value = Number(raw);
  return Number.isInteger(value) ? value : null;
}

interface LessonGroup {
  row: number;
  lessonNo: string;
  cells: SheetCell[];
  activities: StandardLessonInput["activities"];
  errors: ImportIssue[];
}

export function parseStandardLessonRows(
  rows: SheetCell[][],
  subjects: Array<Pick<SubjectDoc, "code" | "status"> & { id: string }>,
  existing: Array<Pick<StandardLessonDoc, "title" | "subjectId">>,
): StandardLessonImportResult {
  const result: StandardLessonImportResult = { lessons: [], errors: [], warnings: [], duplicates: [] };
  if (rows.length === 0) {
    result.errors.push({ row: 0, message: "File không có dữ liệu" });
    return result;
  }

  const headerIndex = new Map(rows[0].map((cell, index) => [normalize(text(cell)), index]));
  const columnIndex = Object.fromEntries(
    (Object.keys(COLUMNS) as ColumnKey[]).map((key) => [key, headerIndex.get(normalize(COLUMNS[key])) ?? -1]),
  ) as Record<ColumnKey, number>;
  const missing = REQUIRED.filter((key) => columnIndex[key] < 0).map((key) => COLUMNS[key]);
  if (missing.length > 0) {
    result.errors.push({ row: 0, message: `Thiếu cột bắt buộc: ${missing.join(", ")}` });
    return result;
  }
  const cellOf = (cells: SheetCell[], key: ColumnKey) => (columnIndex[key] < 0 ? null : cells[columnIndex[key]]);

  // Gom dong: dong co "STT bai" mo bai moi, cac dong sau la hoat dong cua bai do.
  const groups: LessonGroup[] = [];
  const seenLessonNos = new Set<string>();
  let current: LessonGroup | null = null;
  rows.slice(1).forEach((cells, index) => {
    const rowNumber = index + 2;
    if (cells.every((cell) => text(cell) === "")) return;
    const lessonNo = text(cellOf(cells, "lessonNo"));
    if (lessonNo) {
      current = { row: rowNumber, lessonNo, cells, activities: [], errors: [] };
      if (seenLessonNos.has(lessonNo)) current.errors.push({ row: rowNumber, message: `Dòng ${rowNumber}: STT bài "${lessonNo}" bị trùng` });
      seenLessonNos.add(lessonNo);
      groups.push(current);
    }
    if (!current) {
      result.errors.push({ row: rowNumber, message: `Dòng ${rowNumber}: có hoạt động nhưng chưa có STT bài ở dòng trên` });
      return;
    }
    const name = text(cellOf(cells, "activityName"));
    const minutesCell = cellOf(cells, "activityMinutes");
    const minutes = text(minutesCell) === "" ? 0 : integer(minutesCell);
    if (!name) current.errors.push({ row: rowNumber, message: `Dòng ${rowNumber}: thiếu tên hoạt động` });
    if (minutes === null || minutes < 0) current.errors.push({ row: rowNumber, message: `Dòng ${rowNumber}: phút hoạt động phải là số nguyên không âm` });
    current.activities.push({
      name,
      durationMinutes: minutes ?? 0,
      content: text(cellOf(cells, "activityContent")),
      expectedOutcome: text(cellOf(cells, "activityOutcome")),
    });
  });

  if (groups.length > MAX_IMPORT_LESSONS) {
    return {
      ...result,
      errors: [{ row: 0, message: `File có ${groups.length} bài, vượt giới hạn ${MAX_IMPORT_LESSONS} bài mỗi lần nhập` }],
    };
  }
  if (groups.length === 0 && result.errors.length === 0) {
    result.errors.push({ row: 0, message: "File không có bài nào" });
    return result;
  }

  const subjectByCode = new Map(subjects.filter((subject) => subject.status === "active").map((subject) => [normalize(subject.code), subject.id]));
  const seenKeys = new Set(existing.map((lesson) => `${lesson.subjectId}::${normalize(lesson.title)}`));

  for (const group of groups) {
    const { row, cells } = group;
    const subjectCode = text(cellOf(cells, "subjectCode"));
    const subjectId = subjectByCode.get(normalize(subjectCode));
    const title = text(cellOf(cells, "title"));
    const duration = integer(cellOf(cells, "duration"));
    const homework = text(cellOf(cells, "homework"));
    const errors = [...group.errors];
    if (!subjectId) errors.unshift({ row, message: `Dòng ${row}: mã môn "${subjectCode}" không tồn tại hoặc đã lưu trữ` });
    if (title.length < 1 || title.length > 160) errors.push({ row, message: `Dòng ${row}: tên bài phải từ 1 đến 160 ký tự` });
    if (duration === null || duration < 1 || duration > 600) errors.push({ row, message: `Dòng ${row}: thời lượng phải là số nguyên từ 1 đến 600` });
    if (homework.length > 10000) errors.push({ row, message: `Dòng ${row}: bài tập về nhà vượt 10.000 ký tự` });
    if (errors.length > 0 || !subjectId || duration === null) {
      result.errors.push(...errors);
      continue;
    }

    const key = `${subjectId}::${normalize(title)}`;
    if (seenKeys.has(key)) {
      result.duplicates.push({ row, title });
      continue;
    }
    seenKeys.add(key);

    const totalMinutes = group.activities.reduce((sum, activity) => sum + activity.durationMinutes, 0);
    if (totalMinutes !== duration) {
      result.warnings.push({ row, message: `Dòng ${row}: tổng phút hoạt động (${totalMinutes}) khác thời lượng bài (${duration})` });
    }
    result.lessons.push({
      row,
      subjectCode,
      input: {
        title,
        subjectId,
        durationMinutes: duration,
        objectives: {
          knowledge: text(cellOf(cells, "knowledge")),
          skills: text(cellOf(cells, "skills")),
          attitude: text(cellOf(cells, "attitude")),
        },
        preparation: {
          teacher: text(cellOf(cells, "teacherPrep")),
          student: text(cellOf(cells, "studentPrep")),
        },
        activities: group.activities,
        homework,
      },
    });
  }
  return result;
}
```

Ghi chú: test "rejects unknown or archived subjects…" kỳ vọng mỗi bài lỗi chỉ sinh **một** lỗi ở đầu danh sách, theo thứ tự dòng. Mỗi dòng trong test đó chỉ sai đúng một điều kiện, nên `result.errors.map(e => e.row)` ra `[2..7]`.

- [ ] **Step 5: Chạy test, phải PASS**

Run: `npx vitest run src/features/lesson-plans/utils/standardLessonImport.test.ts`
Expected: PASS (12 test). Nếu test thứ tự lỗi FAIL, chỉ sửa thứ tự `push`/`unshift` trong `parseStandardLessonRows`, không sửa test.

- [ ] **Step 6: Commit**

```bash
git add src/types/academic.ts src/constants/standardLessonImport.ts src/features/lesson-plans/utils/standardLessonImport.ts src/features/lesson-plans/utils/standardLessonImport.test.ts
git commit -m "feat(lesson-plans): parser nhap bai chuan tu dong Excel"
```

---

### Task 7: Service ghi bài chuẩn hàng loạt

**Files:**
- Modify: `src/services/firestore/standardLessons.ts` (import `writeBatch`; thêm hàm sau `createStandardLesson`)
- Test: `src/services/firestore/standardLessons.import.test.ts`

**Interfaces:**
- Consumes: `StandardLessonInput` (`@/types/academic`) và `MAX_IMPORT_LESSONS` (`@/constants/standardLessonImport`), cả hai thêm ở Task 6.
- Produces: `importStandardLessons(lessons: StandardLessonInput[], createdBy: string): Promise<number>` (trả về số bài đã ghi).

- [ ] **Step 1: Viết test lỗi**

`src/services/firestore/standardLessons.import.test.ts`:

```ts
import { beforeEach, describe, expect, test, vi } from "vitest";

const { batchSet, batchCommit } = vi.hoisted(() => ({ batchSet: vi.fn(), batchCommit: vi.fn() }));

vi.mock("firebase/firestore", () => ({
  addDoc: vi.fn(),
  collection: vi.fn((_db, name: string) => name),
  doc: vi.fn((parent: string) => ({ parent })),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  limit: vi.fn(),
  orderBy: vi.fn(),
  query: vi.fn(),
  runTransaction: vi.fn(),
  serverTimestamp: vi.fn(() => "ts"),
  startAfter: vi.fn(),
  Timestamp: { now: vi.fn() },
  where: vi.fn(),
  writeBatch: vi.fn(() => ({ set: batchSet, commit: batchCommit })),
}));
vi.mock("@/services/firebase/firestoreClient", () => ({ db: {} }));

import { importStandardLessons } from "@/services/firestore/standardLessons";

const input = {
  title: "Phân số",
  subjectId: "toan",
  durationMinutes: 60,
  objectives: { knowledge: "", skills: "", attitude: "" },
  preparation: { teacher: "", student: "" },
  activities: [{ name: "Khởi động", durationMinutes: 10, content: "", expectedOutcome: "" }],
  homework: "",
};

beforeEach(() => {
  batchSet.mockReset();
  batchCommit.mockReset().mockResolvedValue(undefined);
});

describe("importStandardLessons", () => {
  test("writes every lesson as a draft in one atomic batch", async () => {
    const written = await importStandardLessons([input, { ...input, title: "Hình học" }], "teacher-1");

    expect(written).toBe(2);
    expect(batchCommit).toHaveBeenCalledTimes(1);
    expect(batchSet).toHaveBeenCalledTimes(2);
    expect(batchSet.mock.calls[0][1]).toEqual({
      ...input,
      approvalStatus: "draft",
      revision: 1,
      createdBy: "teacher-1",
      createdAt: "ts",
      updatedAt: "ts",
    });
  });

  test("does nothing for an empty list", async () => {
    expect(await importStandardLessons([], "teacher-1")).toBe(0);
    expect(batchCommit).not.toHaveBeenCalled();
  });

  test("refuses more than 300 lessons instead of splitting the batch", async () => {
    await expect(importStandardLessons(Array.from({ length: 301 }, () => input), "teacher-1")).rejects.toThrow("IMPORT_TOO_MANY_LESSONS");
    expect(batchCommit).not.toHaveBeenCalled();
  });

  test("propagates commit errors (nothing was written)", async () => {
    batchCommit.mockRejectedValue(new Error("permission-denied"));
    await expect(importStandardLessons([input], "teacher-1")).rejects.toThrow("permission-denied");
  });
});
```

- [ ] **Step 2: Chạy test, phải FAIL**

Run: `npx vitest run src/services/firestore/standardLessons.import.test.ts`
Expected: FAIL, `importStandardLessons is not a function` (hoặc không có export).

- [ ] **Step 3: Cài đặt**

Trong `src/services/firestore/standardLessons.ts`, thêm `writeBatch` vào danh sách import từ `"firebase/firestore"`, rồi thêm import và hàm sau `createStandardLesson`:

```ts
import { MAX_IMPORT_LESSONS } from "@/constants/standardLessonImport";
```

Thêm `StandardLessonInput` vào dòng `import type { … } from "@/types/academic"` sẵn có.

```ts
/** 1 batch duy nhat (<= 300 bai < gioi han 500 thao tac): nhap ca file hoac khong nhap gi. */
export async function importStandardLessons(lessons: StandardLessonInput[], createdBy: string): Promise<number> {
  if (lessons.length === 0) return 0;
  if (lessons.length > MAX_IMPORT_LESSONS) throw new Error("IMPORT_TOO_MANY_LESSONS");
  const batch = writeBatch(db);
  lessons.forEach((lesson) => {
    batch.set(doc(collection(db, COLLECTIONS.STANDARD_LESSONS)), {
      ...lesson,
      approvalStatus: "draft",
      revision: 1,
      createdBy,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });
  await batch.commit();
  return lessons.length;
}
```

- [ ] **Step 4: Chạy test, phải PASS**

Run: `npx vitest run src/services/firestore/standardLessons.import.test.ts src/services/firestore`
Expected: PASS, và các test service cũ không vỡ.

- [ ] **Step 5: Commit**

```bash
git add src/services/firestore/standardLessons.ts src/services/firestore/standardLessons.import.test.ts
git commit -m "feat(lesson-plans): ghi bai chuan nhap tu Excel bang mot writeBatch"
```

---

### Task 8: Dependency đọc Excel và file mẫu

**Files:**
- Modify: `package.json`, `package-lock.json` (thêm `read-excel-file`)
- Create: `scripts/build-standard-lesson-template.mjs`
- Create (sinh ra): `public/templates/mau-bai-chuan.xlsx`
- Test: `src/features/lesson-plans/utils/standardLessonTemplate.test.ts`

**Interfaces:**
- Consumes: `TEMPLATE_HEADERS` và `parseStandardLessonRows` (Task 6).
- Produces: file tĩnh có URL `/templates/mau-bai-chuan.xlsx`. Sheet 1 "Bai chuan" chỉ có dòng tiêu đề; sheet 2 "Vi du" có tiêu đề và 1 bài mẫu gồm 3 hoạt động, mã môn `TOAN`.

- [ ] **Step 1: Cài dependency (ghim đúng phiên bản)**

Run: `npm install read-excel-file@9.3.20 --save-exact`
Expected: `package.json` có `"read-excel-file": "9.3.20"`. Sau đó chạy `npm ls fflate` để xác nhận `fflate` có trong cây phụ thuộc; script ở Step 3 cần nó.

- [ ] **Step 2: Viết test lỗi (đọc ngược file mẫu)**

`src/features/lesson-plans/utils/standardLessonTemplate.test.ts`:

```ts
import path from "node:path";
import { describe, expect, test } from "vitest";
import readExcelFile from "read-excel-file/node";
import { TEMPLATE_HEADERS, parseStandardLessonRows, type SheetCell } from "@/features/lesson-plans/utils/standardLessonImport";

const TEMPLATE = path.resolve(__dirname, "../../../../public/templates/mau-bai-chuan.xlsx");

describe("public/templates/mau-bai-chuan.xlsx", () => {
  test("first sheet holds exactly the parser headers", async () => {
    const sheets = await readExcelFile(TEMPLATE);
    expect(sheets[0].data[0]).toEqual(TEMPLATE_HEADERS);
    expect(sheets[0].data).toHaveLength(1);
  });

  test("example sheet parses into one valid lesson", async () => {
    const sheets = await readExcelFile(TEMPLATE);
    const result = parseStandardLessonRows(sheets[1].data as SheetCell[][], [{ id: "toan", code: "TOAN", status: "active" }], []);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.lessons).toHaveLength(1);
    expect(result.lessons[0].input.activities).toHaveLength(3);
  });
});
```

Nếu kiểu trả về của `readExcelFile` trong `read-excel-file/node` v9 khác `[{ sheet, data }]`, mở `node_modules/read-excel-file/node/index.d.ts` để xem đúng chữ ký rồi sửa cách truy cập trong test. Mục tiêu của test giữ nguyên.

- [ ] **Step 3: Chạy test, phải FAIL**

Run: `npx vitest run src/features/lesson-plans/utils/standardLessonTemplate.test.ts`
Expected: FAIL vì không tìm thấy file `public/templates/mau-bai-chuan.xlsx`.

- [ ] **Step 4: Viết script sinh file mẫu**

`scripts/build-standard-lesson-template.mjs`:

```js
// Sinh public/templates/mau-bai-chuan.xlsx (xlsx toi gian, chuoi inline).
// fflate co san qua read-excel-file. Chay lai khi doi TEMPLATE_HEADERS; test standardLessonTemplate.test.ts bat lech.
import fs from "node:fs";
import path from "node:path";
import { strToU8, zipSync } from "fflate";

const HEADERS = [
  "STT bài", "Mã môn", "Tên bài", "Thời lượng (phút)",
  "Mục tiêu kiến thức", "Mục tiêu kỹ năng", "Mục tiêu thái độ",
  "Chuẩn bị GV", "Chuẩn bị HS", "Bài tập về nhà",
  "Tên hoạt động", "Phút hoạt động", "Nội dung", "Kết quả mong đợi",
];
const EXAMPLE = [
  HEADERS,
  [1, "TOAN", "Phân số", 90, "Hiểu khái niệm phân số", "Đọc, viết phân số", "Hứng thú học", "Bảng phụ, hình tròn chia phần", "Vở, bút màu", "Bài 1-3 trang 12", "Khởi động", 10, "Trò chơi chia bánh", "HS nhận ra phần bằng nhau"],
  [null, null, null, null, null, null, null, null, null, null, "Hình thành kiến thức", 50, "Giới thiệu tử số, mẫu số", "HS đọc, viết được phân số"],
  [null, null, null, null, null, null, null, null, null, null, "Luyện tập", 30, "Bài tập 1-5", "HS làm đúng 4/5 bài"],
];

const escapeXml = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const columnName = (index) => {
  let name = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
};
const sheetXml = (rows) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.map((row, r) => `<row r="${r + 1}">${row.map((value, c) => {
  if (value === null || value === undefined) return "";
  const ref = `${columnName(c)}${r + 1}`;
  return typeof value === "number"
    ? `<c r="${ref}"><v>${value}</v></c>`
    : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
}).join("")}</row>`).join("")}</sheetData></worksheet>`;

const files = {
  "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
  "_rels/.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Bai chuan" sheetId="1" r:id="rId1"/><sheet name="Vi du" sheetId="2" r:id="rId2"/></sheets></workbook>`,
  "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
  "xl/styles.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="1"><xf/></cellXfs></styleSheet>`,
  "xl/worksheets/sheet1.xml": sheetXml([HEADERS]),
  "xl/worksheets/sheet2.xml": sheetXml(EXAMPLE),
};

const output = path.resolve("public/templates/mau-bai-chuan.xlsx");
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, zipSync(Object.fromEntries(Object.entries(files).map(([name, xml]) => [name, strToU8(xml)]))));
console.log(`Wrote ${output}`);
```

Run: `node scripts/build-standard-lesson-template.mjs`
Expected: in ra `Wrote …\public\templates\mau-bai-chuan.xlsx`.

- [ ] **Step 5: Chạy test, phải PASS**

Run: `npx vitest run src/features/lesson-plans/utils/standardLessonTemplate.test.ts`
Expected: PASS (2 test).

- [ ] **Step 6: Mở thử file bằng Excel**

Mở `public/templates/mau-bai-chuan.xlsx` bằng Excel hoặc LibreOffice. Excel không được báo "file bị hỏng / cần sửa chữa", và tiếng Việt phải hiển thị đúng dấu. Nếu Excel báo lỗi, ghi lại nội dung thông báo; cách xử lý dự phòng là tạo file mẫu thủ công trong Excel với đúng 14 tiêu đề ở sheet 1 và bài mẫu ở sheet 2, rồi chạy lại test.

- [ ] **Step 7: Commit**

```bash
git add package.json package-lock.json scripts/build-standard-lesson-template.mjs public/templates/mau-bai-chuan.xlsx src/features/lesson-plans/utils/standardLessonTemplate.test.ts
git commit -m "feat(lesson-plans): file mau Excel cho nhap bai chuan + read-excel-file"
```

---

### Task 9: Modal "Nhập từ Excel" trong thư viện bài chuẩn

**Files:**
- Create: `src/features/lesson-plans/components/StandardLessonImportModal.tsx`
- Modify: `src/features/lesson-plans/components/StandardLessonLibrary.tsx` (khối nút "Soạn bài chuẩn" dòng 143–147, và cuối JSX)

**Interfaces:**
- Consumes: `parseStandardLessonRows`, `StandardLessonImportResult`, `SheetCell` (Task 6); `importStandardLessons` (Task 7); `listAllStandardLessons()` (standardLessons.ts:131); `listSubjects()` (subjects.ts:79); `Modal` (`@/components/ui/Modal`, props `open`, `onClose`, `size`, `title`).
- Produces: `<StandardLessonImportModal open: boolean; onClose: () => void />`.

- [ ] **Step 1: Tạo modal**

`src/features/lesson-plans/components/StandardLessonImportModal.tsx`:

```tsx
import { useState, type ChangeEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileUp } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/feedback/toastContext";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { parseStandardLessonRows, type SheetCell, type StandardLessonImportResult } from "@/features/lesson-plans/utils/standardLessonImport";
import { importStandardLessons, listAllStandardLessons } from "@/services/firestore/standardLessons";
import { listSubjects } from "@/services/firestore/subjects";

const MAX_FILE_BYTES = 2 * 1024 * 1024;

export function StandardLessonImportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { firebaseUser } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [fileError, setFileError] = useState<string | null>(null);
  const [result, setResult] = useState<StandardLessonImportResult | null>(null);
  const [reading, setReading] = useState(false);

  const { data: subjects = [] } = useQuery({ queryKey: ["subjects"], queryFn: listSubjects, enabled: open });
  const existing = useQuery({ queryKey: ["standard-lessons", "all-for-import"], queryFn: () => listAllStandardLessons(), enabled: open });

  function close() {
    setResult(null);
    setFileError(null);
    onClose();
  }

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    setResult(null);
    setFileError(null);
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".xlsx")) return setFileError("Chỉ nhận file .xlsx");
    if (file.size > MAX_FILE_BYTES) return setFileError("File vượt quá 2 MB");
    setReading(true);
    try {
      // Tai luoi + ban universal: khong tao Web Worker (CSP default-src 'self').
      const { readSheet } = await import("read-excel-file/universal");
      const rows = (await readSheet(file)) as unknown as SheetCell[][];
      setResult(parseStandardLessonRows(rows, subjects, existing.data ?? []));
    } catch {
      setFileError("Không đọc được file Excel. Hãy dùng file mẫu và lưu ở định dạng .xlsx.");
    } finally {
      setReading(false);
    }
  }

  const importMutation = useMutation({
    mutationFn: () => importStandardLessons((result?.lessons ?? []).map((lesson) => lesson.input), firebaseUser?.uid ?? ""),
    onSuccess: (count) => {
      void queryClient.invalidateQueries({ queryKey: ["standard-lessons"] });
      showToast({ title: `Đã nhập ${count} bài chuẩn`, description: "Các bài ở trạng thái nháp — gửi duyệt để dùng trong khung chương trình.", tone: "success" });
      close();
    },
    onError: (error) => {
      showToast({ title: "Nhập thất bại, chưa có bài nào được ghi", description: error instanceof Error ? error.message : String(error), tone: "error" });
    },
  });

  const lessonCount = result?.lessons.length ?? 0;
  const rowErrorCount = result?.errors.filter((error) => error.row > 0).length ?? 0;
  const fileLevelError = result?.errors.find((error) => error.row === 0);
  const ready = !!subjects.length && existing.isSuccess;

  return (
    <Modal open={open} onClose={close} size="2xl" title="Nhập bài chuẩn từ Excel">
      <div className="space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-3">
          <a href="/templates/mau-bai-chuan.xlsx" download className="inline-flex items-center gap-2 text-sm font-semibold text-primary-700 hover:underline">
            <Download size={16} /> Tải file mẫu
          </a>
          <label className={`inline-flex cursor-pointer items-center gap-2 rounded-input border border-neutral-300 px-3 py-2 text-sm font-semibold ${ready ? "" : "pointer-events-none opacity-50"}`}>
            <FileUp size={16} /> {reading ? "Đang đọc file…" : "Chọn file .xlsx"}
            <input type="file" accept=".xlsx" className="sr-only" onChange={(event) => void handleFile(event)} disabled={!ready || reading} />
          </label>
          {!ready && <span className="text-xs text-neutral-500">Đang tải danh mục môn và thư viện…</span>}
        </div>

        {fileError && <p className="rounded-card bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{fileError}</p>}
        {fileLevelError && <p className="rounded-card bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{fileLevelError.message}</p>}

        {result && !fileLevelError && (
          <>
            <p className="text-sm text-neutral-700">
              <strong>{lessonCount}</strong> bài hợp lệ · <strong>{rowErrorCount}</strong> lỗi · <strong>{result.duplicates.length}</strong> trùng (bỏ qua) · <strong>{result.warnings.length}</strong> cảnh báo
            </p>
            {lessonCount > 0 && (
              <div className="max-h-64 overflow-auto rounded-card border border-neutral-200">
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 bg-neutral-50 text-xs text-neutral-500">
                    <tr><th className="px-3 py-2">Dòng</th><th className="px-3 py-2">Môn</th><th className="px-3 py-2">Tên bài</th><th className="px-3 py-2">Phút</th><th className="px-3 py-2">Hoạt động</th></tr>
                  </thead>
                  <tbody>
                    {result.lessons.map((lesson) => (
                      <tr key={lesson.row} className="border-t border-neutral-100">
                        <td className="px-3 py-1.5">{lesson.row}</td>
                        <td className="px-3 py-1.5">{lesson.subjectCode}</td>
                        <td className="px-3 py-1.5">✓ {lesson.input.title}</td>
                        <td className="px-3 py-1.5">{lesson.input.durationMinutes}</td>
                        <td className="px-3 py-1.5">{lesson.input.activities.length}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {[
              { items: result.errors.map((error) => `✗ ${error.message}`), tone: "text-red-700" },
              { items: result.warnings.map((warning) => `⚠ ${warning.message}`), tone: "text-amber-700" },
              { items: result.duplicates.map((duplicate) => `Dòng ${duplicate.row}: "${duplicate.title}" đã có trong thư viện, bỏ qua`), tone: "text-neutral-500" },
            ].filter((group) => group.items.length > 0).map((group) => (
              <ul key={group.tone} className={`max-h-32 space-y-0.5 overflow-auto text-xs ${group.tone}`}>
                {group.items.map((item) => <li key={item}>{item}</li>)}
              </ul>
            ))}
          </>
        )}

        <div className="flex justify-end gap-2 border-t border-neutral-200 pt-4">
          <Button onClick={close}>Hủy</Button>
          <Button
            variant="primary"
            disabled={lessonCount === 0 || importMutation.isPending}
            loading={importMutation.isPending}
            onClick={() => importMutation.mutate()}
          >
            {`Nhập ${lessonCount} bài${rowErrorCount > 0 ? ` (bỏ qua ${rowErrorCount} dòng lỗi)` : ""}`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
```

Nếu TypeScript báo `readSheet` không nhận `File`: `File` kế thừa `Blob`, nên giữ nguyên cách gọi. Chỉ chỉnh cast kết quả theo `node_modules/read-excel-file/universal/index.d.ts`.

- [ ] **Step 2: Gắn vào thư viện**

Trong `StandardLessonLibrary.tsx`:
- Thêm import `FileUp` vào danh sách icon lấy từ `lucide-react`.
- Thêm `import { StandardLessonImportModal } from "@/features/lesson-plans/components/StandardLessonImportModal";`.
- Thêm state `const [importOpen, setImportOpen] = useState(false);`.

Thay khối nút "Soạn bài chuẩn" (dòng 143–147):

```tsx
        <div className="flex items-end gap-2">
          <Button onClick={() => setImportOpen(true)} className="flex items-center gap-2 w-full sm:w-auto">
            <FileUp className="h-4 w-4" /> Nhập từ Excel
          </Button>
          <Button onClick={onCreateNew} variant="primary" className="flex items-center gap-2 w-full sm:w-auto">
            <Plus className="h-4 w-4" /> Soạn bài chuẩn
          </Button>
        </div>
```

Ngay trước `{/* Confirmation Dialog */}`, thêm:

```tsx
      <StandardLessonImportModal open={importOpen} onClose={() => setImportOpen(false)} />
```

- [ ] **Step 3: Typecheck + lint**

Run: `npx tsc --noEmit -p tsconfig.app.json && npx eslint src/features/lesson-plans --max-warnings 0`
Expected: không có lỗi.

- [ ] **Step 4: Kiểm tra trên trình duyệt**

1. Tab "Thư viện bài học chuẩn" → "Nhập từ Excel" → "Tải file mẫu" tải được file.
2. Copy dữ liệu sheet "Vi du" sang sheet 1, đổi mã môn thành mã của một môn có thật trong dữ liệu test, lưu file, rồi chọn file.
3. Bảng xem trước hiện 1 bài ✓ với 3 hoạt động.
4. Bấm "Nhập 1 bài" → toast thành công; bài mới hiện trong thư viện ở trạng thái nháp.
5. Chọn lại đúng file đó → bài hiện ở mục trùng, nút "Nhập 0 bài" bị khóa.
6. Chọn một file `.txt` đổi đuôi thành `.xlsx` → hiện "Không đọc được file Excel…".
7. `read_console_messages`: không có lỗi CSP (`Refused to create a worker`).
8. `read_network_requests`: không có request tải file lên đâu cả, chỉ có các lệnh ghi Firestore.

- [ ] **Step 5: Commit**

```bash
git add src/features/lesson-plans/components/StandardLessonImportModal.tsx src/features/lesson-plans/components/StandardLessonLibrary.tsx
git commit -m "feat(lesson-plans): modal nhap bai chuan tu Excel co buoc xem truoc"
```

---

### Task 10: Kiểm tra toàn bộ

**Files:** không tạo mới. Chỉ sửa `docs/quality-baseline.json` nếu ngân sách bundle bị vượt **và** người dùng đồng ý nâng.

- [ ] **Step 1: Toàn bộ test, lint, typecheck**

Run: `npm test && npm run lint && npm run typecheck`
Expected: tất cả PASS.

- [ ] **Step 2: Rules test**

Run: `npm run test:rules`
Expected: PASS, vì plan không sửa rules. Nếu có lỗi nằm trong các file đang sửa dở không liên quan (`firebase/tests/security-rules.test.ts`), ghi lại và báo người dùng, không sửa.

- [ ] **Step 3: Build + ngân sách bundle**

Run: `npm run build && npm run check:bundle-budget`
Expected:
- Build OK.
- `read-excel-file` nằm trong một chunk riêng, không nằm trong chunk chính. Kiểm tra bằng `ls -la dist/assets | sort -k5 -n | tail`, và chunk đó chỉ được tải khi người dùng chọn file.
- Ghi lại kích thước chunk này vào báo cáo.
- Nếu `check:bundle-budget` báo vượt ngân sách: **dừng lại và hỏi người dùng**, không tự sửa `bundleBudgetBytes`.

- [ ] **Step 4: Báo cáo**

Tổng hợp cho người dùng:
- Kết quả của từng lệnh ở Step 1–3.
- Kích thước chunk Excel.
- Ảnh chụp màn hình modal xem trước và toast tạo nháp.
- Những gì chưa kiểm tra được, ví dụ mở file mẫu bằng Excel thật nếu máy không có Excel.
