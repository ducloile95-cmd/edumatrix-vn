# Thiết kế: Tạo giáo án hàng loạt từ khung chương trình + Nhập bài chuẩn từ Excel

- Ngày: 2026-11-28
- Trạng thái: chờ duyệt
- Phạm vi: `src/features/lesson-plans`, `src/services/firestore` (lessonPlans, standardLessons)

## 1. Bối cảnh và mục tiêu

**Vấn đề:** giáo viên dạy cùng một khóa cho nhiều lớp và phải soạn lại giáo án cho từng buổi của mỗi lớp, dù nội dung gần như giống nhau.

**Hiện trạng code:**
- Khi tạo lớp, `createClass` (`services/firestore/classes.ts`) đã gắn buổi thứ N với `curriculumItemId` của bài thứ N trong khung chương trình đang dùng.
- Mỗi bài trong khung (`CourseCurriculumItemDoc`) có `standardLessonId`, trỏ tới một bài chuẩn.
- Liên kết này chưa được dùng: bấm "Soạn giáo án" cho một buổi vẫn mở form trống.
- App chưa có chức năng nhập file nào.

**Mục tiêu:**
- **A:** nội dung soạn một lần trong bài chuẩn, sau đó tạo bản nháp giáo án cho mọi buổi của mọi lớp với một thao tác.
- **C:** đưa nhanh giáo án cả khóa đang có trong Excel vào thư viện bài chuẩn để A dùng lại.

**Tiêu chí thành công:**
- Lớp mới thuộc khóa đã có khung chương trình và bài chuẩn đã duyệt: giáo viên bấm 1 nút là có nháp giáo án cho tất cả buổi chưa có giáo án.
- File Excel 50 bài nhập được vào thư viện sau một bước xem trước. Dòng lỗi được báo rõ số dòng và lý do.

## 2. Ràng buộc bắt buộc: Firebase Spark Plan

Theo `AI-AGENTS-GUIDE-EDUMATRIX-VN.md`, mục A4.1 và A14:
- Không dùng Cloud Functions, Firebase Storage hay bất kỳ tính năng nào cần gói Blaze.
- Mọi xử lý chạy trên trình duyệt. File Excel được đọc tại chỗ và không tải lên đâu cả.
- Firestore rules là lớp bảo vệ dữ liệu. Không thêm listener realtime cho danh sách giáo án.
- Mỗi thao tác phải có ước tính lượt đọc/ghi và nằm xa hạn mức ngày: 50.000 lượt đọc, 20.000 lượt ghi.

## 3. Phần A: Tạo giáo án từ khung chương trình

### 3.1 Hàm chuyển đổi (thuần logic)

`standardLessonToDraft(standardLesson, session, { courseId })` trả về `LessonPlanFormValues`:
- `title` = tên bài chuẩn. `objectives`, `preparation`, `activities` và `homework` được sao chép từ bài chuẩn.
- `classId` và `sessionId` lấy từ buổi học. `subjectId` lấy từ bài chuẩn, `courseId` lấy từ tham số.
- Luôn đặt `status: "draft"`, để app không ghi `lesson_plan_public` khi giáo viên chưa xem lại.
- Các trường còn lại lấy giá trị mặc định của form: `notesAfterTeaching: ""`, `attachmentUrl: null`, …

Vị trí: `src/features/lesson-plans/utils/standardLessonToDraft.ts`.

### 3.2 Ghi trường liên kết

`createLessonPlan(input, actorUid, driveAttachment?, links?)` nhận thêm tham số tùy chọn `links: { sourceStandardLessonId, curriculumItemId }` và ghi kèm vào document.
- `validLessonPlanData` trong rules đã cho phép hai trường này, nên **không sửa rules**.
- Các nơi gọi hiện có không truyền `links` nên giữ nguyên hành vi.

### 3.3 Soạn từng buổi: điền sẵn

- Trong `LessonPlansPage`, khi mở form cho một buổi có `curriculumItemId`: đọc bài trong khung (1 lượt đọc), rồi đọc bài chuẩn (1 lượt đọc).
- Nếu bài chuẩn có `approvalStatus === "approved"`, dùng `standardLessonToDraft` để tạo `formInitialValues`.
- Form hiện dòng "Đã điền sẵn từ bài chuẩn: {tên}". Giáo viên vẫn sửa tự do.
- Khi lưu, app truyền `links` để ghi hai trường liên kết.
- Buổi không gắn khung, bài trong khung chưa có bài chuẩn, bài chuẩn chưa duyệt, hoặc đọc lỗi: form trống như hiện nay. Không chặn thao tác.

