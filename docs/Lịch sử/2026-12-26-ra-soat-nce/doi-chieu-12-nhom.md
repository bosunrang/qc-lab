# Khắc phục sự cố · Kết quả xử lý 12 nhóm và rà soát lại bảy bước

Đợt kiểm tra ngày 27/12/2026 tiếp nối [đợt sửa 21 mục](sau-khi-sua.md). Các số nhóm dưới đây theo thứ tự hai ảnh đối chiếu. Dùng hồ sơ giả, SQLite tách riêng và ứng dụng Electron chạy với thư mục dữ liệu thử. Không dùng hồ sơ vận hành để thử thao tác ghi hay duyệt.

## Kết quả theo từng nhóm

| Nhóm | Bước | Thay đổi và đối chứng |
| --- | --- | --- |
| 1. Mốc xác minh làm đổi kết luận QC | 5, 7 | Khi đặt mốc ngày 10 sau 1-3s ngày 9, hiển thị cả hai 10x ngày 11 và 12 bị thay đổi, kể cả ở mức khác. Phải xác nhận đúng danh sách và ghi căn cứ. Quyết định lưu các thay đổi để tra lại dù hàng chờ đã tính lại. Vi phạm 1-3s độc lập vẫn chặn mốc cũ. |
| 2. Ảnh hưởng bệnh nhân | 4, 5, 7 | Nếu có lần QC đủ mức được chấp nhận trước khi phát hiện vi phạm trong khoảng nghi ngờ, chọn chưa trả cần ghi nguồn đối chiếu. Nếu tín hiệu vượt ngưỡng mà kết luận đã trả và không ảnh hưởng, cần giải trình chuyên môn. Kiểm tra lại nếu căn cứ thay đổi. Có thể xác nhận đã trả 0 kết quả khi có căn cứ. |
| 3. Độc lập khi duyệt | 1–7 | Kiểm lịch sử người phụ trách, người nộp, người cho phép, người ghi hoặc đính chính nội dung chuyên môn, hành động và bằng chứng. Bàn giao sát ngày nộp không xoá vai trò cũ. Người chỉ làm thủ tục chuyển giao giữa hai tài khoản khác vẫn có thể duyệt nếu đủ quyền. Ngoại lệ phân tách nhiệm vụ cần được bật, có mã SOP và được lưu vết. |
| 4. Hiệu lực CAPA | 6, 7 | Đối chiếu vi phạm của cùng xét nghiệm sau lần QC xác minh, từ ngày hoàn thành hành động khắc phục đầu tiên đến ngày đánh giá. Xét cả hàng chờ, chuỗi theo lô và bằng chứng đã lưu. Kết luận hiệu quả khi có vi phạm cần giải trình. Điểm nhập hồi cứu làm thay đổi căn cứ sẽ yêu cầu đánh giá lại trước khi duyệt. |
| 5. Tạm dừng sau khi đã cho phép | 3, 4, 5 | Kết luận kỹ thuật mới chưa kiểm soát hoặc chưa đủ dữ liệu đưa hồ sơ đã cho phép về xử lý và ghi lần tạm dừng. Giữ quyết định, mốc cũ và lịch sử. Cần đánh giá lại ảnh hưởng và QC mới sau mốc đã biết trước khi cho phép lần nữa. |
| 6. Một điểm mỗi mức | 3, 5 | Với 2-2s cùng lần, có thể chọn khoảng QC xác minh tiếp theo ở cùng mức, lô, bối cảnh và Mean/SD. Dùng toàn bộ điểm hợp lệ trong khoảng đã chọn, tối thiểu hai điểm để tính SD mẫu của Bias%. Giữ riêng Bias khi xảy ra sự cố. Nếu chưa có dữ liệu, có thể lưu nháp hoặc dùng nguồn độc lập có căn cứ. Kiểm tra cả trường hợp trạm khác huỷ điểm. |
| 7. Đổi TEa khi đang xử lý | 1, 3, 7 | Lưu TEa, nguồn và thời điểm ghi điểm QC theo từng mức. Thử đổi từ 10% xuống 9% ở các bước khác nhau, gồm trường hợp dùng TEa riêng. Đổi cấu hình cho lần sau không làm mất căn cứ đã lưu. Điểm cũ thiếu TEa có cảnh báo đối chiếu. |
| 8. Thiết bị | 1, 2, 5, 7 | Chọn máy và các xét nghiệm của máy. Từng xét nghiệm liên quan cần QC từ ngày phát hiện, đủ mức và không bị loại. Đối chiếu đúng lần gần nhất khi ký, kiểm lại bằng chứng khi nộp và duyệt. Trường hợp không gắn xét nghiệm cần xác nhận thiết bị không ảnh hưởng phép đo và ghi căn cứ. Thay đổi bất thường ở bước kiểm tra nhanh sau khi cho phép cần đúng quyền và giải trình. |
| 9. Huỷ hồ sơ | 1, 4, 6, 7 | Chặn huỷ nếu đã cho hoạt động trở lại, còn nghĩa vụ sửa báo cáo bệnh nhân, nghĩa vụ CAPA hoặc hành động đã hoàn thành. Ghi thêm kết luận khác không gỡ quyết định cũ chưa được đính chính. Hồ sơ có quyết định ảnh hưởng hoặc hành động đang mở cần quyền duyệt nếu đủ điều kiện huỷ. Vẫn xử lý được hồ sơ lập nhầm chưa có nghĩa vụ. |
| 10. Đính chính | 1, 5, 6, 7 | Cho phép người có thẩm quyền sửa ngày, bằng chứng hoặc mở lại hành động có lý do, giữ bản gốc và đánh giá lại. Điểm gõ nhầm đã huỷ phải được kiểm tra trước khi bỏ lý do ép CAPA. Điểm thay thế vẫn bị loại thì không được gỡ. Chặn bỏ mức đã đo còn cần xác minh, thử cả M3 đã đo và M3 chỉ được cấu hình. |
| 11. Nguy cơ 5 × 5 | 6, 7 | Chặn mức Thấp ở ô 5 × 5 kể cả khi chưa có ma trận. Trong Cài đặt, có thể khai báo 25 ô kèm mã và phiên bản SOP. Kiểm đủ ô, chiều tăng của hai trục, mức nguy cơ ban đầu và còn lại, đối chiếu lại khi duyệt. |
| 12. Nhắc việc và tái diễn | 1, 6, 7 | Tách hạn hồ sơ, hành động quá hạn và đánh giá hiệu lực đến hạn hôm nay hoặc quá hạn trên danh sách và Tổng quan. Cảnh báo các sự cố nội kiểm gần nhau cùng xét nghiệm khác nhóm sai số. Chỉ dùng điều kiện tái diễn cùng nhóm để tự yêu cầu CAPA theo cấu hình. Thử các mốc 2, 90 và 91 ngày. |

