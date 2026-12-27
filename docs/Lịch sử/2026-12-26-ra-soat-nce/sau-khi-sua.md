# QC Lab · Kiểm tra bảy bước Khắc phục sự cố sau khi sửa

**26/12/2026 · Phiên bản 1.2.0 · Môi trường thử nghiệm tách biệt**

Đã xử lý 21 mục trong [báo cáo ban đầu](bao-cao.md) và đưa các tình huống vào bộ kiểm thử chính thức. Trong những ca đã kiểm, hồ sơ bị chặn khi còn thiếu căn cứ, đồng thời có đường xử lý tiếp sau khi bổ sung hoặc đính chính hợp lệ. Trạng thái “Đã ghi đánh giá” trên một quyết định riêng không đủ để cho hoạt động trở lại.

## Đối chiếu từng phát hiện

| Mã | Bước | Kết quả sau sửa |
|---|---|---|
| 01 | Ghi nhận sự cố | Xoá dấu giữ chỗ, để trống hoặc bỏ hai dòng trả lời trên mẫu điền sẵn đều bị chặn. Tường trình tự do được nhập theo quy trình của đơn vị. |
| 02 | Ghi nhận sự cố | Khi chuyển từ bước 1 sang 6 rồi quay lại, chỉ các trường thực sự sửa mới được gửi. Sửa mô tả giữ hạn CAPA đã được gia hạn. Nếu người dùng cũng chỉnh hạn, app yêu cầu đối chiếu khi có xung đột. |
| 03 | Kiểm tra nhanh | Tra theo lô và mức, bỏ điểm huỷ khi tính thời điểm dùng. Cảnh báo hạn của M1 không mất khi M2 trùng số lô. Trường hợp chưa xác định duy nhất được lô cần đối chiếu. |
| 04 | Kiểm tra nhanh | Thêm, sửa hoặc rút bất thường nội kiểm sau khi cho chạy lại cần người có quyền xác nhận và nêu căn cứ tiếp tục hoạt động. Ghi lịch sử người xác nhận và xét tính độc lập khi duyệt. |
| 05 | Xác minh kỹ thuật | Với Mean 100, SD 2 và M1 lần lượt 100, 93, 107, lần cuối có độ lệch +7%, một điểm sự cố. Không có cỡ mẫu hay SD mẫu tự động. Phạm vi rà bệnh nhân vẫn gồm cả hai lần bị loại. Đã kiểm thêm cửa sổ 2-2s chồng nhau và 2of3-2s xen điểm đạt. |
| 06 | Xác minh kỹ thuật | M1 = 111 đã đóng, bổ sung M2 = 107 cùng lần chạy. Hồ sơ bổ sung gắn ID điểm mới, gợi ý đúng M2 và +7%, giữ nguyên quyết định M1. |
| 07 | Xác minh kỹ thuật | Gắn số liệu với tập điểm QC, đích và TEa. Khi huỷ điểm nền làm Bias đổi từ 1% về 0%, chặn ở cả cho hoạt động lại, nộp và duyệt. Nháp cũ còn nguyên để đối chiếu. Nguồn độc lập đầy đủ vẫn dùng được kể cả khi hồ sơ cũ không có số liệu điền sẵn. |
| 08 | Xác minh kỹ thuật | Dùng độ chính xác đầy đủ để tính và so ngưỡng. Ca 9,000892857% so với TEa 9% trả tín hiệu vượt ngưỡng. Kiểm đúng ngưỡng 8,3% và hai phía ngưỡng. Đổi SD hoặc TEa nhập riêng cần cập nhật nguồn tương ứng. |
| 09 | Xác minh kỹ thuật | Chọn trạng thái kiểm soát riêng. Chưa kiểm soát hoặc chưa đủ bằng chứng đều lưu được khi đủ các trường chuyên môn, nhưng không qua bước cho hoạt động lại. Đổi nhận định từ sai số hệ thống cần căn cứ. Vẫn lưu nháp được khi chưa đủ số liệu. |
| 10 | Ảnh hưởng bệnh nhân | Lưu mốc đầu và các lần chạy đã xét. Dữ liệu hồi cứu mở rộng khoảng khi chưa có mốc đạt cuối cũng buộc rà soát lại. Quá trình nộp được tiếp tục sau khi ghi lại quyết định đủ phạm vi. |
| 11 | Ảnh hưởng bệnh nhân | Kết luận mới “Chưa trả kết quả” không tự gỡ yêu cầu CAPA do đã trả kết quả bị ảnh hưởng. Đính chính nhập nhầm phải trỏ đúng bản cũ chưa đính chính và có căn cứ. Không ghi đè quyết định trước. |
| 12 | Cho hoạt động trở lại | Kiểm bổ sung cùng lần khởi đầu ở cả hai thứ tự M1 và M2. Phải tiếp nhận điểm bổ sung, xác minh kỹ thuật và rà lại ảnh hưởng. Thiếu mức phải xác minh vẫn bị chặn. Khi đã nộp, trả hồ sơ trước khi bổ sung. |
| 13 | Cho hoạt động trở lại | Huỷ điểm trong bằng chứng đã ký, kể cả mức chạy thêm, chặn nộp hoặc duyệt. Nhập điểm thay thế không tự khôi phục hiệu lực. Người có quyền xác nhận lại trên dữ liệu hiện tại, có căn cứ và lưu phiên bản gốc. |
| 14 | Cho hoạt động trở lại | Hồ sơ hiệu chuẩn đã xác minh bằng M1 và M2 dùng đúng cấu hình lúc ký, không bị kẹt do sau đó thêm M3. |
| 15 | Cho hoạt động trở lại | Khi đặt mốc cắt từ hồ sơ ngoài IQC, nếu vi phạm nội kiểm sẽ biến mất, phải ghi nhận hồ sơ nội kiểm liên quan trước. Đối chiếu trước và sau khi cắt, xác nhận và lưu liên kết với quyết định. |
| 16 | Điều tra và CAPA | Không thể chuyển sang xử lý nhanh để bỏ qua “Cần theo dõi thêm” hoặc căn cứ hiệu lực đã đổi. Mở CAPA nhầm chỉ được đính chính có thẩm quyền, có lý do và không còn hành động hay điều kiện buộc giữ CAPA. |
| 17 | Điều tra và CAPA | Xét cả điểm và mức phân loại nguy cơ còn lại. Cùng điểm 1 × 1 nhưng nâng từ thấp lên nghiêm trọng không được ghi kết luận hiệu quả. Không tự đặt thang điểm thay SOP. |
| 18 | Điều tra và CAPA | Ngày phát hành thực tế trước ngày chạy mẫu bị chặn, kể cả ở mẫu thứ hai của đợt. Ngày tạo tệp sớm hoặc ngày thiếu cần đối chiếu nguồn. Kiểm lại bằng chứng khi duyệt. Dữ liệu thử đầu vào là kết quả sau khâu đọc tệp. |
| 19 | Điều tra và CAPA | Chặn ngày dự kiến đánh giá hiệu lực trước ngày phát hiện khi sửa và kiểm lại khi nộp. |
| 20 | Phê duyệt và lịch sử | Đổi người phụ trách không xoá vai trò người từng nộp hồ sơ. Kiểm thêm người tham gia xác nhận bổ sung bằng chứng, bất thường và đính chính CAPA. Duy trì cơ chế ngoại lệ phân tách nhiệm vụ có cấu hình và tham chiếu SOP. |
| 21 | Phê duyệt và lịch sử | Xem lại từng lần xác minh, nội dung thay đổi, nguồn số liệu, người ghi và thời điểm. Phân biệt bản nháp, bản chính thức và quyết định được đính chính. |

