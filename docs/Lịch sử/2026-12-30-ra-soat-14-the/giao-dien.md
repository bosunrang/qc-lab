# QC Lab 1.2.2 · Đánh giá giao diện và trải nghiệm sử dụng

**Ngày kiểm tra 30/12/2026** · Bản `77ec9f58` · Phòng xét nghiệm mô phỏng `?demo=lab` · Quyền quản trị · Khung trình duyệt 1280 × 720

[Mục lục tài liệu](../../README.md) · [Báo cáo nghiệp vụ](nghiep-vu.md) · [Phụ lục kiểm thử](bang-chung.md)

## Kết luận

Trải nghiệm tốt nhất là lần theo một cảnh báo từ Tổng quan đến đúng ô QC. Trải nghiệm yếu nhất là đối chiếu số lượng trong kho khi dùng màn hình hẹp. Rủi ro thao tác đáng chú ý nhất là chỉnh luật chung ngay trong vùng chọn dữ liệu phân tích.

Nên giữ cách chia nhóm trên thanh bên, các nhãn trạng thái có chữ và màu, cùng khả năng đi thẳng tới bản ghi liên quan. Đợt sửa đầu nên tập trung vào việc đọc đúng số, hiểu rõ phạm vi thao tác và tránh tạo hồ sơ trùng.

| Thứ tự | Việc nên xử lý trước | Dấu hiệu hoàn thành |
|---|---|---|
| 1 | Giữ số lượng kho trên một dòng | Các số 1.000, 220, 780 hiển thị nguyên vẹn khi mở và thu thanh bên. |
| 2 | Tách chỉnh luật chung khỏi bộ lọc Westgard | Người chỉ muốn xem biểu đồ không vô tình ghi thay đổi. Người sửa thấy phạm vi và các luật sắp đổi trước khi lưu. |
| 3 | Phân biệt phiếu ngoại kiểm tổng hợp và từng máy | Khi đổi máy, tiêu đề, tình trạng ký và lịch sử luôn ghi rõ cùng phạm vi. |
| 4 | Nhận diện hồ sơ so sánh chưa liên kết kho | Có thể xem hồ sơ trùng số lô trước khi quyết định tạo mới. Không tự ghép chỉ theo số lô. |
| 5 | Làm rõ việc đã làm và trạng thái hiện tại của hồ sơ sự cố | Đọc đầu hồ sơ đã đóng thấy cả quyết định hoạt động trở lại và lịch sử dừng ban đầu. |

**Tra cứu theo thẻ**

