# So sánh hoá chất

[Trở về tổng hợp](README.md) · [Ca tính toán và ghi dữ liệu](so-sanh.mjs) · [Ca giao diện Electron và LAN](so-sanh-ui.mjs)

**13 phát hiện gồm 4 P1, 6 P2 và 3 P3.** SS12 là đối chiếu điều kiện trong mã. Các mã còn lại có ca thử chạy được. SS05, SS06 và SS11 kiểm tra dữ liệu đi thẳng qua IPC, chưa thấy giao diện thông thường tự gửi các gói này. Đường dẫn tính từ `app/`.

Phần mềm dùng đủ 20 cặp, xác nhận bao phủ và Bias dưới giới hạn để xét **sàng lọc**. Hệ số hồi quy và kiểm định t là thông tin mô tả. Trang kết quả còn yêu cầu phê duyệt riêng theo SOP tại `renderer/components/ReagentResults.tsx:8–27`. Các ca sau không chứng minh lô nào đã được phòng xét nghiệm phê duyệt.

## P1 · Ưu tiên cao

### SS10 · Đổi tên xong, dữ liệu tiếp theo có thể ghi vào phép so sánh khác

- **Đã chạy trên Electron.** Mở thẻ có “001 đầu” và “002 sau”. Không thay bộ chọn. Đổi tên mục đầu thành “ZZZ đổi tên” và rời ô. Danh sách tải lại, bộ chọn tự nhảy sang “002 sau”. Gõ 812 vào ô lô cũ dòng 1. Đọc lại cơ sở dữ liệu qua API thấy 812 ở “002 sau”, “ZZZ đổi tên” vẫn là 1.
- **Nguyên nhân.** `renderer/pages/ReagentPage.tsx:126,167–172,230–241,312,328` dùng phần tử đầu khi chưa cố định ID. `main/ipc/reagent-handlers.ts:49` sắp xếp lại theo tên.
- **Sửa.** Ghi nhận ID ngay khi chọn mặc định. Giữ ID qua tải lại, đổi tên và thông báo từ máy khác. Khi bản đó bị xoá phải cảnh báo trước khi cho nhập tiếp.

### SS01 · Cùng 20 cặp, đảo thứ tự làm đảo kết luận ở ngưỡng Bias

- **Tái hiện.** Lô cũ từ 2 đến 21, lô mới bằng 1,06 lần giá trị gốc, mỗi ô hai chữ số thập phân. Trung bình chính xác 11,50 và 12,19. Bias đúng 6%. Với tiêu chí nhỏ hơn 6% và đã xác nhận bao phủ, thứ tự tăng cho `5.9999999999999805` và đạt. Đảo thứ tự cho `6.000000000000011` và không đạt. Cả hai số hiển thị thành 6%.
- **Vị trí.** `main/domain/reagent-stats.ts:10–12,134–155`, `renderer/components/ReagentResults.tsx:47,102`.
- **Sửa.** Tính tổng theo độ chính xác thập phân của dữ liệu, so sánh ở cùng thang số và giữ đúng điều kiện nghiêm ngặt. Thử đúng ngưỡng, ngay dưới, ngay trên và hoán vị dòng. Làm tròn riêng phần hiển thị không khắc phục được quyết định sai.

### SS02 · Trung bình lô cũ bằng 0 vẫn có thể trả Bias 0% và đạt

- **Tái hiện.** 20 cặp (0, 0) trả Bias 0 và đạt nếu người dùng xác nhận bao phủ. Đối chứng 10 cặp (−1, −50) và 10 cặp (1, 50) cũng đạt. Cả hai bộ đều có mẫu số bằng 0 nên không tính được phần trăm theo công thức hiện hành.
- **Vị trí.** `main/domain/reagent-stats.ts:145–156`.
- **Sửa.** Trả trạng thái không tính được, không cho đạt theo tiêu chí tương đối này. Nếu có tiêu chí chênh lệch tuyệt đối cho loại xét nghiệm tương ứng, chỉ áp dụng theo SOP đã duyệt.

### SS07 · Xoá từ màn hình cũ có thể xoá luôn bản vừa cập nhật

- **Tái hiện qua handler.** Có từ hai phép so sánh. Người A xem bản cũ, B sửa 20 cặp và lưu. A xác nhận xoá theo thông tin cũ. Lệnh thành công dù truyền phiên bản cũ, tra lại không còn bản mới. Chỉ quản trị có quyền xoá.
- **Vị trí.** `renderer/pages/ReagentPage.tsx:255–260`, `renderer/store/reagent-store.ts:43–47`, `main/ipc/reagent-handlers.ts:126–138`. Ghi ô và sửa thông tin đã kiểm tra phiên bản.
- **Sửa.** Đưa phiên bản đang xem vào lệnh xoá, kiểm tra lại ngay trong giao dịch. Nếu đã đổi thì yêu cầu xem lại bản mới trước khi quyết định.

## P2 · Sai số liệu hỗ trợ hoặc mất nhất quán khi ghi