## Bổ sung sau khi kiểm tra lại

- **Nhóm 4.** QC cùng xét nghiệm bị loại sau ngày đánh giá hiệu lực, trước khi đóng hồ sơ, cũng chặn nộp và duyệt. Thông báo nêu rõ các lần chạy. Nếu đang chờ duyệt thì trả hồ sơ, đánh giá lại hiệu lực rồi nộp lại.
- **Nhóm 9.** Hồ sơ gắn kết quả ngoại kiểm được tự xếp CAPA khi lập, nên trước đó không ai huỷ được dù lập nhầm. Nay người có quyền duyệt huỷ được khi hồ sơ chưa ghi quyết định, nguyên nhân hoặc hành động (hành động đã huỷ không tính). Kết quả ngoại kiểm đó lập lại được hồ sơ mới.

## Rà soát xuyên suốt bảy bước

1. **Ghi nhận sự cố** — Đối chiếu nguồn IQC, ngoại kiểm, thiết bị và nguồn khác. Kiểm tra liên kết lần chạy, phạm vi máy, xét nghiệm, người phụ trách, đính chính ngày và quyền huỷ.
2. **Kiểm tra nhanh** — Kiểm tra mục bắt buộc, bằng chứng bất thường, thay đổi sau khi đã cho phép, người xác nhận và điều kiện duyệt độc lập.
3. **Xác minh kỹ thuật** — Kiểm tra nhóm điểm nền, chuỗi vi phạm, dữ liệu xác minh bổ sung, nguồn độc lập, thay đổi TEa, lưu và mở lại nháp. Chặn dùng nhóm có bằng chứng đã thay đổi.
4. **Ảnh hưởng bệnh nhân** — Kiểm tra phạm vi theo lần chạy, số kết quả, căn cứ đối chiếu nguồn, đính chính và thay đổi bằng chứng sau quyết định. Ứng dụng không tự suy số kết quả bệnh nhân từ số lần QC.
5. **Cho hoạt động trở lại** — Kiểm tra quyền, đủ mức, thay lô, mốc bắt đầu chuỗi, kỳ đã khoá, các vi phạm phát sinh sau mốc, xác nhận lại hoặc tạm dừng.
6. **Điều tra và CAPA** — Kiểm tra phân tầng nhanh, ma trận, hành động, hạn đánh giá, tái diễn và điểm nhập hồi cứu. Người đánh giá vẫn phải xác định mối liên quan giữa vi phạm mới và nguyên nhân cũ.
7. **Phê duyệt và lịch sử** — Kiểm tra vai trò cũ, thay đổi từ máy trạm khác, trả hồ sơ, nộp lại, bằng chứng đã ký và kết xuất biên bản tháng.

