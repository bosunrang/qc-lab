# QC Lab · Kết quả sửa 91 mục và rà soát lại

Ngày 24/12/2026 · QC Lab 1.2.0 · Lược đồ SQLite 27

Đã xử lý 91 mục được ghi nhận ở 9 thẻ, gồm 30 mục P1, 47 mục P2 và 14 mục P3. Mức ưu tiên trong bảng là phân loại trước khi sửa. Các kiểm thử bao gồm cả phần giao với Cấu hình, Nhập QC, Westgard và Sigma. Các thay đổi bổ sung trong lúc kiểm tra lại được tách riêng để giữ nguyên danh sách ban đầu.

[Tra cứu từng mục](ket-qua.html) · [Hồ sơ trước sửa](README.md)

## Kết quả kiểm tra

| Hạng mục | Kết quả |
|---|---|
| Kiểm thử tự động trong `app/tests` | 1.304/1.304 đạt, không bỏ qua ca nào. |
| Luồng Electron | 181 ca khác nhau trên 100 tệp. Đã chạy lại các ca cần cập nhật và các luồng liên quan. |
| Trình duyệt ở cổng 5174 | Mở đủ 13 thẻ bằng hồ sơ tạm. Không ghi nhận lỗi trang hoặc thông báo lỗi ở bảng điều khiển trong lượt mở thẻ. |
| Thẩm định phép tính của dự án | 71/71 tình huống với 947 phép kiểm đạt. Kết quả nằm trong biên bản Excel riêng. |
| So sánh hoá chất | 1.008 tổ hợp thang đo, dấu chênh, độ lớn, ngưỡng và thứ tự cho đúng kết luận. Đây là dữ liệu của một bài kiểm thử trong bộ tự động. |
| Dữ liệu cũ | Thử nâng lược đồ 24 lên 27 khi phục hồi SQLite, JSON và Firebase giả lập, đồng thời kiểm riêng nâng cấp kho từ 26. |
| Biên dịch và kiểm tra tĩnh | TypeScript, ESLint, đối chiếu 1.281 tên lớp CSS, bản dựng và kiểm tra khoảng trắng đạt. Vite cảnh báo gói real-api của bản xem trước 500,72 kB, sau nén gzip còn 150,33 kB. |
| Hiệu năng · 500.000 điểm trên một xét nghiệm | Đạt ngưỡng kiểm thử. Tổng hợp 10,59 giây, truy vấn một mức 590 ms. Bộ nhớ heap 1.707 MB. Đây là trường hợp tiêu thụ bộ nhớ cao. |
| Hiệu năng · 60 xét nghiệm, 5 năm | 492.750 điểm trên 10 kỳ lô. Tổng hợp đầu 747 ms, sau nhập 17 ms, Westgard một mức 16 ms, Sigma một tháng 76 ms. Đây là thời gian xử lý trên máy thử, chưa bao gồm vẽ giao diện. |

Các ca Electron chạy theo nhiều nhóm trên hồ sơ tạm. Chỉ tính mỗi ca một lần. Sau khi đối chiếu lại giao diện và dữ liệu, đã xác minh các thay đổi ở bước ký và lịch ngoại kiểm, gói Firebase v2 và phạm vi quyền khi tạo tài khoản. Các đợt kiểm tra có phần chạy lại theo phạm vi ảnh hưởng. Lượt xác minh cuối đạt 34/34 ca Electron trên 16 tệp. Hai bài hiệu năng được chạy riêng. Biên bản cơ sở tính toán được tạo từ bộ thẩm định có sẵn, giữ nguyên tệp của lần trước.

## Các điểm phát hiện thêm đã xử lý

- Đánh giá hiệu lực NCE liên quan ngoại kiểm đối chiếu lại ngày phát hành báo cáo từng mẫu khi đánh giá, nộp và duyệt.
- Khôi phục trên máy giữ tài khoản riêng lấy tên người nhận NCE theo mã từ dữ liệu nguồn. Xử lý các bản cũ thiếu cột khi gộp người dùng.
- Bổ sung đối chiếu khi đẩy lên nhánh Firebase ban đầu trống nhưng vừa được máy khác ghi. Cảnh báo riêng khi phục hồi xong mà không lưu được phiên.
- So sánh hoá chất từ chối dữ liệu như 0xA, kiểm tra cờ xác nhận cũ, phép đo có nhiều chữ số và dãy số thập phân có độ dốc −1.
- Giữ đúng Mean/SD trước cả điểm QC đầu tiên và phân biệt máy trùng tên khi in, xuất hoặc rà soát việc còn tồn.

## Lưu ý vận hành

