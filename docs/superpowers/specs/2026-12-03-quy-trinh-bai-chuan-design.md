# Thiết kế: Thứ tự, xét duyệt và quản lý bài chuẩn

- Ngày: 2026-12-03
- Trạng thái: người dùng đã duyệt ngày 2026-12-04 (kèm demo)
- Phạm vi: thư viện bài chuẩn, nhập Excel, ô chọn bài trong Chương trình khóa

## 1. Mục tiêu

- Bài xếp theo bộ giáo án, rồi theo STT từ bé đến lớn.
- Gửi duyệt, duyệt và trả về được nhiều bài một lần.
- Admin không phải gửi bài cho chính mình duyệt. Mặc định là **Duyệt luôn** (người dùng đã chốt).
- Xóa được bài nháp nhập nhầm. Tạm dừng và mở lại được bài đã duyệt.

**Đạt khi:** Admin nhập 4 file (192 bài), thấy đủ A 1→96 rồi B 1→96, và mọi bài đã duyệt mà không phải bấm từng bài.

**Không làm:** gắn tự động 96 bài vào khung khóa học; khôi phục bài lưu trữ; xóa hàng loạt; lịch sử duyệt.

## 2. Hiện trạng cần sửa

1. `importStandardLessons` bỏ STT. Các bài cùng lần nhập có cùng `updatedAt`, nên không có thứ tự ổn định.
2. `StandardLessonLibrary` chỉ đọc 100 bài, không có trang sau.
3. Mọi bài mới bắt buộc là `draft`, cả ở ứng dụng và Firestore rules.
4. **Lỗi có sẵn:** `LessonPlanForm` không gọi `createStandardLesson` và `updateStandardLesson`. Soạn hoặc sửa bài chuẩn bằng form đang đi nhầm sang `lesson_plans`.

## 3. Dữ liệu

Thêm vào `StandardLessonDoc`, đều không bắt buộc để bài cũ vẫn chạy:

| Trường | Giá trị | Dùng để |
|---|---|---|
| `programName` | chuỗi 1–80 ký tự | Tên bộ, ví dụ "TTH - Hệ A" |
| `sequenceNumber` | số nguyên 1–999, luôn đi cùng `programName` | STT trong bộ |
| `everApproved` | `true` hoặc không có | Chặn xóa bài từng được duyệt |

Thêm trạng thái `paused` vào `approvalStatus`.

Không trùng STT trong cùng môn và cùng bộ, không tính bài lưu trữ. Ứng dụng kiểm tra khi nhập và khi lưu form. Firestore rules không kiểm tra được điều này; hai người lưu cùng lúc vẫn có thể tạo STT trùng, nhưng không mất dữ liệu.

## 4. Sắp xếp và hiển thị

Một hàm `compareStandardLessons` dùng ở mọi nơi:

1. Môn, theo tên.
2. Bộ giáo án, theo tên; bài không có bộ đứng sau.
3. STT từ bé đến lớn (2 trước 10); bài không có STT đứng sau.
4. Tên bài, so sánh có nhận biết số.

Thư viện dùng `listAllStandardLessons`, rồi lọc và sắp xếp trên trình duyệt. Bài hiện theo từng dòng, gom theo bộ, STT ở đầu dòng, đúng demo `docs/demos/thu-vien-bai-chuan-demo-03-12-2026.html`. Thêm bộ lọc Bộ giáo án. Ô chọn bài trong Chương trình khóa dùng cùng thứ tự.

## 5. Nhập Excel

- File mẫu thêm cột **"Bộ giáo án"**, ngay sau "Mã môn". Cột này không bắt buộc.
- STT phải là số nguyên 1–999 nếu có tên bộ. Nếu không có tên bộ, STT chỉ dùng để gom dòng như trước và không được lưu.
- STT không được trùng **trong cùng môn và cùng bộ**. Một file được chứa hai bộ cùng có STT 1.
- Dòng có STT mở bài mới khi STT, môn hoặc bộ khác bài đang xét. Dòng kéo xuống giống cả ba vẫn thuộc bài cũ; ô môn hoặc bộ trống được coi là giống.
- STT trùng với bài đang có: báo lỗi ở bài đó.
- Trùng môn và tên bài: vẫn bỏ qua như hiện nay.
- Xem trước được xếp theo STT và hiện cột Bộ, STT.
- Admin thấy hai lựa chọn: **Duyệt luôn** (chọn sẵn) và **Lưu nháp**. Giáo viên luôn lưu nháp.
- Cả file vẫn được ghi trong một batch: ghi hết hoặc không ghi gì.
- Cập nhật 4 file giáo án A/B theo mẫu mới.

## 6. Soạn và sửa bằng form

- Bài chuẩn được lưu bằng `createStandardLesson` và `updateStandardLesson`.
- Form bài chuẩn có thêm ô Bộ giáo án và STT.
- Giáo viên có nút "Lưu nháp". Admin có nút "Lưu và duyệt" (nút chính) và "Lưu nháp".
- Sửa chỉ được khi bài đang là nháp. Với Admin, "Lưu và duyệt" đổi nội dung và trạng thái trong cùng một lần ghi.
- Bộ nhớ nháp tự động và dữ liệu giáo án lớp giữ nguyên cách hoạt động.

## 7. Quy tắc trạng thái