- [01 Tổng quan](#the-01) · [02 Nhập QC & Biểu đồ](#the-02) · [03 Phân tích Westgard](#the-03) · [04 Six Sigma & Sai số](#the-04)
- [05 Phân tích ngoại kiểm](#the-05) · [06 Khắc phục sự cố](#the-06) · [07 Báo cáo & Biểu mẫu](#the-07)
- [08 Sổ sự kiện máy](#the-08) · [09 Kho vật tư & hoá chất](#the-09) · [10 So sánh hoá chất](#the-10)
- [11 Cấu hình chung](#the-11) · [12 Người dùng](#the-12) · [13 Nhật ký hoạt động](#the-13) · [14 Cài đặt & Kết nối](#the-14)

## Nội kiểm và theo dõi ca

<a id="the-01"></a>

### 01 · Tổng quan

[Nghiệp vụ của thẻ 01 →](nghiep-vu.md#the-01)

**Đã thử.** Chuyển sang 30 ngày, mở “Xem tất cả”, chọn “Xem QC” ở cảnh báo Urea mức 2. Ứng dụng mở đúng máy AU480-A, lô BIO-2611 và ô 18.97 của ngày 25/12. Đây là đường đi tốt nhất trong các thao tác đã thử.

**Vướng ở đâu.** Ngày 30/12 hiển thị 0/2 máy đã chạy, 2 máy chưa chạy và 1 máy cảnh báo. Dòng “Gần nhất 25/12” có sẵn nhưng nhỏ. Trong 5 việc theo dõi, hai lô hàng xuất hiện hai lần mỗi lô do có cả nhắc hạn và nhắc so sánh. Đây là các lý do khác nhau.

**Nên sửa.** Hiện “Hôm nay chưa chạy” và “Cảnh báo gần nhất · 25/12” trên hai dòng. Gom việc theo lô, giữ từng lý do và phân biệt số đối tượng với số lời nhắc. Khi bấm vào cảnh báo cũ vẫn cần mở đúng ngày phát sinh.

<a id="the-02"></a>

### 02 · Nhập QC & Biểu đồ

[Nghiệp vụ của thẻ 02 →](nghiep-vu.md#the-02)

**Đã thử.** Từ ô Urea đang cảnh báo, tìm “glu”, chọn Glucose, thu danh mục rồi xem Levey–Jennings và đổi khoảng 7 ngày. Tìm kiếm mở đúng nhánh. Hàng hôm nay và hai mức dễ nhận ra. Biểu đồ tách chỉ số thực tế với mục tiêu rõ ràng.

**Vướng ở đâu.** Khi mở Urea, vùng bảng rộng 672 px trong khi nội dung cần 782 px. Cột Ghi chú chỉ hiện một phần. Thu danh mục giải quyết được việc này nhưng làm mất danh sách để chuyển nhanh giữa xét nghiệm. Nhãn “W(A)” cần thêm ngữ cảnh cho người mới.

**Nên sửa.** Giữ ngày, ô nhập và kết luận trong vùng nhìn thấy. Cho mở ghi chú bằng nút có tên rõ và dấu báo khi đã có nội dung. Hiển thị diễn giải trạng thái cả khi dùng bàn phím. Kiểm tra lại với hai và ba mức, nhiều lần chạy cùng ngày và lô có tên dài.

<a id="the-03"></a>

### 03 · Phân tích Westgard

[Nghiệp vụ của thẻ 03 →](nghiep-vu.md#the-03)

**Đã thử.** Chuyển Glucose sang Urea, mở CUSUM, quay về Levey–Jennings, lọc 7 ngày và mở bảng hướng dẫn. Khi CUSUM chưa bật, ứng dụng giải thích và có nút đi tới cấu hình xét nghiệm. Bảng hướng dẫn diễn giải điều kiện, kết luận và ký hiệu điểm cũ.

**Vướng ở đâu.** Ở chiều cao 720 px, phần thiết lập chiếm gần trọn vùng đầu trang. Các ô bật luật và nút “Khôi phục” trông giống bộ lọc bên cạnh máy, xét nghiệm và nhóm lô. Mã giao diện gọi lưu ngay khi đổi ô chọn. Không thử ghi thay đổi.

**Nên sửa.** Mặc định hiển thị bản tóm tắt luật và nút “Chỉnh cấu hình chung”. Khi chỉnh, cho xem khác biệt trước khi lưu hoặc khôi phục. Giữ bộ lọc thời gian và chế độ biểu đồ ở gần đồ thị. Kiểm tra rằng đổi khoảng xem không tác động đến thiết lập luật.

<a id="the-04"></a>

### 04 · Six Sigma & Sai số

[Nghiệp vụ của thẻ 04 →](nghiep-vu.md#the-04)

**Đã thử.** Từ Westgard chuyển sang Sigma, lựa chọn Urea được giữ. Urea chưa có kỳ và có nút tạo kỳ. Chuyển sang Glucose hiển thị kỳ 11/2026 với hai mức 2.90 và 3.47, kèm phân loại bằng chữ. Bảng phía dưới cho thấy nguồn IQC, trạng thái rà soát và số mẫu ngoại kiểm.

**Vướng ở đâu.** Hai thẻ kết quả đặt CV, Bias, DPMO và Yield cùng lúc. Khối khuyến nghị dài đẩy số liệu nguồn xuống dưới màn hình. Với Urea, lời nhắc chưa có kỳ lặp lại ở hai vùng.

**Nên sửa.** Giữ Sigma, phân loại, CV, Bias và trạng thái dữ liệu trên thẻ. Cho mở các chỉ số bổ sung khi cần. Đặt liên kết “Xem dữ liệu mức 1” ngay tại kết quả. Nếu dữ liệu cần rà soát lại, hiện lý do ngay cạnh số Sigma. Khi chưa có kỳ chỉ cần một lời hướng dẫn và một nút bắt đầu.

## Chất lượng

<a id="the-05"></a>

### 05 · Phân tích ngoại kiểm

[Nghiệp vụ của thẻ 05 →](nghiep-vu.md#the-05)

**Đã thử.** Xem Tổng quan, Lịch, Báo cáo và Khắc phục. Tổng quan trình bày 3/3 kết quả chấp nhận cùng diễn biến z-score qua ba đợt. Đợt 11/2026 ở “Tất cả máy” báo “Chưa ký xem xét”, lịch sử 0. Chọn AU480-A hiện “Đã xem xét”, lịch sử 2 mục. Đã kiểm tra lại sau khi rời thẻ và quay về.

**Vướng ở đâu.** Phạm vi tổng hợp chỉ có một máy trong ví dụ này. Hai hồ sơ ký độc lập theo thiết kế, nhưng người dùng dễ tưởng mất chữ ký. Vùng xem trước cao 164 px cho nội dung cao 938 px, bên cạnh vùng chỉnh sửa có thanh cuộn riêng.

**Nên sửa.** Ghi “Phiếu tổng hợp · Chưa ký” hoặc “Phiếu AU480-A · Đã xem xét”. Thêm đường dẫn đến phiếu còn lại kèm tình trạng. Cho phóng to biểu mẫu và thu lịch sử. Khi chuyển phạm vi, đồng bộ cả nhãn trên bản xem trước và nút ký.

<a id="the-06"></a>

### 06 · Khắc phục sự cố

[Nghiệp vụ của thẻ 06 →](nghiep-vu.md#the-06)

**Đã thử.** Mở hồ sơ Glucose đã đóng, chuyển từ toàn bộ hồ sơ sang từng bước, xem lịch sử 10 mốc và bước cho phép hoạt động trở lại. Cách tách hồ sơ đã lập khỏi lần chạy chưa lập, kèm người phụ trách và hạn, hỗ trợ bàn giao tốt.

**Vướng ở đâu.** Đầu hồ sơ vẫn ghi “Đã dừng / giữ kết quả” cạnh “Đã đóng”. Phải vào bước “Cho hoạt động trở lại” mới thấy “Đã cho phép”. Trên màn hình thấp, danh sách bước và nội dung cùng có vùng cuộn riêng.

**Nên sửa.** Đưa quyết định gần nhất lên đầu và ghi rõ “Xử lý ban đầu” trước trạng thái dừng. Thêm “Bước 7/7” khi một phần danh sách bị khuất. Giữ nguyên bằng chứng lịch sử và phân biệt quyết định cho phép hoạt động với quyết định đóng hồ sơ.

<a id="the-07"></a>

### 07 · Báo cáo & Biểu mẫu

[Nghiệp vụ của thẻ 07 →](nghiep-vu.md#the-07)

**Đã thử.** Mở số liệu tháng 12 chưa ký, chuyển biên bản sang tháng 11 đã ký. Bộ chọn khóa kỳ chuyển đồng bộ sang tháng 11, nút khóa chuyển thành “Kỳ này đã khoá” và bị vô hiệu hóa. Mở chi tiết Glucose thấy 62 điểm QC, 60 dùng thống kê, 2 bị loại, 1 huỷ.

**Vướng ở đâu.** Người đọc có thể cộng nhầm vì tổng 62 đã loại trừ điểm huỷ. Quy ước này nằm trong chú giải tiêu đề cột. Nút chi tiết dùng biểu tượng trông giống tùy chỉnh.

**Nên sửa.** Viết “62 điểm chưa huỷ · 60 dùng thống kê · 2 bị loại” và “1 điểm đã huỷ tính riêng”. Đổi nút thành “Xem chi tiết”. Hiện tháng, năm và phạm vi áp dụng ngay trong nhãn khóa kỳ. Với dữ liệu có điểm chưa đánh giá cần hiện riêng số đó.

## Vận hành

<a id="the-08"></a>

### 08 · Sổ sự kiện máy

[Nghiệp vụ của thẻ 08 →](nghiep-vu.md#the-08)

**Đã thử.** Danh sách mô phỏng trống. Mở “Ghi sự kiện” rồi huỷ. Biểu mẫu mặc định Hiệu chuẩn, AU480-A, ngày hiện tại và “Trước khi chạy QC”. Có lựa chọn toàn máy hoặc một số xét nghiệm, đếm 0/5 đã chọn. Nút lưu và huỷ luôn dễ thấy.

**Vướng ở đâu.** Màn hình trống dành phần lớn diện tích cho tiêu đề bảng. Máy và thời điểm có sẵn dễ được giữ nguyên do thói quen. Chức năng xuất sổ nằm sau dấu ba chấm.

**Nên sửa.** Thêm một dòng hướng dẫn về mục đích ghi sự kiện. Hiện tóm tắt máy, thời điểm và phạm vi ngay trước nút ghi. Có thể đặt tên “Xuất sổ” cho menu. Cần thử thêm danh sách có nhiều loại sự kiện và sự kiện đã huỷ.

<a id="the-09"></a>

### 09 · Kho vật tư & hoá chất

[Nghiệp vụ của thẻ 09 →](nghiep-vu.md#the-09)

**Đã thử.** Từ Tổng quan kho bấm “Lô sắp hết hạn 2”, ứng dụng mở đúng Tồn kho và chọn 0–30 ngày. Nhãn còn 25 và 26 ngày dễ đọc. Đã thử cả khi mở và thu thanh điều hướng.

**Lỗi hiển thị tái hiện được.** Với thanh bên mở, bảng rộng 1.060 px trong khung 990 px. Bốn cột số chỉ rộng khoảng 37 px mỗi cột. Ở dòng Đầu côn 200 µL, các số nhập 1.000, xuất 220 và cuối kỳ 780 bị bẻ dòng giữa chữ số. Khi thanh bên thu lại, cột tăng lên 50 px nhưng 1.000 vẫn bị chia hai dòng. Đây là vấn đề trình bày, chưa có dấu hiệu sai số liệu nguồn.

**Nên sửa.** Giữ số và dấu phân cách trên cùng một dòng, căn phải, dùng chữ số có chiều rộng bằng nhau. Chừa chiều rộng tối thiểu theo số dài nhất. Cho tên hàng xuống dòng trước khi thu cột số. Nếu cần cuộn ngang, giữ cố định mặt hàng và số lô. Kiểm tra cả số 0, số hàng nghìn và số thập phân ở hai trạng thái thanh bên.

<a id="the-10"></a>

### 10 · So sánh hoá chất

[Nghiệp vụ của thẻ 10 →](nghiep-vu.md#the-10)

**Đã thử.** Từ Kho bấm “Chưa so sánh” của Glucose. Hộp tạo mới tự điền lô GLU-R-1126. Đóng hộp, mở lịch sử thấy hồ sơ Glucose ngày 18/11 với cùng số lô mới, 24 cặp, Bias 0.329%, trạng thái “Đang nhập”. Mở thông tin hồ sơ cũ thấy ô “Lô mới từ kho” trống. Đã đóng mà không lưu.

**Vướng ở đâu.** Kho nhận hồ sơ theo liên kết định danh. Trùng số lô chưa đủ xác nhận cùng một lô kho. Tuy vậy, người dùng có thể tạo thêm hồ sơ thay vì tiếp tục nhập. “Đạt sàng lọc” và “Đang nhập” cùng đúng nhưng đang nằm ở hai khu vực.

**Nên sửa.** Khi chưa có liên kết, ghi “Chưa có hồ sơ liên kết”. Nếu tìm thấy hồ sơ cùng hoá chất và số lô, hiển thị ngày, đơn vị, số cặp và nút xem trước khi tạo. Chỉ liên kết sau khi người có quyền xác nhận. Gom hai nhãn thành “Đạt sàng lọc · Hồ sơ chưa chốt”.

## Hệ thống

<a id="the-11"></a>

### 11 · Cấu hình chung

[Nghiệp vụ của thẻ 11 →](nghiep-vu.md#the-11)

**Đã thử.** Xem danh sách máy, Mean/SD, chuyển tiếp lô và bảng TEa. Chuyển Mức 1 sang Mức 2 cập nhật đúng lô BIO-2611-L2 và 5/5 đã gán. Nút “Lưu Mean/SD mức này” nói rõ phạm vi ghi.

**Vướng ở đâu.** Tám mục con có cùng trọng lượng thị giác. Nhãn “Lô & Nhóm QC 4 / 2” trông giống tỷ lệ tiến độ. Với người cài lần đầu, chưa rõ bước nào là điều kiện của bước tiếp theo.

**Nên sửa.** Dùng “4 lô · 2 nhóm”. Thêm chỉ dẫn lần đầu theo thứ tự máy → xét nghiệm → Panel → nhóm lô → Mean/SD. Cho phép ẩn chỉ dẫn khi cấu hình xong. Giữ thanh chọn mức và thông tin số đã gán ngay cạnh nhau.

<a id="the-12"></a>

### 12 · Người dùng

[Nghiệp vụ của thẻ 12 →](nghiep-vu.md#the-12)

**Đã thử.** Xem ba vai trò và mở biểu mẫu KTV. Quyền truy cập chia theo nhóm, tách khỏi ba quyền nghiệp vụ. Các biểu tượng thao tác có tên truy cập cụ thể theo tài khoản. Đóng bằng “Huỷ”.

**Vướng ở đâu.** Danh sách ghi 9/14 thẻ, hộp chỉnh sửa ghi 9/10. Số đầu so với toàn ứng dụng, số sau so với giới hạn vai trò. Hai mẫu số thiếu nhãn phân biệt. Cụm nút đặt lại mật khẩu, khoá và xoá nằm sát nhau.

**Nên sửa.** Dùng “9/10 thẻ của KTV” ở cả hai nơi, bổ sung “4 thẻ hệ thống dành cho quản trị” khi cần. Tách thao tác quản lý tài khoản nhạy cảm khỏi chỉnh thông tin thường dùng.

<a id="the-13"></a>

### 13 · Nhật ký hoạt động

[Nghiệp vụ của thẻ 13 →](nghiep-vu.md#the-13)

**Đã thử.** Tìm GLU-R-1126 rồi Glucose. Từ 1.016 dòng còn 162 dòng Glucose, chia 4 trang. Trạng thái kiểm tra chuỗi vẫn áp dụng toàn bộ nhật ký. Menu mở thêm cho phép xuất CSV hoặc lưu trữ.

**Vướng ở đâu.** Tìm theo lô trả về nhiều dòng sửa so sánh với mã phiên bản dài, khó đọc lướt. Phạm vi kiểm tra chuỗi chỉ rõ khi xem chú giải. Không thấy bộ lọc riêng theo loại hành động ở thanh chính.

**Nên sửa.** Cho lọc thêm hành động hoặc phân hệ. Tóm tắt thay đổi trên một dòng, cho mở đầy đủ và sao chép mã phiên bản. Hiện “Đã kiểm tra 1.016 dòng toàn nhật ký” cạnh số kết quả lọc. Không thay dữ liệu ghi nhận gốc.

<a id="the-14"></a>

### 14 · Cài đặt & Kết nối

[Nghiệp vụ của thẻ 14 →](nghiep-vu.md#the-14)

**Đã thử.** Xem thông tin đơn vị, logo, quản trị dữ liệu, tự khoá, lịch sao lưu, nhắc việc và các khu vực kết nối. Bản xem trước logo tiện để rà tên dài. Mỗi nhóm có nút lưu riêng.

**Vướng ở đâu.** Trang có 9 tiêu đề cấp hai. Người cần LIS phải đi qua nhiều phần khác. Nút đỏ “Xoá sạch dữ liệu” cùng hàng với sao lưu và nhật ký lỗi, trong khi chế độ vận hành khóa chức năng này nằm ở hàng dưới. Chưa thử quy trình xác nhận xoá.

**Nên sửa.** Thêm mục lục nhảy đến từng nhóm. Đưa trạng thái chế độ vận hành, lần sao lưu gần nhất và kết nối lên đầu. Tách các hành động không thể hoàn tác thành vùng riêng có giải thích, phân biệt tính năng chạy trên Electron với tính năng có thể thử trên trình duyệt.

## Căn cứ và giới hạn

- Đánh giá trực tiếp trên bản 1.2.2, dữ liệu mô phỏng. Không ghi điểm, đổi luật, ký, khóa kỳ, đổi quyền, gửi dữ liệu hay tạo hồ sơ. Ứng dụng tự ghi nhận lần đăng nhập trong nhật ký mẫu.
- Đã đối chiếu thao tác lưu luật trong [`app/renderer/pages/WestgardPage.tsx`](<../../../app/renderer/pages/WestgardPage.tsx>) và [`app/renderer/store/westgard-store.ts`](<../../../app/renderer/store/westgard-store.ts>), cách nhận liên kết lô trong [`app/main/ipc/reagent-handlers.ts`](<../../../app/main/ipc/reagent-handlers.ts>) và [`app/main/ipc/shift-reminders.ts`](<../../../app/main/ipc/shift-reminders.ts>), cách đếm điểm trong [`app/renderer/pages/report/MonthlyReviewTable.tsx`](<../../../app/renderer/pages/report/MonthlyReviewTable.tsx>) và phạm vi phiếu trong [`docs/APP-PLAN.md`](<../../../docs/APP-PLAN.md>).
- Phạm vi còn lại gồm thử quyền KTV và Chỉ xem bằng phiên riêng, thao tác ghi trên dữ liệu kiểm thử, in và xuất tệp, phục hồi, kết nối LIS thực và kiểm tra bố cục trên các màn hình khác. Điểm ưu tiên là nhận định về giao diện, chưa phải số liệu đo từ nghiên cứu người dùng hay kết luận thẩm định chuyên môn.