### 3.4 Tạo cho cả lớp

Service mới `generateLessonPlansForClass(classId, actorUid, onProgress?)` trong `services/firestore/lessonPlans.ts`:

1. `listSessionsByClass(classId)`, rồi lọc các buổi có `status === "scheduled"`, `!lessonPlanId` và có `curriculumItemId`.
2. Đọc document lớp để lấy `courseId` (1 lượt đọc). Với mỗi `curriculumVersion` khác nhau trong các buổi đã lọc (thường chỉ có 1), lấy các bài trong khung bằng **1 truy vấn** (`listCourseCurriculumItems(courseId, version)`).
3. Đọc mỗi bài chuẩn **đúng 1 lần** (`getStandardLesson`), lưu trong `Map` dùng trong phạm vi một lần gọi.
4. Duyệt từng buổi theo thứ tự `sequenceNumber`:
   - Không có bài chuẩn, hoặc bài chuẩn chưa duyệt: đưa vào `skipped` kèm lý do.
   - Còn lại: gọi `createLessonPlan(standardLessonToDraft(...), actorUid, null, links)`.
   - Lỗi `SESSION_ALREADY_HAS_LESSON_PLAN` hoặc bất kỳ lỗi nào: ghi vào `skipped` rồi chạy tiếp các buổi khác.
   - Sau mỗi buổi gọi `onProgress(done, total)`.
5. Trả về `{ created: number, skipped: Array<{ sessionId, sequenceNumber, reason }> }`.

**Chạy lại an toàn:** transaction trong `createLessonPlan` đọc lại buổi học và từ chối khi buổi đã có `lessonPlanId`. Vì vậy bấm lại sau khi đóng tab giữa chừng sẽ chỉ tạo các buổi còn thiếu, không tạo trùng.

**Giao diện (`TeachingSessionWorkspace`):**
- Mỗi lớp có nút **"Tạo nháp từ khung chương trình (N buổi)"**, chỉ hiện khi N > 0. N được tính từ danh sách buổi đã tải sẵn, không đọc thêm.
- Bấm nút sẽ hiện hộp xác nhận qua `ConfirmProvider`.
- Trong lúc chạy, nút bị khóa và hiện "Đang tạo X/N…".
- Chạy xong thì hiện toast "Đã tạo X, bỏ qua Y" kèm lý do bỏ qua, rồi invalidate query danh sách giáo án **một lần**.

### 3.5 Quota (lớp 40 buổi)

| Bước | Lượt đọc | Lượt ghi |
|---|---|---|
| Danh sách buổi học | ~40 | 0 |
| Bài trong khung + bài chuẩn (mỗi bài đọc 1 lần) | ≤ 80 | 0 |
| Transaction cho mỗi buổi: đọc buổi, ghi giáo án, cập nhật buổi | 40 | 80 |
| **Tổng** | **~160** | **~80** |

### 3.6 Phân quyền

Dùng đúng rule `lesson_plans` create hiện có: admin, hoặc giáo viên được phân công lớp. Giáo viên không có quyền với lớp sẽ bị rules từ chối ở từng buổi; app báo lỗi đó trong `skipped`.

## 4. Phần C: Nhập bài chuẩn từ Excel

### 4.1 Luồng sử dụng

Tab "Thư viện bài chuẩn" có nút **"Nhập từ Excel"**, mở một modal:
1. Link tải file mẫu `public/templates/mau-bai-chuan.xlsx`. File tĩnh, tạo sẵn một lần.
2. Chọn file `.xlsx`, tối đa 2 MB; quá dung lượng thì từ chối trước khi đọc.
3. Bảng xem trước:
   - ✓ bài hợp lệ, kèm số hoạt động.
   - ✗ dòng lỗi, kèm "Dòng {n}: {lý do}".
   - ⚠ cảnh báo, không chặn nhập.
   - "Trùng, bỏ qua" cho bài đã có trong thư viện.
4. Bấm "Nhập N bài": ghi các bài hợp lệ, rồi hiện toast kết quả và invalidate query thư viện.

Rules đặt `allow delete: if false` cho `standard_lessons`, nên bài đã ghi không xóa được, chỉ lưu trữ được. Vì vậy **app chỉ ghi sau khi người dùng xác nhận ở bước xem trước**.