| Từ | Sang | Ai được làm |
|---|---|---|
| Tạo mới | Nháp | Giáo viên, Admin |
| Tạo mới | Đã duyệt | Admin |
| Nháp | Chờ duyệt | Người tạo, Admin |
| Nháp | Đã duyệt | Admin |
| Chờ duyệt | Đã duyệt / Nháp | Admin |
| Đã duyệt | Tạm dừng / Lưu trữ | Admin |
| Tạm dừng | Đã duyệt / Nháp / Lưu trữ | Admin |
| Lưu trữ | — | Không ai |

- Giao diện mới luôn ghi `everApproved: true` khi duyệt và khi rời Đã duyệt. Rules bắt buộc trường này khi tạo thẳng Đã duyệt, Nháp → Đã duyệt, và vào hoặc ra Tạm dừng. Rules chưa bắt buộc ở Chờ duyệt → Đã duyệt và Đã duyệt → Lưu trữ để giao diện cũ vẫn chạy. Bài cũ vẫn được bảo vệ, vì muốn về Nháp phải qua Tạm dừng.
- `everApproved` không được bỏ khi đã là `true`.
- Chỉ bài Đã duyệt mới được gắn vào khung hoặc tạo giáo án lớp. Mã hiện tại đã kiểm tra điều này.
- Giáo án lớp đã tạo là bản sao, không bị ảnh hưởng.
- Trước khi Tạm dừng hoặc Lưu trữ, ứng dụng tìm trong `course_curriculum_items` theo `standardLessonId`. Nếu có, hiện tên các khóa và cho Admin chọn tiếp tục hay hủy. Nếu không đọc được, không cho tiếp tục.

## 8. Xóa

- Chỉ xóa từng bài **Nháp và chưa từng được duyệt**.
- Người tạo xóa bài của mình; Admin xóa mọi bài đủ điều kiện.
- Hộp xác nhận ghi tên bài và nói rõ không thể khôi phục.
- Bài từng được duyệt không xóa được, vì có thể đang có khung trỏ tới nó. Dùng Lưu trữ.

## 9. Thao tác hàng loạt

- Ô tích trên mỗi dòng; "Chọn tất cả theo bộ lọc". Đổi bộ lọc thì bỏ chọn hết.
- Giáo viên: Gửi duyệt bài nháp của mình. Admin: Gửi duyệt, Duyệt bài nháp hoặc chờ duyệt, Trả về bài chờ duyệt.
- Hộp xác nhận ghi: số bài xử lý, số bài bỏ qua.
- Tối đa 300 bài, một `writeBatch`. Nếu một bài bị từ chối, cả lần thao tác không đổi gì.
- Bài có thể vừa bị người khác đổi. Batch không đọc lại dữ liệu, nên Firestore rules quyết định chuyển trạng thái có hợp lệ không. Bị từ chối thì báo lỗi và tải lại danh sách.

## 10. Firestore rules

- Tạo: như hiện nay, thêm nhánh Admin tạo thẳng `approved` kèm `everApproved: true`.
- Sửa nội dung: chỉ khi đang `draft`, `revision` tăng 1; trạng thái sau là `draft`, hoặc `approved` nếu là Admin.
- Đổi trạng thái: đúng bảng mục 7; chỉ đổi `approvalStatus`, `everApproved`, `updatedAt`.
- Xóa: đúng mục 8.
- Kiểm tra kiểu và độ dài của trường mới.
- Một batch có giới hạn số lần rules đọc tài liệu. Test phải chứng minh batch 300 bài cùng môn chạy được. Với nhiều môn, giới hạn số môn trong một lần theo kết quả đo.
- **Triển khai rules trước, giao diện sau.** Giao diện cũ vẫn chạy với rules mới.

## 11. Chi phí trên gói Spark

| Việc | Lượt đọc | Lượt ghi |
|---|---|---|
| Mở thư viện 192 bài (chưa có cache) | khoảng 192 | 0 |
| Nhập và duyệt luôn 192 bài | khoảng 192, cộng lượt đọc của rules | 192 |
| Gửi duyệt rồi duyệt 192 bài | lượt đọc của rules | 384 |

Hạn mức ngày: 50.000 đọc, 20.000 ghi. Không dùng Functions, Storage hay listener thời gian thực.

## 12. Kiểm thử

- Hàm thuần: thứ tự 1, 2, 10; hai bộ; bài cũ thiếu bộ hoặc STT.
- Nhập Excel: file cũ; file mới; hai bộ cùng STT; trùng STT trong file và với thư viện; ô kéo xuống.
- Service: duyệt luôn, batch, giới hạn 300.
- Form: bài chuẩn không còn ghi vào `lesson_plans`; giáo án lớp vẫn ghi đúng chỗ.
- Rules: từng dòng bảng mục 7, giáo viên không tự duyệt, xóa được và không xóa được, batch 300 bài.
- Chạy lint, kiểm tra kiểu, test và build; thử trên trình duyệt với 192 bài.

## 13. Thứ tự làm

1. Dữ liệu, rules và test rules.
2. Sắp xếp, hiện đủ bài, nhập Excel, 4 file A/B.
3. Sửa form, duyệt luôn, thao tác hàng loạt.
4. Xóa, Tạm dừng, Mở lại.

Mỗi đợt phải qua test trước khi sang đợt sau. Chỉ nhập 192 bài lên hệ thống thật sau khi xong cả bốn đợt.