| Mã | Tình huống và tác động | Vị trí và cách sửa |
|---|---|---|
| SS03 | Với x từ 1 đến 20, y = 21 − x, mọi độ dốc −1 bị loại. Passing–Bablok trả đường y = x như thể hai lô trùng nhau. Với x từ 21 đến 40, y = 91 − 2x, hai hệ số thành NaN. | `main/domain/reagent-stats.ts:37–53`. Kiểm tra điều kiện áp dụng, tập độ dốc rỗng và chỉ số trung vị. Hiển thị không ước lượng được nếu dữ liệu không đáp ứng. Đối chiếu phương pháp bằng bộ tham chiếu trước khi thay thuật toán. |
| SS04 | 20 cặp (3,7 và 3,7) giống hệt nhau trả Pearson −1, OLS có độ dốc 1 và R² = 1. Dữ liệu hằng không đủ để suy ra tương quan hoặc độ dốc. | `main/domain/reagent-stats.ts:17–31`. Tính trên độ lệch quanh trung bình, nhận diện phương sai 0, bỏ đánh giá R² và độ dốc khi không xác định. [Tài liệu SciPy về Pearson](https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.pearsonr.html) nêu rõ trường hợp đầu vào hằng. |
| SS05 | Qua IPC, đặt cờ xác nhận bao phủ về false rồi gửi chuỗi `"false"`. Cơ sở dữ liệu lưu 1 và 20 cặp bằng nhau được đánh dấu đạt. UI thông thường gửi boolean. | `main/domain/reagent-validation.ts:35,44–56`, `main/ipc/reagent-handlers.ts:77–99`. Bắt buộc đúng kiểu boolean trước khi thay đổi xác nhận. |
| SS06 | Qua IPC, gửi `rows: []` với phiên bản hiện tại. 20 cặp đang có bị thay bằng 5 hàng trống. Màn hình có thao tác xoá riêng có xác nhận. | `main/ipc/reagent-handlers.ts:104–121`, `main/domain/reagent-validation.ts:86–91`. Chặn mảng rỗng ở đường ghi thông thường. Chỉ áp dụng cơ chế khởi tạo dòng mặc định khi tạo mới hoặc đọc dữ liệu cũ. |
| SS08 | Đã chạy Electron và máy trạm trên cùng máy tính. Với x = 1…20, y = x + 1, chênh lệch hằng. Máy chủ hiển thị t = −∞, qua JSON thành null, máy trạm hiện t = 0 dù p hai phía vẫn là 0. | `main/domain/reagent-stats.ts:136–144`, `main/lan/http-server.ts:67`, `renderer/lib/reagent-format.ts:7–20`, `renderer/components/ReagentResults.tsx:62`. Truyền trạng thái phép tính suy biến bằng trường riêng, xử lý null trước khi chuyển kiểu, dùng chung trên màn hình và bản in. |
| SS09 | Hai phiên cùng muốn bỏ “Mẫu bệnh nhân” ở vị trí 0. Lệnh thứ hai xoá nhầm “Mẫu nội kiểm (IQC)” vừa dịch lên, danh sách chỉ còn mẫu ngoại kiểm. | `main/ipc/reagent-handlers.ts:179–191`. Đối chiếu giá trị hoặc ID ổn định và phiên bản danh sách trước khi xoá. |

## P3 · Ranh giới ít gặp và câu chữ

- **SS11.** Gửi ngày 31/02/2026 qua IPC vẫn lưu được. `main/domain/reagent-validation.ts:23–35,44–56` chỉ xử lý như chữ. Nếu có ngày, kiểm tra ngày lịch thực trước khi lưu. Ô ngày trên màn hình dùng DateField.
- **SS12.** Mã `main/domain/reagent-stats.ts:154` dùng R² > 0,95, lời giải thích `renderer/components/ReagentResults.tsx:109–110` ghi ≥ 0,95. Đây là mâu thuẫn tĩnh về ngưỡng mô tả. Chọn một điều kiện theo SOP, dùng chung cho mã và nhãn. Không tác động trực tiếp đến cờ đạt sàng lọc.
- **SS13.** Năm cặp, bậc tự do 4 và α = 10⁻¹² vẫn hợp lệ. Hàm t tới hạn hai phía dừng tại 1000, nhưng thế ngược vào hàm xác suất được khoảng 6 × 10⁻¹². `main/domain/reagent-stats.ts:94–104`, `main/domain/reagent-validation.ts:49–55`. Đây là đầu vào cực đoan. Mở rộng khoảng tìm theo nhu cầu hoặc công bố và kiểm tra giới hạn tính được.

## Những quy định cần phòng xét nghiệm xác nhận

- X bằng 21…40, cộng 10 cho nửa đầu và trừ 10 cho nửa sau. Bias trung bình bằng 0 dù hai vùng lệch theo hai hướng, độ dốc OLS khoảng −0,504. Phần mềm báo đạt sàng lọc kèm lưu ý. Cần chốt tiêu chí theo từng khoảng nồng độ hoặc điểm quyết định, loại mẫu và thông tin nhận diện hai lô. Mã lô A/A vẫn có thể được xác nhận. Đây là hạn chế quy trình cần trao đổi riêng.
- [CLSI EP26](https://clsi.org/shop/standards/ep26/) hướng dẫn thiết kế và áp dụng tiêu chí chấp nhận thay lô theo từng quy trình đo. Các giá trị 20 cặp và 6% ở đây là thông số phần mềm dùng trong ca thử. [Tài liệu Passing–Bablok của MedCalc](https://www.medcalc.org/en/manual/passing-bablok-regression.php) là nguồn tham khảo thêm khi kiểm lại điều kiện áp dụng.
- Tập độ dốc được dựng theo mọi cặp. Chưa thử tải lớn hoặc đo ngưỡng làm treo ứng dụng. Cần xác nhận kích thước bảng tối đa theo sử dụng thực tế trước khi đặt giới hạn.