## Kiểm thử có thể chạy lại

| Nhóm | Mã | Ca mới |
|---|---|---:|
| [Ghi nhận và kiểm tra nhanh](../../../app/tests/nce-final-start.test.mjs) | 01–04 | 5 |
| [Xác minh kỹ thuật](../../../app/tests/nce-final-technical.test.mjs) | 05–09 | 11 |
| [Phạm vi và cho hoạt động lại](../../../app/tests/nce-final-release.test.mjs) | 10, 12–15 | 8 |
| [Quyết định, CAPA và lịch sử](../../../app/tests/nce-final-approval.test.mjs) | 11, 16–21 | 9 |

Tổng cộng 33 ca hồi quy mới ở lớp nghiệp vụ và dữ liệu. [Kiểm thử không gian làm việc](../../../app/e2e/nce-workspace.e2e.mjs) bổ sung một ca Electron riêng cho bước 1 → 6 → 1. [Kiểm thử xuyên suốt](../../../app/e2e/nce-flow.e2e.mjs) kiểm cả hai trạm trong một phiên thử và việc giữ lại bằng chứng ban đầu.

Trong ca xuyên suốt, trạm thứ hai huỷ M2 khi hồ sơ đang chờ duyệt. Nút duyệt bị khoá ngay và vẫn bị khoá khi đã nhập M2 thay thế. Người duyệt trả lại hồ sơ. Người có thẩm quyền đối chiếu và xác nhận lại ở bước 5, sau đó nộp lại. Kỹ thuật viên có quyền duyệt độc lập mới đóng được hồ sơ. Đã kiểm tra lại trạng thái bảy bước và lịch sử sau đóng.