### 4.2 Định dạng file: 1 sheet, mỗi dòng là một hoạt động

App đọc sheet đầu tiên, dòng 1 là tiêu đề. Cột được nhận diện theo **tên tiêu đề**, không theo vị trí.

| Cột | Bắt buộc | Quy tắc |
|---|---|---|
| STT bài | ✓ ở dòng đầu mỗi bài | Đổi giá trị STT nghĩa là bắt đầu một bài mới |
| Mã môn | ✓ | Khớp `SubjectDoc.code` (không phân biệt hoa thường) của môn `status: "active"` |
| Tên bài | ✓ | 1–160 ký tự sau khi trim |
| Thời lượng (phút) | ✓ | Số nguyên 1–600 |
| Mục tiêu kiến thức / Mục tiêu kỹ năng / Mục tiêu thái độ | | Chữ |
| Chuẩn bị GV / Chuẩn bị HS | | Chữ |
| Bài tập về nhà | | Chữ, tối đa 10.000 ký tự |
| Tên hoạt động | ✓ ở mỗi dòng có dữ liệu | Mỗi bài cần ít nhất 1 hoạt động |
| Phút hoạt động | | Số nguyên ≥ 0; ô trống tính là 0 |
| Nội dung / Kết quả mong đợi | | Chữ |

**Quy tắc đọc:**
- Dòng có giá trị STT bài thì bắt đầu một bài mới. Các cột thông tin bài lấy từ dòng này; ở các dòng tiếp theo của cùng bài, các cột đó bị bỏ qua.
- Dòng trống hoàn toàn: bỏ qua.
- Dòng có tên hoạt động nhưng nằm trước dòng có STT bài đầu tiên: báo lỗi.
- Hai bài cùng STT trong một file: báo lỗi ở bài thứ hai.
- Thiếu cột bắt buộc ở tiêu đề: báo một lỗi chung cho cả file và không hiện bảng xem trước.
- Tổng phút các hoạt động khác thời lượng bài: chỉ cảnh báo.
- Trùng (cùng môn và tên bài, không phân biệt hoa thường, so với thư viện hiện có hoặc với bài khác trong file): bỏ qua, không tính là lỗi.
- Giới hạn 300 bài mỗi file; vượt quá thì báo lỗi chung.

### 4.3 Thành phần

- **`parseStandardLessonRows(rows, subjects, existingLessons)`** trong `src/features/lesson-plans/utils/standardLessonImport.ts`:
  - Hàm thuần, nhận mảng dòng thô (mảng 2 chiều giá trị ô).
  - Trả về `{ lessons: StandardLessonInput[], errors: { row, message }[], warnings: { row, message }[], duplicates: { row, title }[] }`.
  - Kiểm tra hoạt động bằng `activitySchema`, tách ra từ `schemas/lessonPlan.ts` để dùng chung.
- **Thư viện đọc Excel:** `read-excel-file`, giấy phép MIT, bản 9.3.20 cập nhật ngày 2026-11-19.
  - Chỉ gọi bằng `await import("read-excel-file")` khi người dùng chọn file, để thư viện nằm ở chunk riêng.
  - Khi triển khai, đo kích thước chunk sau build và ghi vào kế hoạch.
  - Không chọn `xlsx` (bản npm dừng ở 0.18.5, còn lỗ hổng chưa vá) và không chọn `exceljs` (quá nặng khi chỉ cần đọc).
- **`importStandardLessons(lessons, actorUid)`** trong `services/firestore/standardLessons.ts`:
  - Dùng `writeBatch`, tối đa 400 document mỗi batch.
  - Mỗi document có cùng dạng với `createStandardLesson`: `approvalStatus: "draft"`, `revision: 1` và `serverTimestamp()`.
  - Batch lỗi thì dừng và báo đã ghi được bao nhiêu bài (các batch trước đó đã ghi xong).
- **`StandardLessonImportModal`**: component mới, dùng `Modal`, `Button`, `ToastProvider` và `ConfirmProvider` có sẵn.

### 4.4 Quota (file 50 bài)

| Bước | Lượt đọc | Lượt ghi |
|---|---|---|
| Thư viện bài chuẩn để kiểm tra trùng (lấy từ cache React Query nếu có) | ≈ số bài trong thư viện | 0 |
| Danh mục môn học (lấy từ cache nếu có) | ≈ số môn | 0 |
| Ghi bài chuẩn | 0 | 50 |