## Phạm vi triển khai

- Khi mở dữ liệu, ứng dụng nâng cấu trúc từ 27 lên 28 bằng cách thêm trường TEa cho điểm QC và phạm vi máy cho hồ sơ. Kiểm thử nâng cấp giữ nguyên điểm và hồ sơ cũ. Không điền hồi tố TEa khi nâng cấp. Trường hợp nhập hồi cứu cần kiểm tra tiêu chuẩn hiệu lực đúng ngày sự cố vì thời điểm ghi có thể muộn hơn ngày chạy.
- Với hồ sơ cũ, chỉ khôi phục TEa của bản đã ký nếu khớp toàn bộ căn cứ. Khi thiếu căn cứ hoặc trước đây đã gỡ một mức bắt buộc, hồ sơ đang xử lý có thể cần đối chiếu lại hoặc khôi phục mức để xác minh. Không tự bỏ mức đã đo.
- Người có thẩm quyền xác nhận QC thực sự được chạy sau xử lý nếu ngày phát hiện trùng ngày chạy. Trạng thái tạm dừng có hiệu lực trong quy trình hồ sơ. Phần mềm không gửi lệnh dừng máy phân tích hoặc LIS.
- Chưa gán sẵn ngưỡng phân loại riêng của đơn vị cho 24 ô còn lại. Ma trận SOP và ngoại lệ cho phép người đã tham gia duyệt hồ sơ là hai cấu hình riêng. Kết quả kiểm thử phần mềm không thay thế thẩm định SOP, thiết bị và kết nối thực tế.

## Kiểm thử hồi quy

| Phạm vi | Kết quả |
| --- | --- |
| Toàn ứng dụng qua `npm test` | 1.435/1.435 đạt, 0 bỏ qua |
| Nhóm NCE chạy riêng, đã nằm trong tổng trên | 258/258 đạt, tăng từ 215 |
| Electron, 16 tệp về NCE, nhập QC, ngoại kiểm, LAN và báo cáo tháng | 32/32 đạt, 0 bỏ qua |
| TypeScript, ESLint, đối chiếu CSS, kiểm tra khoảng trắng và build | Đạt. Vite cảnh báo gói real-api 534,21 kB sau khi thu gọn, vượt mốc 500 kB. |

Trong quá trình kiểm tra đã sửa khoảng đệm bảng ma trận theo token CSS và bỏ chữ tiếng Anh thừa ở nhãn chọn lần QC xác minh. Sau chỉnh sửa, các tình huống đã tái hiện trong 12 nhóm đều có kiểm soát tương ứng. Không phát hiện thêm lỗi chặn quy trình trong phạm vi đã chạy.

Bổ sung 43 ca cấp nghiệp vụ, cơ sở dữ liệu và xử lý lệnh cùng hai ca thao tác Electron. Xem [nhật ký kiểm thử chọn lọc](kiem-thu-12-nhom.txt).

- [Mốc xác minh, tạm dừng và đính chính QC](../../../app/tests/nce-audit-release.test.mjs)
- [Ảnh hưởng bệnh nhân, CAPA và nhắc việc](../../../app/tests/nce-audit-impact.test.mjs)
- [Trách nhiệm, đính chính hành động và ma trận](../../../app/tests/nce-audit-approval.test.mjs)
- [Nhóm xác minh, TEa và thiết bị](../../../app/tests/nce-final-technical.test.mjs)
- [Nâng phiên bản dữ liệu](../../../app/tests/nce-migration.test.mjs)
- [Thao tác chọn nhóm QC và xác minh thiết bị trên Electron](../../../app/e2e/nce-audit.e2e.mjs)
