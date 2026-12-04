# Nhập học sinh từ Excel - Thiết kế

Ngày: 04/12/2026. Trạng thái: chờ duyệt spec. Phạm vi: `edumatrix-vn`.

## 1. Mục tiêu

Admin nhập lại hồ sơ học sinh cũ và lớp đang học từ một file Excel. Ô thiếu dữ liệu được để trống để Admin/giáo viên điền sau.

Thành công khi:

- Admin xem trước được mọi dòng sẽ nhập, bị lỗi, bị bỏ qua hoặc cần xác nhận.
- Không ghi đè học sinh đã có, không tạo sự kiện Messenger.
- Học sinh có lớp được ghi nhất quán ở `students`, `enrollments` và `classes.studentIds`.
- Chạy trong trình duyệt, đúng giới hạn Firebase Spark.

Không làm: phụ huynh, điểm, điểm danh, học phí, cập nhật học sinh đã có, một học sinh vào nhiều lớp, quyền nhập cho giáo viên. Không đổi Firestore rules.

## 2. Hiện trạng liên quan

- `createStudentWithRelations` tạo từng em, dùng mã viết hoa làm document ID, và đưa `enrollment_completed` vào hàng chờ khi có lớp.
- `studentCode` bất biến. `enrollments.joinedAt` bất biến.
- `dateOfBirth` phải là chuỗi; rules chấp nhận chuỗi rỗng. Form sửa hồ sơ vẫn bắt buộc ngày sinh.
- Học sinh `inactive` phải có `currentClassIds` và `teacherIds` rỗng.
- Giáo viên chỉ đọc học sinh có UID của mình trong `teacherIds`. Học sinh chưa có lớp phải được Admin xếp lớp trước.
- `StandardLessonImportModal` đã có luồng mẫu, đọc `.xlsx`, xem trước và kiểm tra giới hạn CSP/worker.

## 3. File Excel

Đọc sheet đầu tiên. Dòng 1 là tiêu đề, khớp không phân biệt hoa/thường và khoảng trắng thừa. Dòng trống bị bỏ qua. File tối đa 2 MB và 300 dòng dữ liệu. Thiếu cột `Họ tên`, lặp tiêu đề, quá 300 dòng hoặc không có dữ liệu: từ chối cả file.

| Cột | Bắt buộc | Quy tắc |
|---|---|---|
| Mã học sinh | Không | `trim` + viết hoa; tối đa 50 ký tự; chỉ chữ, số, `_`, `-`. Cột được định dạng Text trong mẫu |
| Họ tên | Có | Tối đa 160 ký tự |
| Tên gọi khác | Không | Tối đa 160 ký tự |
| Ngày sinh | Không | Ô ngày Excel, `dd/MM/yyyy` hoặc `yyyy-MM-dd`; ngày có thật, không ở tương lai |
| Lớp | Không | Khớp đúng một lớp `active` |
| Ngày vào lớp | Không | Như ngày sinh; trống thì dùng thời điểm máy chủ |
| Trạng thái | Không | `Đang học` / `Đã nghỉ`; trống = `Đang học` |
| Ghi chú | Không | Lưu `staffNote`, tối đa 2.000 ký tự |

Mẫu: `public/templates/mau-hoc-sinh.xlsx`. Dòng dữ liệu bắt đầu trống; hướng dẫn và ví dụ nằm ở sheet 2 để không bị nhập nhầm.

Ô ngày lấy ngày theo UTC để không lệch một ngày. Số thuần trong cột ngày bị báo lỗi. Ngày vào lớp lưu lúc 00:00 giờ Việt Nam. Mã ở ô kiểu số được nhận kèm cảnh báo có thể mất số 0 đầu.

## 4. Quy tắc kiểm tra

1. Một dòng có bất kỳ lỗi nào thì không nhập dòng đó; các dòng khác không bị ảnh hưởng.
2. Không có lớp nhưng có ngày vào lớp: lỗi. `Đã nghỉ` nhưng có lớp hoặc ngày vào lớp: lỗi.
3. Tên lớp được chuẩn hóa NFC, khoảng trắng và hoa/thường. Không thấy, không hoạt động hoặc khớp nhiều lớp: lỗi.
4. Mã lặp trong file: báo lỗi tất cả dòng có mã đó. Mã đã có trong hệ thống: bỏ qua, không ghi đè.
5. Dòng không mã:
   - Trùng họ tên + ngày sinh với học sinh đã có hoặc dòng khác được nhập: bỏ qua.
   - Trùng họ tên và ít nhất một bên thiếu ngày sinh: cần xác nhận, mặc định **không** chọn.
6. Dòng có mã mới nhưng trùng họ tên + ngày sinh với người đã có hoặc dòng khác: cần xác nhận, mặc định **không** chọn. Quy tắc này chặn việc tạo đôi khi file trước dùng mã tự tạo.
7. So sánh họ tên sau chuẩn hóa NFC, khoảng trắng và hoa/thường; giữ dấu tiếng Việt. Trong file, xét dòng có mã trước dòng không mã, rồi theo số dòng.

### Tự tạo mã

Lấy số lớn nhất trong các mã khớp `^HS(\d+)$` ở hệ thống và trong toàn file (kể cả dòng bị bỏ qua), rồi cộng dần; đệm tối thiểu 4 chữ số. Chưa có thì bắt đầu `HS0001`. Mã được gán trước ở bước xem trước, kể cả dòng cần xác nhận, nên tích chọn không làm đổi mã của dòng khác.