- **Khi thay đổi máy và đơn vị** — Xét nghiệm đã có thông số QC hoặc hồ sơ cần giữ mã, đơn vị và máy cũ. Khi chuyển máy hoặc đổi đơn vị, tạo cấu hình mới với tên phân biệt. Phần mềm không tự quy đổi số đo lịch sử.
- **LIS và đồng bộ** — Nên cập nhật Gateway cùng QC Lab. Việc giữ bản tin giữa nhiều máy cần Gateway hỗ trợ phiên bản ánh xạ. Gateway cũ chỉ nên xử lý hàng chờ ở một máy. Bộ hẹn giờ 5 phút hoạt động khi đang mở Cài đặt. Gói Firebase mới dùng định dạng v2. Cần nâng ứng dụng đọc dữ liệu trước khi dùng chung với bản mới.
- **Phân công và kiểm kê** — Phân công kỹ thuật viên thiếu quyền vào thẻ vẫn có cảnh báo để hỗ trợ người khác ghi thay. Chuyển đề nghị sang phiếu bù cần lập phiếu bù riêng nếu có biến động số dư.
- **Phạm vi chuyên môn** — Giữ các tiêu chí sàng lọc và quy trình phê duyệt của ứng dụng. Kết quả đạt sàng lọc so sánh lô không thay thế phê duyệt của phòng xét nghiệm. Bias tổng có thể bù trừ sai lệch giữa các vùng nồng độ. Tiêu chí theo vùng, điều kiện ký phân tích khi CAR còn mở và các trường hợp cần chạy lại từng mức cần đối chiếu SOP của đơn vị.
- **Phạm vi xác minh** — Dùng dữ liệu thử, cơ sở dữ liệu tạm, PDF mẫu, kết nối mô phỏng và các tiến trình trên cùng máy. Chưa thử trên thiết bị xét nghiệm thật, mạng nhiều máy vật lý, Firebase hoặc LIS sản xuất. Kiểm thử phần mềm không xác nhận kết quả trên dữ liệu vận hành và không thay thế thẩm định tại đơn vị.

## Cài đặt & Kết nối · 16 mục

[Xem nguyên nhân và điều kiện ban đầu](ket-noi.md) · [connection-review.test.mjs](../../../app/tests/connection-review.test.mjs) · [backup-reset.e2e.mjs](../../../app/e2e/backup-reset.e2e.mjs) · [lis-settings.e2e.mjs](../../../app/e2e/lis-settings.e2e.mjs) · [firebase-push-worker.e2e.mjs](../../../app/e2e/firebase-push-worker.e2e.mjs) · [lis-import.e2e.mjs](../../../app/e2e/lis-import.e2e.mjs) · [lis-persistent-gateway.e2e.mjs](../../../app/e2e/lis-persistent-gateway.e2e.mjs)