### 4.5 Phân quyền

Dùng rule `standard_lessons` create hiện có: `isStaff()`, `createdBy == uid`, `approvalStatus == 'draft'`, `revision == 1`. **Không sửa rules.**

## 5. Xử lý lỗi

- **A:** lỗi ở từng buổi không làm dừng cả lần chạy, và mọi lỗi đều có lý do hiển thị cho người dùng. Lỗi khi đọc khung chương trình hoặc danh sách buổi thì dừng ngay và hiện `ErrorState`/toast.
- **C:**
  - File hỏng, sai định dạng hoặc không phải `.xlsx`: báo "Không đọc được file Excel", không hiện bảng xem trước.
  - Có lỗi ở một số dòng: vẫn cho nhập các bài hợp lệ, nhưng nút hiện rõ "Nhập N bài (bỏ qua M dòng lỗi)".

## 6. Kiểm thử

- `standardLessonToDraft`: chép đúng các trường, luôn `draft`, không mang trạng thái duyệt hay `revision` của bài chuẩn sang giáo án.
- `generateLessonPlansForClass` (mock service theo kiểu `lessonPlans.test.ts`):
  - bỏ qua buổi đã có giáo án và buổi không ở trạng thái `scheduled`;
  - bỏ qua bài chuẩn chưa duyệt;
  - mỗi bài chuẩn chỉ đọc 1 lần;
  - lỗi ở một buổi không làm dừng các buổi khác.
- `parseStandardLessonRows`: các dòng sau tự lấy thông tin bài, thiếu cột tiêu đề, STT trùng, mã môn sai hoặc môn đã lưu trữ, thời lượng ngoài khoảng 1–600, hoạt động trước bài đầu tiên, trùng với thư viện, vượt 300 bài, cảnh báo lệch tổng phút.
- `importStandardLessons`: chia batch đúng ở mốc 400; dữ liệu ghi qua được `validStandardLessonData`. Bổ sung test cho rule `standard_lessons` create trong `firebase/tests/security-rules.test.ts` nếu chưa có.

## 7. Ngoài phạm vi

- Nhập file Word, xuất ngược ra Excel.
- Tự duyệt hoặc duyệt hàng loạt bài chuẩn vừa nhập; vẫn dùng quy trình duyệt hiện có.
- Tự đưa bài vừa nhập vào khung chương trình.
- Đồng bộ ngược: sửa bài chuẩn không cập nhật các giáo án đã tạo trước đó.
- Hướng B (chép giáo án từ lớp khác).

## 8. Điều chỉnh khi lập kế hoạch (2026-11-28)

Các mục dưới đây được ưu tiên hơn nội dung tương ứng ở các phần trên:
- `standardLessonToDraft` đặt ở `src/utils/standardLessonToDraft.ts`, vì service không import từ `src/features`.
- `TeachingSessionWorkspace` chỉ tải các buổi trong khoảng −30/+14 ngày.
  - Nút "Tạo nháp từ khung chương trình" chỉ hiện khi đã chọn một lớp cụ thể.
  - N được tính khi bấm (`prepareLessonPlanGeneration`), rồi mới hiện hộp xác nhận "Tạo N bản nháp?".
- `importStandardLessons` dùng **một** `writeBatch`. Mỗi file tối đa 300 bài, dưới giới hạn 500 thao tác, nên lần nhập là nguyên tử và không cần chia batch 400.
- Không export `activitySchema`. Parser tự kiểm tra hoạt động, kèm số dòng trong thông báo lỗi.
- Thư viện đọc Excel dùng đường dẫn `read-excel-file/universal`. Bản `/browser` tạo Web Worker và có thể bị CSP `default-src 'self'` chặn.
- Sửa lỗi có sẵn: `createLessonPlan` / `updateLessonPlan` không ghi trường UI `isStandardLesson` lên Firestore nữa. Rules `validLessonPlanData` dùng `hasOnly` nên sẽ từ chối trường này.
- Bản nháp giáo án có `subjectId: null` khi môn của bài chuẩn không thuộc `subjectIds` của lớp, vì rules `lessonPlanLinksBelongTogether` sẽ từ chối.

## 9. Thứ tự triển khai

1. Phần A: 3.1 → 3.2 → 3.3 → 3.4. Phần này có giá trị riêng ngay khi xong.
2. Phần C: 4.3 (parser và test) → service ghi → modal → file mẫu.