## Kết quả kiểm tra trên bản cuối

| Phép kiểm | Kết quả |
|---|---|
| Toàn ứng dụng qua `npm test` | 1.392/1.392 đạt |
| Chạy riêng 25 tệp `app/tests/nce-*.test.mjs` | 215/215 đạt, gồm 33 ca mới |
| Electron liên quan NCE | 25/25 đạt, gồm 24 ca trong 11 tệp và một ca hai trạm chạy riêng |
| `npm run typecheck`, `npm run lint`, `npm run app:css-parity` | Đạt |
| `npm run build` | Thành công. Vite cảnh báo gói `real-api` 515,13 kB sau thu gọn, 154,70 kB sau gzip. |

[Danh sách ca đã chạy và số liệu tổng hợp](kiem-thu-sau-sua.txt). Bộ NCE là một phần của bộ kiểm thử ứng dụng. Không cộng lại hai con số này. Một số kiểm thử cũ được cập nhật để kiểm tra riêng bảng dữ liệu hiện tại và bản đã ký, trạng thái kiểm soát mới và bước xác nhận lại bắt buộc.

## Phạm vi và các quyết định cần lưu ý

- Kiểm trên SQLite trong bộ nhớ và hồ sơ Electron riêng. Không dùng dữ liệu vận hành của phòng xét nghiệm để thử. Không tự sửa hồ sơ cũ đã đóng.
- Hồ sơ IQC chưa đóng từ phiên bản trước thiếu trạng thái kiểm soát hoặc căn cứ tự động có thể yêu cầu ghi lại đánh giá kỹ thuật. Nếu đang chờ duyệt, người duyệt cần trả về trước. Bản cũ còn trong lịch sử.
- Các số tự điền được rút gọn trên biểu mẫu. Khi người dùng giữ nguyên ô, phép tính dùng giá trị đầy đủ. Phần nền áp dụng khoảng ổn định chung trước sự cố. Tập điểm tính Bias sự cố áp dụng cửa sổ bằng chứng của mức đang xét. Quyết định chuyên môn vẫn do người có thẩm quyền xác nhận.
- Điểm xác minh bắt buộc bị huỷ cần được bổ sung bằng chứng hợp lệ đúng lần chạy và xác nhận lại. Không tự thay đổi mốc cắt. Phần mềm không thể xác định tính đúng đắn của nội dung tự khai hoặc chứng minh phòng xét nghiệm đã thực hiện thao tác ngoài hệ thống.
- Giữ hai quy tắc S1 và S2 theo hành vi trước đợt sửa. Có thể đánh giá hiệu lực cùng ngày hoàn tất hành động nếu đủ căn cứ. Người nộp có quyền duyệt có thể trả lại hồ sơ để xử lý. Quyền duyệt đóng vẫn được xét độc lập. Khi áp dụng cần đối chiếu SOP đã phê duyệt của đơn vị.