Giới hạn đã chấp nhận: mã không đổi được sau khi tạo.

## 5. Ghi dữ liệu

Service mới `importStudents` nhận dòng đã kiểm tra. Nó xác minh người gọi là Admin, tối đa 300 dòng, và không có mã lặp; rồi chia theo lớp (hoặc chưa có lớp), mỗi nhóm tối đa 10 em. Chạy tuần tự để không tranh chấp tài liệu lớp.

Mỗi nhóm dùng một `runTransaction`:

1. Đọc mọi `students/{code}` trong nhóm và tài liệu lớp nếu có.
2. Nếu mã đã tồn tại, hoặc lớp không còn hoạt động: hủy cả nhóm.
3. Tạo học sinh với `parentUids: []`, timestamp máy chủ; lớp và `teacherIds` lấy từ tài liệu lớp vừa đọc.
4. Nếu có lớp: tạo `enrollments/{classId}_{code}` trạng thái `active`, version 1; cập nhật lớp một lần bằng `arrayUnion`.
5. Không gọi `queueUtilityDeliveryEvent`.

Nếu enrollment cũ cùng ID còn sót, rules từ chối và cả nhóm không được lưu. Một nhóm lỗi không chặn nhóm sau. Kết quả trả về từng nhóm: dòng, mã, thành công hoặc lỗi. Không tự thử lại ở tầng UI.

Nếu mất mạng đúng lúc commit, kết quả của nhóm có thể chưa rõ. UI yêu cầu tải lại dữ liệu và kiểm tra/nhập lại file, không khẳng định nhóm đó chưa ghi.

### Chi phí tối đa 300 dòng

- Ghi: 600 lượt học sinh + ghi danh, cộng số nhóm có lớp. Khoảng 630 khi nhóm đầy; tối đa 900 nếu 300 lớp khác nhau.
- Đọc: toàn bộ học sinh và lớp lúc mở cửa sổ, cộng đọc transaction và đọc phụ thuộc của rules. Ước tính dưới 2.000 ngoài phần danh sách.
- Nhóm 10 em giữ số tài liệu rules truy cập dưới giới hạn 20; phải xác minh bằng rules test.

## 6. Giao diện

`StudentsPage` hiện nút **Nhập từ Excel** chỉ với Admin. `StudentImportModal`:

1. Khi mở, tải mới danh sách học sinh và lớp. Lỗi tải: có nút thử lại, không cho chọn file.
2. Tải mẫu hoặc chọn file.
3. Hiện bảng hợp lệ, mã (đánh dấu tự tạo), lớp, ngày sinh, trạng thái; danh sách lỗi, bỏ qua và cảnh báo. Dòng cần xác nhận có checkbox.
4. Nút ghi rõ số em sẽ nhập. Khi đang ghi, khóa mọi thao tác và không cho đóng cửa sổ.
5. Kết thúc hiện số thành công/lỗi/chưa rõ và chi tiết từng dòng. Sau lần chạy, phải chọn lại file mới được nhập tiếp. Làm mới query `students` và `classes` kể cả khi chỉ thành công một phần.

Các màn hình hiển thị `dateOfBirth` phải xử lý chuỗi rỗng là `Chưa cập nhật`: kiểm tra `LinkRequestsPanel` và mọi nơi còn lại; `AttendanceMarkPanel` đã xử lý. Form sửa hồ sơ giữ yêu cầu ngày sinh.

## 7. Thành phần

| File | Việc |
|---|---|
| `src/constants/studentImport.ts` | Giới hạn 300 và nhóm 10 |
| `src/features/students/utils/studentImport.ts` | Parser thuần, kiểm tra, tự tạo mã |
| `src/features/students/components/StudentImportModal.tsx` | Xem trước và nhập |
| `src/features/students/pages/StudentsPage.tsx` | Nút Admin |
| `src/services/firestore/students.ts` | `importStudents` |
| `src/utils/readXlsxSheet.ts` | Tách phần đọc file dùng chung từ modal bài chuẩn, giữ nguyên kiểm tra CSP/worker |
| `StandardLessonImportModal.tsx` | Dùng hàm đọc chung; không đổi hành vi |
| `scripts/build-student-template.mjs`, `public/templates/mau-hoc-sinh.xlsx` | Tạo mẫu |

Không thêm dependency.

## 8. Kiểm thử

- Parser: tiêu đề, ô trống, ngày thật/giả/tương lai/UTC, mã số, mã lặp, tự tạo mã, mọi quy tắc trùng, lớp trùng tên, trạng thái.
- Service: chia nhóm, có/không lớp, mã vừa bị dùng, lớp vừa đóng, một nhóm lỗi giữa chừng, không có sự kiện Messenger.
- UI: chỉ Admin thấy nút, xác nhận mặc định tắt, không gửi hai lần, kết quả một phần.
- Rules emulator: Admin ghi 10 em cùng lớp; viewer bị từ chối; giáo viên không tạo được học sinh chưa có lớp; học sinh `inactive` không lớp; enrollment còn sót làm hỏng cả nhóm.
- Mẫu khớp tiêu đề parser. Test modal bài chuẩn vẫn đạt.
- Cuối cùng: `npm test`, `npm run test:rules`, `npm run typecheck`, `npm run lint`, build, kiểm tra bundle.