| Mã | Ưu tiên | Phát hiện ban đầu | Thay đổi đã kiểm |
|---|---|---|---|
| [KN01](ket-qua.html#KN01) | P1 | Tự tải đè máy có phiếu kho và lịch ngoại kiểm đã nộp | Kiểm tra cả kho, lịch nộp và các nhóm dữ liệu nghiệp vụ trước khi quyết định máy rỗng để tự tải từ Firebase. |
| [KN02](ket-qua.html#KN02) | P1 | Chế độ vận hành vẫn cho lùi dấu nộp EQA | Khi đã vận hành, đối chiếu lịch và dấu nộp chung, từng máy, người nộp và thời điểm trước khi phục hồi. |
| [KN03](ket-qua.html#KN03) | P2 | Đổi thứ tự khoá JSON làm gói hợp lệ bị từ chối | Gói đồng bộ mới giữ nguyên thứ tự mảng, giá trị rỗng, null và tiếng Việt qua vòng ghi và đọc. Gói cũ vẫn có đường đọc riêng. |
| [KN04](ket-qua.html#KN04) | P2 | Báo đồng bộ thất bại khi CSDL đã được thay | Tách trạng thái đã phục hồi cục bộ khỏi trạng thái đẩy lên Firebase. Nếu chỉ bước đẩy lỗi, có thể thử lại sau khi đối chiếu phiên bản. |
| [KN05](ket-qua.html#KN05) | P2 | Lịch thử lại biến mất sau khi khởi động lại | Lưu phiên bản chờ đồng bộ qua lần khởi động lại và chỉ xoá cờ sau khi đẩy đúng phiên bản. |
| [KN06](ket-qua.html#KN06) | P1 | Nhận dòng Glucose nhưng ghi điểm Urê | Đọc lại nguồn và đối chiếu đích, phiên bản ánh xạ, máy, mức, lô so với dòng người dùng đã xem trước khi ghi. |
| [KN07](ket-qua.html#KN07) | P1 | Gateway đã Bỏ nhưng QC Lab vẫn có điểm hiệu lực | Tuần tự hoá Nhận và Bỏ. Gateway cùng phiên bản giữ bản tin cho máy đang nhận. Có đường trả lại nếu bị ngắt trước khi ghi. |
| [KN08](ket-qua.html#KN08) | P2 | Mất phản hồi sau khi Gateway đã nhận khiến biên nhận thiếu xác nhận | Làm mới sẽ thử lại cả biên nhận chưa xác nhận dù Gateway đã chuyển bản tin khỏi danh sách chờ. |
| [KN09](ket-qua.html#KN09) | P1 | Hai bên lưu dấu vết đích khác nhau dù báo thành công | Giữ đích tại lúc nhận ở QC Lab và Gateway. Kiểm tra lại nguồn, phiên bản và quyết định trước khi đánh dấu đã xác nhận. |
| [KN10](ket-qua.html#KN10) | P2 | Hai lần đo cùng ngày không phân biệt được khi thiếu mã chạy | Hiển thị nguồn, mã bản tin và thời điểm đo để phân biệt các kết quả. Vẫn kiểm soát trùng lần chạy. |
| [KN11](ket-qua.html#KN11) | P2 | Máy trạm bỏ lỡ dữ liệu trong lúc mất kết nối | Khi máy trạm nối lại luồng thông báo, yêu cầu nạp lại dữ liệu có thể đã thay đổi lúc mất kết nối. |
| [KN12](ket-qua.html#KN12) | P3 | Mốc sao lưu của máy bị lùi | Giữ thông tin lần sao lưu tại máy khi thay dữ liệu, tách khỏi thông tin của máy nguồn. |
| [KN13](ket-qua.html#KN13) | P2 | Phục hồi tệp khác nội dung đã xác nhận | Đối chiếu lại nội dung tệp trước khi phục hồi. Yêu cầu chọn và xác nhận lại nếu tệp đã bị thay. |
| [KN14](ket-qua.html#KN14) | P2 | Nhật ký Bỏ tại QC Lab thiếu mã bản tin | Bổ sung mã bản tin và thông tin nguồn vào nhật ký quyết định Bỏ tại QC Lab. |
| [KN15](ket-qua.html#KN15) | P2 | Biểu mẫu có thể ghi lại tên đơn vị cũ sau phục hồi | Nạp lại thông tin đơn vị sau phục hồi, ngăn biểu mẫu cũ ghi ngược hồ sơ vừa phục hồi. |
| [KN16](ket-qua.html#KN16) | P3 | Tự kiểm tra LIS mỗi 5 phút chỉ chạy khi mở Cài đặt | Ghi rõ trên màn hình chu kỳ tự kiểm tra 5 phút chỉ áp dụng khi mở Cài đặt. |

## Khắc phục sự cố · 16 mục

[Xem nguyên nhân và điều kiện ban đầu](khac-phuc.md) · [nce-review-december.test.mjs](../../../app/tests/nce-review-december.test.mjs) · [nce-domain-technical.test.mjs](../../../app/tests/nce-domain-technical.test.mjs) · [nce-queue-groups.test.mjs](../../../app/tests/nce-queue-groups.test.mjs) · [eqa-corrective.test.mjs](../../../app/tests/eqa-corrective.test.mjs) · [nce-flow.e2e.mjs](../../../app/e2e/nce-flow.e2e.mjs) · [nce-review.e2e.mjs](../../../app/e2e/nce-review.e2e.mjs)

| Mã | Ưu tiên | Phát hiện ban đầu | Thay đổi đã kiểm |
|---|---|---|---|
| [N01](ket-qua.html#N01) | P1 | Luật 2 trong 3 bỏ sót lần đầu vượt ngưỡng khi có điểm đạt xen giữa | Dùng đúng hai điểm vượt ngưỡng cho luật 2 trong 3, giữ cả khoảng cần rà soát có lần đạt xen giữa. |
| [N02](ket-qua.html#N02) | P1 | Có thể xoá căn cứ dừng và giữ kết quả sau khi cho hoạt động trở lại | Giữ căn cứ dừng và giữ kết quả. Khi thay đổi cần xác nhận đúng quyền và kiểm lại khi nộp, duyệt. |
| [N03](ket-qua.html#N03) | P1 | Bổ sung lần hỏng trước ngày xác minh vẫn đóng được hồ sơ xử lý nhanh | Bổ sung lần hỏng trong khoảng liên quan buộc đánh giá lại bằng chứng xác minh trước khi đóng. |
| [N04](ket-qua.html#N04) | P1 | Đánh giá nhập sau nhưng đề ngày cũ hơn vẫn thay thế kết luận không hiệu quả | Chặn dùng ngày đánh giá lùi để thay thế kết luận hiệu lực đã ghi nhận. |
| [N05](ket-qua.html#N05) | P1 | Mốc khôi phục tháng sau đổi kết luận trong kỳ đã khoá | Mô phỏng ảnh hưởng của mốc khôi phục. Chặn ghi nếu mốc mới làm thay đổi kết luận thuộc kỳ đã khoá. |
| [N06](ket-qua.html#N06) | P2 | Làm tròn trước khi phân loại tín hiệu kỹ thuật | So sánh sai số hệ thống và ngẫu nhiên trước khi làm tròn số hiển thị. |
| [N07](ket-qua.html#N07) | P1 | Điểm lô song song chặn lần xác minh của lô chính | Giữ đúng phạm vi lô của lần khởi đầu khi xem trước, xác minh và kiểm lại. Điểm ngoài phạm vi không chặn lô chính. |
| [N08](ket-qua.html#N08) | P2 | Có thể đính chính ngày phát hiện EQA về trước ngày chạy mẫu | Đối chiếu ngày phát hiện đã sửa với ngày chạy mẫu trong dữ liệu ngoại kiểm đã lưu. |
| [N09](ket-qua.html#N09) | P1 | Hạ tầng xử lý làm mất điều kiện đánh giá lại CAPA | Giữ nghĩa vụ bổ sung hành động và đánh giá lại sau khi kết luận CAPA không hiệu quả. |
| [N10](ket-qua.html#N10) | P1 | Lần chạy thiếu mức được dùng làm mốc đạt cuối | Tìm lần đạt cuối theo đủ mức yêu cầu của cấu hình. Không giảm số mức chỉ vì lần hỏng thiếu điểm. |
| [N11](ket-qua.html#N11) | P1 | Huỷ hồ sơ sau khi tắt Panel khiến lần bị loại biến mất | Khi huỷ hồ sơ, giữ các điểm bị loại còn hiệu lực trong hàng chờ kể cả khi Panel đã tắt. |
| [N12](ket-qua.html#N12) | P2 | Chấp nhận đã trả kết quả, đã rà soát nhưng số kết quả bằng 0 | Đã trả và đã rà soát kết quả cần số lượng nguyên dương hợp lệ. |
| [N13](ket-qua.html#N13) | P1 | Hai mã chạy khác nhau có thể bị coi là cùng một hồ sơ | So sánh mã chạy theo thứ tự số và phân biệt chuỗi khi bằng giá trị số, kể cả 1 và 01. |
| [N14](ket-qua.html#N14) | P2 | Hồ sơ đã huỷ vẫn bị đếm là quá hạn vì hành động còn mở | Loại hồ sơ đã huỷ khỏi thống kê hành động quá hạn. |
| [N15](ket-qua.html#N15) | P1 | Điểm nhập bổ sung vào lần chạy đã đóng không lập được hồ sơ | Cho lập hồ sơ bổ sung với điểm mới cùng ngày và mã. Giữ nguyên hồ sơ đã ký. |
| [N16](ket-qua.html#N16) | P3 | Lần thứ 10 bị đẩy sang trang sau lần thứ 9 | Sắp xếp theo thứ tự lần chạy trước khi phân trang. Lần 10 đứng trước lần 9 khi xem mới nhất. |

## Phân tích ngoại kiểm · 15 mục

[Xem nguyên nhân và điều kiện ban đầu](ngoai-kiem.md) · [eqa-integrity.test.mjs](../../../app/tests/eqa-integrity.test.mjs) · [eqa-corrective.test.mjs](../../../app/tests/eqa-corrective.test.mjs) · [eqa-reports.e2e.mjs](../../../app/e2e/eqa-reports.e2e.mjs) · [eqa-schedule.e2e.mjs](../../../app/e2e/eqa-schedule.e2e.mjs) · [sigma-eqa-bias.e2e.mjs](../../../app/e2e/sigma-eqa-bias.e2e.mjs)

| Mã | Ưu tiên | Phát hiện ban đầu | Thay đổi đã kiểm |
|---|---|---|---|
| [E01](ket-qua.html#E01) | P1 | Thêm mẫu sau làm thay đổi kỳ Bias của mẫu trước | Dùng ngày từng mẫu theo máy khi lấy Bias cho Sigma, kể cả nhập thêm hoặc nhập ngược thứ tự. |
| [E02](ket-qua.html#E02) | P1 | Xét nghiệm được ghi có thể khác xét nghiệm đã xem trước | Đối chiếu ánh xạ đang lưu với bản đã xem trước khi ghi, áp dụng cả ánh xạ mới và đã lưu. |
| [E03](ket-qua.html#E03) | P1 | Phiếu hiện tại ghép kết luận sơ khởi mới với phân tích đã ký trước đó | Không ghép phân tích thuộc lần sơ khởi cũ vào phiếu của lần ký mới. Lịch sử giữ từng bản ký. |
| [E04](ket-qua.html#E04) | P1 | VEQAS bỏ qua z còn đọc được ở bảng tổng hợp | Đối chiếu z ở bảng tổng hợp VEQAS khi tìm được duy nhất dòng khớp số liệu và đơn vị. |
| [E05](ket-qua.html#E05) | P2 | Đơn vị trong PDF và danh mục có thể bị trộn khi tính TEa và hiện biểu đồ | Lấy đơn vị theo mẫu để đối chiếu TEa và biểu diễn kết quả. Không gán cùng đơn vị cho hai giá trị khác thang đo. |
| [E06](ket-qua.html#E06) | P2 | RIQAS chọn nhầm SDPA khi giá trị so sánh thuộc nhóm phương pháp | Với RIQAS, lấy SDPA ở đúng nhóm có giá trị trung bình dùng so sánh. |
| [E07](ket-qua.html#E07) | P2 | RIQAS đếm một đợt hai lần khi số mẫu có thêm số 0 đầu | Đối chiếu lại mã số mẫu RIQAS có số 0 đầu, tránh đếm đúp đợt hoặc tín hiệu. |
| [E08](ket-qua.html#E08) | P2 | Sai số tính z tại ranh giới có thể làm mất yêu cầu điều tra | Xử lý nhất quán hai phía ngưỡng z, cả z được cung cấp và z tính lại. |
| [E09](ket-qua.html#E09) | P2 | Lập NCE từ căn cứ đã đổi sau khi nhập bổ sung đợt trước | Kiểm tra lại căn cứ điều tra khi tạo NCE. Nếu mức yêu cầu hoặc lý do đã đổi, yêu cầu xem lại trước khi ghi. |
| [E10](ket-qua.html#E10) | P2 | Đổi máy của xét nghiệm qua IPC chuyển cả lịch sử ngoại kiểm | Chặn chuyển máy hoặc thay đơn vị trên mã xét nghiệm đã có kết quả ngoại kiểm. |
| [E11](ket-qua.html#E11) | P2 | Lịch chung có báo cáo vẫn chuyển sang đợt khác rồi bị xóa | Không chuyển đợt hoặc xoá lịch chung đã có báo cáo liên quan. |
| [E12](ket-qua.html#E12) | P2 | Hai người đánh dấu hai máy có thể xóa trạng thái nộp của nhau | Gửi thay đổi nộp theo từng máy và kiểm tra trạng thái đã xem để giữ thao tác độc lập của hai người. |
| [E13](ket-qua.html#E13) | P2 | Một dấu nộp đã bỏ có thể tự xuất hiện lại | Chuyển dấu nộp chung cũ một lần. Dấu đã bỏ có chủ ý không tự xuất hiện lại. |
| [E14](ket-qua.html#E14) | P3 | Mã CAR đã ẩn vẫn lên phiếu | Khi trường CAR đã ẩn, loại mã không còn áp dụng khỏi nội dung phiếu hiện tại. |
| [E15](ket-qua.html#E15) | P3 | Nộp đầu ngày có thể hiện ngày hôm trước | Xác định ngày nộp theo ngày địa phương của máy chủ, kiểm tra hai phía thời điểm nửa đêm. |

## So sánh hoá chất · 13 mục

[Xem nguyên nhân và điều kiện ban đầu](so-sanh.md) · [reagent-integrity.test.mjs](../../../app/tests/reagent-integrity.test.mjs) · [reagent-report.test.mjs](../../../app/tests/reagent-report.test.mjs) · [reagent-station.e2e.mjs](../../../app/e2e/reagent-station.e2e.mjs) · [reagent-concurrent.e2e.mjs](../../../app/e2e/reagent-concurrent.e2e.mjs)

| Mã | Ưu tiên | Phát hiện ban đầu | Thay đổi đã kiểm |
|---|---|---|---|
| [SS01](ket-qua.html#SS01) | P1 | Cùng 20 cặp, đảo thứ tự làm đảo kết luận ở ngưỡng Bias | Tính trên chuỗi số đo gốc và so ngưỡng bằng nhân chéo. Đúng 6% không thoả điều kiện nhỏ hơn 6%. Thử cả trường hợp 17 chữ số hữu nghĩa và 1.008 tổ hợp đối chiếu. |
| [SS02](ket-qua.html#SS02) | P1 | Trung bình lô cũ bằng 0 vẫn có thể trả Bias 0% và đạt | Trung bình lô gốc bằng 0 được đánh dấu không tính được Bias và không đạt điều kiện sàng lọc. |
| [SS03](ket-qua.html#SS03) | P2 | Passing–Bablok trả đường y = x hoặc hệ số không xác định | Xác định chính xác cặp có độ dốc −1 trên dữ liệu thập phân. Chỉ vẽ đường Passing–Bablok khi tập độ dốc và vị trí trung vị hợp lệ. |
| [SS04](ket-qua.html#SS04) | P2 | Dữ liệu hằng vẫn cho R² bằng 1 | Không gán r hoặc R² bằng 1 khi dữ liệu hằng. Không hiển thị hệ số hồi quy không xác định. |
| [SS05](ket-qua.html#SS05) | P2 | Chuỗi “false” được hiểu là đã xác nhận bao phủ | Chỉ nhận cờ luận lý từ biểu mẫu và giá trị 1 khi đọc cơ sở dữ liệu. Chuỗi “false” không thể xác nhận độ bao phủ. |
| [SS06](ket-qua.html#SS06) | P2 | Mảng rỗng xoá bảng 20 cặp qua IPC | Từ chối mảng rỗng và hàng không đúng hai ô trước khi thay bảng đo. |
| [SS07](ket-qua.html#SS07) | P1 | Xoá từ màn hình cũ có thể xoá luôn bản vừa cập nhật | Đối chiếu phiên bản phép so sánh khi xoá. Bản ghi đã thay đổi được giữ lại. |
| [SS08](ket-qua.html#SS08) | P2 | Máy trạm hiện t bằng 0 với chênh lệch hằng | Khi hiệu số không có độ phân tán, trả t và p không xác định. Kiểm tra máy chủ, máy trạm và PDF. |
| [SS09](ket-qua.html#SS09) | P2 | Cùng xoá mục đầu từ hai phiên làm mất mục kế tiếp | Đối chiếu cả vị trí và giá trị mục chọn nhanh trước khi xoá. |
| [SS10](ket-qua.html#SS10) | P1 | Đổi tên xong, dữ liệu tiếp theo có thể ghi vào phép so sánh khác | Giữ phép so sánh theo mã sau đổi tên, sắp xếp hoặc tải lại. Yêu cầu chọn lại khi bản ghi biến mất. |
| [SS11](ket-qua.html#SS11) | P3 | Lệnh lưu nhận ngày 31/02/2026 | Từ chối ngày không có thật ở lệnh lưu, vẫn cho phép ô ngày trống. |
| [SS12](ket-qua.html#SS12) | P3 | Mã và nhãn dùng hai điều kiện tại R² bằng 0,95 | Đồng nhất điều kiện mô tả R² ≥ 0,95 với nhãn. Giữ nguyên tiêu chí quyết định sàng lọc. |
| [SS13](ket-qua.html#SS13) | P3 | Giá trị t tới hạn bị chặn tại 1000 khi α rất nhỏ | Mở rộng khoảng tìm giá trị t tới hạn theo α. Kiểm tra ngược xác suất hai phía ở α bằng 10⁻¹². |

## Kho vật tư & hoá chất · 6 mục

[Xem nguyên nhân và điều kiện ban đầu](kho.md) · [inventory.test.mjs](../../../app/tests/inventory.test.mjs) · [inventory-integrity.e2e.mjs](../../../app/e2e/inventory-integrity.e2e.mjs) · [inventory-count.e2e.mjs](../../../app/e2e/inventory-count.e2e.mjs)

| Mã | Ưu tiên | Phát hiện ban đầu | Thay đổi đã kiểm |
|---|---|---|---|
| [K01](ket-qua.html#K01) | P1 | Sai hạn lần nhập đầu không có đường sửa | Cho sửa hạn khi lô chưa có lịch sử phụ thuộc và phiếu đủ điều kiện. Lưu dấu hạn cũ để truy vết. |
| [K02](ket-qua.html#K02) | P1 | Đổi ngày làm đổi lô đang xuất | Giữ đúng mã lô đã chọn khi đổi ngày. Nếu lô mất điều kiện, yêu cầu chọn lại trước khi xuất. |
| [K03](ket-qua.html#K03) | P2 | Hiển thị “Có thể xuất” ở ngày đã chốt | Kiểm tra ngày đã chốt khi hiển thị khả năng xuất. |
| [K04](ket-qua.html#K04) | P2 | Tên tiếng Việt nhìn giống nhau có thể tách đôi tồn | Chuẩn hoá Unicode khi so khớp tên hàng tiếng Việt để tránh tách tồn do hai cách mã hoá. |
| [K05](ket-qua.html#K05) | P2 | Nháp kiểm kê không có lối kết thúc | Cho huỷ nháp kiểm kê kèm lý do và lưu người, thời điểm. Nháp đã huỷ không làm thay đổi tồn. |
| [K06](ket-qua.html#K06) | P2 | Yêu cầu sửa phiếu đã khoá bị treo | Chặn đề nghị không thể sửa ngay khi lập. Đề nghị bị khoá sau đó có thể từ chối hoặc chuyển sang phiếu bù với lý do. Lưu kết quả xử lý. |

## Tổng quan · 3 mục

[Xem nguyên nhân và điều kiện ban đầu](tong-quan.md) · [dashboard-view-model.test.mjs](../../../app/tests/dashboard-view-model.test.mjs) · [dashboard-consistency.e2e.mjs](../../../app/e2e/dashboard-consistency.e2e.mjs) · [dashboard-devices.e2e.mjs](../../../app/e2e/dashboard-devices.e2e.mjs)

| Mã | Ưu tiên | Phát hiện ban đầu | Thay đổi đã kiểm |
|---|---|---|---|
| [TQ01](ket-qua.html#TQ01) | P2 | Máy ngừng vẫn bị tính thiếu QC | Loại máy đã ngừng khỏi danh sách vận hành và thống kê thiếu QC. Lịch sử vẫn tra cứu được. |
| [TQ02](ket-qua.html#TQ02) | P1 | Thẻ máy hiện “Đạt” khi một mức còn thuộc lần bị loại | Giữ cảnh báo khi chỉ một mức được chạy lại và mức khác vẫn thuộc lần chạy bị loại. |
| [TQ03](ket-qua.html#TQ03) | P2 | Biểu đồ “Gần nhất” chọn khác lần chạy so với thẻ máy | Dùng cùng thứ tự mã lần chạy trên thẻ máy và biểu đồ, kể cả hai mã 1 và 01. |

## Báo cáo & Biểu mẫu · 10 mục

[Xem nguyên nhân và điều kiện ban đầu](bao-cao.md) · [review-lot-integrity.test.mjs](../../../app/tests/review-lot-integrity.test.mjs) · [review-export-integrity.test.mjs](../../../app/tests/review-export-integrity.test.mjs) · [monthly-review-signed-copy.test.mjs](../../../app/tests/monthly-review-signed-copy.test.mjs) · [monthly-nce-only.e2e.mjs](../../../app/e2e/monthly-nce-only.e2e.mjs) · [report-workspace.e2e.mjs](../../../app/e2e/report-workspace.e2e.mjs) · [review-machines.e2e.mjs](../../../app/e2e/review-machines.e2e.mjs)

| Mã | Ưu tiên | Phát hiện ban đầu | Thay đổi đã kiểm |
|---|---|---|---|
| [BC01](ket-qua.html#BC01) | P2 | Hai lần bị loại ở lô chính và lô song song gộp thành một | Đếm lần chạy bị loại theo cả phạm vi lô chính và lô song song. |
| [BC02](ket-qua.html#BC02) | P2 | Phụ lục lô song song có hồ sơ của lô chính | Khi ghép NCE vào phụ lục, bỏ điểm được lưu để tham khảo nhưng nằm ngoài phạm vi đánh giá. |
| [BC03](ket-qua.html#BC03) | P2 | Lệnh ký cho phép thiếu dữ liệu đối chiếu | Bắt buộc đối chiếu bản đã xem với số liệu và lần ký mới nhất trong giao dịch ký. |
| [BC04](ket-qua.html#BC04) | P2 | Không đọc được bản đã ký nhưng vẫn khoá kỳ bình thường | Dùng cùng điều kiện đọc bản ký cho in và kiểm tra khoá kỳ. Bản ký hỏng chuyển sang trạng thái cần xem lại. |
| [BC05](ket-qua.html#BC05) | P2 | Máy chỉ có NCE không xuất riêng được | Lấy danh sách máy từ điểm QC, hồ sơ và việc tồn. Cho xuất riêng máy chỉ có NCE kể cả từ bản ký. |
| [BC06](ket-qua.html#BC06) | P2 | Không phân biệt hai lần chạy còn tồn của hai máy | Ghi tên máy cho từng lần chạy tồn trên biên bản, Excel, bản in và cảnh báo khoá kỳ. Dùng sê-ri hoặc mã cho máy trùng tên. |
| [BC07](ket-qua.html#BC07) | P2 | Biên bản xuất thiếu đơn vị đo | Đính kèm đơn vị của xét nghiệm trong bảng biên bản PDF và Excel. |
| [BC08](ket-qua.html#BC08) | P3 | Hai mẫu dùng chung mã và phiên bản | Đối chiếu mã biểu mẫu giữa các loại sau khi chuẩn hoá, báo tên mẫu đang dùng mã đó. |
| [BC09](ket-qua.html#BC09) | P3 | Hai phạm vi xuất dùng cùng tên tệp đề xuất | Phân biệt tên Excel của phạm vi mặc định với phạm vi tất cả các lô trên cùng máy và Panel. |
| [BC10](ket-qua.html#BC10) | P1 | Bảng đang xem có thể đổi đơn vị của dữ liệu đã ký, đã khoá | Giữ máy và đơn vị khi đã có thông số QC, hồ sơ hoặc kết quả. Dùng độ chính xác ghi trên điểm và đối chiếu định danh máy cùng đơn vị của bản ký. |

## Người dùng · 5 mục

[Xem nguyên nhân và điều kiện ban đầu](quan-tri.md) · [users-review-december.test.mjs](../../../app/tests/users-review-december.test.mjs) · [users.e2e.mjs](../../../app/e2e/users.e2e.mjs)

| Mã | Ưu tiên | Phát hiện ban đầu | Thay đổi đã kiểm |
|---|---|---|---|
| [ND01](ket-qua.html#ND01) | P1 | Xoá tài khoản làm mất tên người phụ trách việc đang mở | Yêu cầu bàn giao việc đang mở trước khi xoá tài khoản, giữ tên nhận việc. Khi thiếu tên cũ hiển thị mã để tra cứu. |
| [ND02](ket-qua.html#ND02) | P2 | Có thể giao hồ sơ và hành động cho KTV không mở được thẻ xử lý | Cảnh báo khi kỹ thuật viên không mở được thẻ xử lý. Giữ trường hợp phân công và ghi thay theo quy trình hiện có. |
| [ND03](ket-qua.html#ND03) | P2 | Mô tả ba quyền nghiệp vụ thiếu phạm vi ký và đánh giá | Bổ sung phạm vi ký, xem xét và đánh giá vào mô tả quyền nghiệp vụ. |
| [ND04](ket-qua.html#ND04) | P3 | Bấm lưu khi chưa sửa vẫn tạo sự kiện thay đổi | Nhận biết lưu không đổi và không ghi sự kiện chỉnh sửa giả. |
| [ND05](ket-qua.html#ND05) | P3 | Thao tác xoá chưa đối chiếu phiên bản đã xem | Đối chiếu phiên bản tài khoản đã xem trước khi xoá. |

## Nhật ký hoạt động · 7 mục

[Xem nguyên nhân và điều kiện ban đầu](quan-tri.md) · [audit-review.test.mjs](../../../app/tests/audit-review.test.mjs) · [users-review-december.test.mjs](../../../app/tests/users-review-december.test.mjs) · [audit.e2e.mjs](../../../app/e2e/audit.e2e.mjs)

| Mã | Ưu tiên | Phát hiện ban đầu | Thay đổi đã kiểm |
|---|---|---|---|
| [NK01](ket-qua.html#NK01) | P1 | CSV lưu trữ thiếu dữ liệu nhận diện và thời điểm gốc của dòng bị gỡ | Xuất đầy đủ trường gốc, mã dòng, tài khoản, máy và thời điểm trước khi lưu trữ. Đọc lại CSV trong kiểm thử. |
| [NK02](ket-qua.html#NK02) | P2 | Nhật ký chỉ ghi số thẻ khi thay quyền truy cập | Ghi danh sách mã thẻ trước và sau khi thay đổi quyền. |
| [NK03](ket-qua.html#NK03) | P2 | Hai tài khoản kế tiếp có nhãn lọc giống hệt nhau | Dùng mã tài khoản để phân biệt người trùng nhãn trên dòng và bộ lọc. |
| [NK04](ket-qua.html#NK04) | P2 | Sự kiện không có vai trò bị xếp thành “Chỉ xem” | Tách vai trò hệ thống, chưa xác định và chỉ xem trên bảng, tìm kiếm và CSV. |
| [NK05](ket-qua.html#NK05) | P2 | Bộ định dạng ngày viết lại cả mã máy trong chi tiết | Giữ nguyên nội dung tự do và mã nhận diện có chuỗi giống ngày tháng. |
| [NK06](ket-qua.html#NK06) | P3 | Sao chép mã dòng hoặc tên đăng nhập từ bảng để tìm không ra kết quả | Tìm chính xác mã dòng có dấu # và tài khoản có dấu @ khi sao chép từ bảng. |
| [NK07](ket-qua.html#NK07) | P3 | Bảng còn hiển thị dòng ngoài từ khoá mới trong khi chờ truy vấn | Ẩn kết quả cũ ngay khi đổi điều kiện tìm, bỏ qua phản hồi đến muộn. |
