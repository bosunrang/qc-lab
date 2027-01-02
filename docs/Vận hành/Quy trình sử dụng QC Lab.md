# Quy trình sử dụng QC Lab

Tài liệu hướng dẫn dùng QC Lab 1.2.0 từ lúc cài đặt tới khi khoá kỳ báo cáo, theo thứ tự công việc và theo từng thẻ. Công thức nằm ngay trong thẻ dùng nó, kèm ví dụ số. Bảng tra công thức gộp ở [Phụ lục A](#phụ-lục-a-bảng-tra-công-thức).

Các ngưỡng trong tài liệu là **mặc định của phần mềm**, không phải yêu cầu của ISO 15189 hay CLSI. Phòng xét nghiệm (PXN) quyết định giá trị áp dụng trong SOP của mình.

## Mục lục

- [1. Toàn cảnh](#1-toàn-cảnh)
- [2. Chuẩn bị ban đầu](#2-chuẩn-bị-ban-đầu)
- [3. Lịch công việc định kỳ](#3-lịch-công-việc-định-kỳ)
- [4. Tổng quan](#4-tổng-quan)
- [5. Nhập QC & Biểu đồ](#5-nhập-qc--biểu-đồ)
- [6. Phân tích Westgard](#6-phân-tích-westgard)
- [7. Six Sigma & Sai số](#7-six-sigma--sai-số)
- [8. Kho vật tư & hoá chất](#8-kho-vật-tư--hoá-chất)
- [9. So sánh hoá chất](#9-so-sánh-hoá-chất)
- [10. Phân tích ngoại kiểm](#10-phân-tích-ngoại-kiểm)
- [11. Khắc phục sự cố](#11-khắc-phục-sự-cố)
- [12. Báo cáo & Biểu mẫu](#12-báo-cáo--biểu-mẫu)
- [13. Cấu hình chung](#13-cấu-hình-chung)
- [14. Người dùng](#14-người-dùng)
- [15. Nhật ký hoạt động](#15-nhật-ký-hoạt-động)
- [16. Cài đặt & Kết nối](#16-cài-đặt--kết-nối)
- [17. Sổ sự kiện máy](#17-sổ-sự-kiện-máy)
- [18. Tình huống thường gặp](#18-tình-huống-thường-gặp)
- [Phụ lục A. Bảng tra công thức](#phụ-lục-a-bảng-tra-công-thức)
- [Phụ lục B. Ngưỡng mặc định](#phụ-lục-b-ngưỡng-mặc-định)

---

## 1. Toàn cảnh

### 1.1. Luồng công việc chính

1. **Cấu hình chung**: khai máy, TEa, xét nghiệm, Panel, lô QC và Mean/SD.
2. **Nhập QC & Biểu đồ**: nhập kết quả nội kiểm hằng ngày. App tính Z và xét luật Westgard ngay khi lưu.
3. Lần chạy **đạt**: tiếp tục làm việc. Lần chạy **bị loại**: giữ kết quả bệnh nhân, sang **Khắc phục sự cố** lập hồ sơ NCE.
4. **Phân tích ngoại kiểm**: nhập báo cáo của trung tâm, xem xét, lập hồ sơ khi không đạt. Bias ngoại kiểm được dùng cho Six Sigma.
5. **Six Sigma & Sai số**: ghép TEa, Bias và CV để đánh giá phương pháp và chọn thiết kế QC.
6. **Báo cáo & Biểu mẫu**: in báo cáo, ký biên bản tháng, khoá kỳ.

### 1.2. Vai trò và quyền

| Vai trò | Thẻ được dùng | Được ghi dữ liệu |
| --- | --- | --- |
| **Quản trị** | Cả 14 thẻ | Có, gồm cấu hình và quản trị |
| **KTV** | Tổng quan và 9 thẻ thuộc các nhóm Nội kiểm, Chất lượng, Vận hành | Có, trong phạm vi nghiệp vụ |
| **Chỉ xem** | Như KTV, trừ Khắc phục sự cố | Không |

Quản trị viên có thể thu hẹp thẻ của từng tài khoản, nhưng không mở rộng quá vai trò. Ba quyền nghiệp vụ được cấp riêng cho KTV. Quản trị viên luôn có đủ cả ba.

| Quyền nghiệp vụ | Cho phép |
| --- | --- |
| **Cấu hình tiêu chí QC** | Lập dải Mean/SD ở Nhập QC, đặt TEa ở Six Sigma, ký biên bản tháng |
| **Cho phép hoạt động trở lại sau sự cố** | Ghi quyết định ảnh hưởng bệnh nhân và cho hoạt động trở lại |
| **Duyệt đóng hồ sơ NCE** | Duyệt hoặc trả lại hồ sơ, ký xem xét ngoại kiểm |

### 1.3. Máy chính và máy trạm

- **Máy chính** cài QC Lab và giữ toàn bộ dữ liệu. Máy này phải mở thì máy trạm mới dùng được.
- **Máy trạm** mở app bằng Edge hoặc Chrome qua mạng nội bộ. Máy trạm nhập QC, xử lý NCE, Sigma, ngoại kiểm, so sánh hoá chất và ghi kho.
- **Chỉ làm được trên máy chính**, kể cả khi đăng nhập bằng tài khoản quản trị: tài khoản, danh mục, lô, Mean/SD ở Cấu hình chung, bảng TEa, cấu hình luật Westgard, ký biên bản tháng, khoá kỳ, nhật ký, sao lưu và cài đặt.
- Trên máy trạm không có thẻ Người dùng và Nhật ký. Cấu hình chung và Cài đặt chỉ xem, riêng hàng chờ LIS vẫn nhận hoặc bỏ được.

### 1.4. Thuật ngữ

| Từ | Nghĩa trong app |
| --- | --- |
| Lần chạy | Các mức QC được chạy cùng một đợt. App kết luận theo cả lần chạy |
| Mean/SD mục tiêu | Giá trị đang dùng để tính Z, chốt vào từng điểm lúc nhập |
| Dải NSX, dải PXN | Mean/SD theo nhà sản xuất, Mean/SD do PXN tự lập |
| TEa | Tổng sai số cho phép, tính theo % |
| NCE | Hồ sơ sự không phù hợp |
| CAPA | Điều tra nguyên nhân, khắc phục và đánh giá hiệu lực |

---

## 2. Chuẩn bị ban đầu

Làm một lần khi bắt đầu dùng, theo đúng thứ tự vì bước sau cần dữ liệu của bước trước.

| Bước | Việc | Nơi thực hiện |
| --- | --- | --- |
| 1 | Gửi **Mã máy** cho bên cấp phần mềm, dán **Mã kích hoạt**, bấm **Kích hoạt phần mềm** | Màn hình kích hoạt |
| 2 | Tạo tài khoản quản trị đầu tiên (mật khẩu từ 8 ký tự) | **Thiết lập ban đầu** |
| 3 | Nhập tên đơn vị, khoa, địa chỉ, logo | Cài đặt & Kết nối |
| 4 | Đặt lịch sao lưu tự động, chọn thư mục ở ổ khác hoặc máy khác | Cài đặt & Kết nối |
| 5 | Đặt hạn xử lý NCE, thời gian theo dõi tái diễn, ma trận nguy cơ theo SOP | Cài đặt & Kết nối |
| 6 | Tạo tài khoản cho nhân viên, cấp quyền nghiệp vụ | Người dùng |
| 7 | Thêm máy xét nghiệm | Cấu hình chung |
| 8 | Lập hồ sơ TEa của PXN | Cấu hình chung → Bảng TEa tham chiếu |
| 9 | Thêm xét nghiệm, chọn nguồn TEa, gán máy | Cấu hình chung → Danh mục xét nghiệm |
| 10 | Tạo Panel QC cho từng máy | Cấu hình chung → Panel QC |
| 11 | Thêm lô QC từng mức, tạo nhóm lô | Cấu hình chung → Lô & Nhóm QC |
| 12 | Nhập Mean/SD từng mức | Cấu hình chung → Mean/SD |
| 13 | Kết nối máy trạm (mục 2.1) | Khay hệ thống của máy chính |
| 14 | Nhập thử, đối chiếu với cách làm cũ. Dùng **Xoá sạch dữ liệu** nếu cần làm lại | Cài đặt & Kết nối |
| 15 | Khi bắt đầu dùng thật, bấm **Bật chế độ vận hành** | Cài đặt & Kết nối |

> **Bật chế độ vận hành không thể đảo ngược.** Từ lúc đó app khoá vĩnh viễn chức năng xoá sạch dữ liệu. Phục hồi bản sao lưu cũng không tắt được chế độ này.

Trước khi dùng thật, nên chạy bộ ca thẩm định và lưu biên bản. Xem [Thẩm định tính toán](../VALIDATION.md).

### 2.1. Kết nối máy trạm

1. Trên máy chính, bấm chuột phải biểu tượng QC Lab ở khay hệ thống → **Địa chỉ cho máy nhân viên…**.
2. Lần đầu trên mỗi máy trạm, mở địa chỉ đó bằng `http://`. Trang hướng dẫn cho tải và cài chứng chỉ gốc.
3. Khi Windows hỏi xác nhận, so **Thumbprint** với dấu vân tay hiện trên máy chính. Chỉ cài khi trùng.
4. Từ lần sau mở bằng `https://`.

Cổng mặc định là 3200. Chỉ dùng trong mạng nội bộ, không mở cổng này ra Internet. Nên bật **Khởi động cùng Windows** ở khay hệ thống của máy chính.

### 2.2. Đăng nhập hằng ngày

- Tài khoản mới hoặc vừa được đặt lại mật khẩu phải đổi mật khẩu ở lần đăng nhập đầu.
- Nhập sai mật khẩu 5 lần khi đăng nhập từ máy trạm, hoặc khi app hỏi lại mật khẩu, thì phải chờ 15 phút.
- Phiên không thao tác 15 phút (mặc định) sẽ tự khoá. Nhập lại mật khẩu để tiếp tục, nội dung đang gõ vẫn còn.
- Phiên trên máy trạm kết thúc sau 8 giờ không thao tác hoặc 24 giờ từ lần nhập mật khẩu. Lưu phần đang nhập trước khi rời máy lâu.
- Tên đăng nhập không phân biệt chữ hoa, chữ thường.
- Một số thao tác quan trọng yêu cầu nhập lại mật khẩu dù đang đăng nhập.

---

## 3. Lịch công việc định kỳ

### Mỗi ngày

1. Mở **Tổng quan**, xem **Công việc trong ca**.
2. Chạy QC đủ các mức, nhập ở **Nhập QC & Biểu đồ** trước khi trả kết quả bệnh nhân.
3. Lần chạy đạt: tiếp tục làm việc. Có cảnh báo 1-2s: xem lại biểu đồ, chưa cần lập hồ sơ.
4. Lần chạy bị loại: làm theo [mục 5.4](#54-khi-lần-chạy-bị-loại).
5. Khi hiệu chuẩn, đổi lô hoá chất, bảo trì hoặc sửa chữa máy, vào **Vận hành → Sổ sự kiện máy** để ghi nhận.
6. Ghi phiếu nhập, xuất kho trong ngày.

### Mỗi tuần

1. Xem biểu đồ Levey-Jennings và **Xu hướng CUSUM** của từng xét nghiệm.
2. Mở **Khắc phục sự cố**, xử lý hồ sơ và hành động quá hạn.
3. Xem lịch ngoại kiểm sắp tới hạn nộp.
4. Xem lô sắp hết hạn và mặt hàng hết tồn.

### Mỗi tháng

1. Đóng hoặc cập nhật các hồ sơ NCE của tháng.
2. Kiểm kê kho.
3. Thêm kỳ Sigma tháng, chọn CV và Bias, xác nhận rà soát.
4. In báo cáo nội kiểm, ký **Biên bản xem xét QC tháng**.
5. Khoá kỳ báo cáo.
6. Xuất một bản sao lưu cất riêng và thử kiểm tra bản sao lưu đó.

### Mỗi đợt ngoại kiểm

Thêm lịch → chạy mẫu → ghi nhận nộp → nhập báo cáo PDF → ký xem xét → lập hồ sơ nếu không đạt.

### Mỗi năm

1. In tổng kết năm ngoại kiểm.
2. Rà lại hồ sơ TEa, ma trận nguy cơ, quyền của từng tài khoản.
3. Thẩm định lại phần tính toán sau mỗi lần cập nhật phiên bản.
4. Lưu trữ nhật ký cũ nếu cần.

---

## 4. Tổng quan

**Dùng để** xem việc cần làm trong ca. **Người dùng:** mọi vai trò.

1. **Công việc trong ca** chia hai nhóm. Bấm **Xem tất cả** hoặc chuông **Công việc** để mở danh sách và đi tới từng việc.
   - **Cần xử lý** gồm điểm bị loại, điểm đã huỷ do sự cố mà chưa chạy lại, hồ sơ NCE và lịch ngoại kiểm quá hạn, lô hết hạn, tồn dưới mức tối thiểu, bảo trì quá hạn và lỗi hoặc trễ sao lưu tự động.
   - **Theo dõi** gồm mức thiếu Mean/SD, cảnh báo QC, hạn sắp tới, lô đã xuất chưa so sánh (kể cả khi đã hết tồn hoặc hết hạn) và công việc cuối tháng.
   - **Xem biên bản** mở tháng liền trước có dữ liệu QC chưa khoá khi chưa ký hoặc cần ký lại. Khi bản ký đã khớp, quản trị viên thấy **Xem kỳ** để kiểm tra trước khi khoá.
   - Trong **Cài đặt & Kết nối → Nhắc việc trên Tổng quan**, quản trị viên trên máy chính chọn máy và ngày bảo trì hoặc mặt hàng và số lượng tối thiểu. Bấm **Lưu mốc nhắc**. Để xoá mốc đã đặt, chọn lại rồi bấm **Bỏ mốc**.
   - Với **Tồn tối thiểu**, chọn **Tất cả mặt hàng** để đặt một số nguyên theo đơn vị của từng mặt hàng, kể cả hàng mới. Ví dụ, mốc 3 tương ứng với 3 hộp hoặc 3 chai tuỳ mặt hàng. Mốc riêng luôn được ưu tiên. Bỏ mốc riêng thì mặt hàng dùng lại mốc chung. Bỏ mốc chung vẫn giữ các mốc riêng.
   - Hệ thống nhắc trước 7 ngày bảo trì và 30 ngày hết hạn hàng còn tồn. Sự kiện bảo trì từ ngày hẹn sẽ ẩn lời nhắc. Đặt ngày mới cho lần kế tiếp. Không cộng lô hết hạn vào số lượng còn dùng được.
2. **Tỷ lệ điểm QC đạt**: chọn Hôm nay, 7, 14 hoặc 30 ngày.
3. **Giám sát theo máy**: lọc theo Vi phạm, Cảnh báo, Chưa đủ mức, Chưa chạy, Đạt hoặc Thiếu Mean/SD.
4. Biểu đồ Z-score theo máy: chọn ngày và lần chạy để so các xét nghiệm trên cùng một thang.

**Công thức**

```text
Tỷ lệ đạt (%) = Số điểm đạt / Số điểm đã đánh giá × 100
```

Điểm cảnh báo và mọi điểm thuộc lần chạy bị loại **không** được tính là đạt. Vì vậy tỷ lệ này thấp hơn cách chỉ đếm điểm vi phạm.

---

## 5. Nhập QC & Biểu đồ

**Dùng để** nhập kết quả nội kiểm, xem Levey-Jennings, lập dải Mean/SD của PXN và huỷ điểm sai.

### 5.1. Nhập kết quả

1. Chọn máy và xét nghiệm trong **Danh mục nội kiểm**. **Chưa chạy** là hôm nay chưa có kết quả QC. Xét nghiệm có lần gần nhất bị loại hoặc cảnh báo vẫn ghi **Loại** hoặc **Cảnh báo** cho tới khi chạy lại. Nhóm lô mới chạy một phần ghi **Chưa đủ mức**.
2. Ở **Bảng nhập QC**, bấm **Tới hôm nay** để về hàng của ngày hiện tại.
3. Gõ kết quả từng mức. Dấu chấm hoặc dấu phẩy thập phân đều được. Rời ô hoặc nhấn Enter là lưu.
4. Xem các cột **Cảnh báo**, **Loại bỏ** và **Chấp nhận**: `A` là đạt, `W(A)` là đạt kèm cảnh báo, `R` là bị loại.
5. Cần chạy thêm trong ngày thì bấm **Thêm** ở ô của mức đó. Khi lần chạy bị loại, app tự mở sẵn ô chạy lại.
6. Ghi chú của ngày nhập ở cột **Ghi chú**, tối đa 1.000 ký tự.

App hỏi lại khi giá trị vượt ±5SD, thường do gõ sai dấu thập phân. App từ chối khi ngày ở tương lai, kỳ đã khoá, máy ngừng hoạt động, lô chưa mở hoặc đã hết hạn tại ngày chạy.

Nếu nhập bù một ngày cũ làm đổi kết luận của lần chạy khác, app liệt kê thay đổi và yêu cầu lý do từ 10 ký tự.

Nếu nhập bù cho ngày lô cũ còn dùng, app mở hộp **Chọn lô của kết quả này**. Chọn lô cũ thì điểm được chấm theo Mean/SD của lô đó vào ngày ấy. Điểm nhập bù bị loại cũng vào hàng chờ lập hồ sơ NCE.

Khi một mức đã nhận từ LIS, mức nhập tay sau đó mặc định ghép vào cùng lần chạy. Nếu thật sự là lần khác, bấm **Thêm**.

### 5.2. Cách app tính Z

```text
Z = (Kết quả − Mean mục tiêu) / SD mục tiêu
```

*Ví dụ:* Mean 5,0; SD 0,20; kết quả 5,45 → Z = (5,45 − 5,0) / 0,20 = **2,25**. Điểm vượt +2SD nên có cảnh báo 1-2s.

Mean/SD được chốt vào điểm lúc nhập. Đổi dải sau này không làm đổi Z của điểm cũ.

### 5.3. Biểu đồ và thống kê

**Biểu đồ Levey-Jennings** hiện Mean, SD, CV thực tế bên cạnh giá trị mục tiêu.

```text
Mean  = Σx / n
SD    = √[ Σ(x − Mean)² / (n − 1) ]
CV(%) = SD / |Mean| × 100
```

*Ví dụ:* 5,0 – 5,2 – 4,9 – 5,1 – 4,8 → Mean 5,00; SD 0,158; CV 3,16%.

- Thống kê bỏ điểm đã huỷ và **toàn bộ** lần chạy bị loại.
- Dưới 20 kết quả hoặc dưới 10 ngày, app ghi là số liệu tạm thời.

### 5.4. Khi lần chạy bị loại

1. **Dừng hoặc giữ kết quả bệnh nhân** liên quan.
2. Không xoá hay sửa điểm bị loại. Đó là bằng chứng.
3. Kiểm tra vật liệu QC, hoá chất, hiệu chuẩn, máy và thao tác. Xử lý nguyên nhân.
4. Chạy lại **đủ mọi mức**, nhập vào ô chạy lại.
5. Sang **Khắc phục sự cố** → **Lần chạy QC** → **Lập hồ sơ** ([mục 11](#11-khắc-phục-sự-cố)).

QC chạy lại đạt không tự xác nhận các kết quả bệnh nhân đã trả trước đó là đúng.

### 5.5. Huỷ điểm QC

App không xoá hẳn điểm QC. Ở **Điểm trong khoảng xem**, bấm biểu tượng thùng rác ở dòng của điểm, chọn **Loại huỷ** rồi bấm **Huỷ điểm này**:

| Loại huỷ | Mở hồ sơ NCE | Lý do |
| --- | --- | --- |
| Kết quả QC thực tế không hợp lệ | Luôn mở | Khuyến nghị ghi |
| Nhập sai dữ liệu | Không mở | Khuyến nghị ghi bằng chứng |
| Lý do khác | Người huỷ chọn | Bắt buộc, từ 5 ký tự |

Điểm thuộc lần chạy bị loại luôn phải ghi lý do từ 10 ký tự. Không huỷ điểm chỉ để làm đẹp số liệu.

### 5.6. Lập dải Mean/SD của PXN

Phần **Thống kê toàn bộ & Dải kiểm soát** hiện nút **Thiết lập dải PXN** khi đủ điều kiện:

- Từ **20 kết quả** trên **20 ngày** khác nhau, SD lớn hơn 0.
- Không tính lần chạy bị loại. Điểm cảnh báo 1-2s vẫn được tính.

Các bước:

1. Bấm **Thiết lập dải PXN**, xem số liệu và phần rà soát tính ổn định.
2. App yêu cầu rà soát khi có một trong các dấu hiệu: xu hướng (7T), dịch chuyển (10x với 1–2 mức, 12x từ 3 mức), vi phạm luật báo sai số hệ thống, có điểm thiếu Mean/SD, hoặc chuỗi liên tục dài nhất chưa đủ 10 điểm (12 điểm từ 3 mức). Kiểm tra chuỗi rồi xác nhận đã rà soát.
3. Chọn **Dải đề xuất** hoặc **Chỉnh thủ công**.
4. Ghi giải trình từ 10 ký tự nếu Mean lệch hơn 1 SD hoặc SD lớn hơn 1,5 lần.
5. Nếu đang có sai số hệ thống: xác nhận đã xử lý nguyên nhân và nhập Bias đo được. `|Bias|` phải không quá `TEa / 4`. Ví dụ TEa 10% thì Bias phải trong ±2,5%.
6. Ghi lý do từ 10 ký tự và nhập lại mật khẩu.

Muốn quay về dải cũ, dùng **Hoàn dải nhà sản xuất** (lý do từ 5 ký tự). Đổi Mean/SD sẽ bắt đầu chuỗi Westgard và CUSUM mới. Không đổi Mean/SD để che sai số.

---

## 6. Phân tích Westgard

**Dùng để** xem lại toàn bộ vi phạm của một xét nghiệm và nhóm lô, theo dõi xu hướng, in báo cáo.

1. Ở **Thiết lập phân tích**, chọn xét nghiệm và **Nhóm lô QC** (đang vận hành, lịch sử hoặc song song).
2. Xem biểu đồ **Levey-Jennings** hoặc **Xu hướng CUSUM**, từng mức hoặc tổng hợp.
3. Bấm ô có biểu tượng lịch ở góc phải biểu đồ. Chọn 7, 14, 30, 60, 90 ngày hoặc **Toàn bộ**. Chọn **Tuỳ chỉnh** để nhập **Từ ngày** và **Đến ngày**. Levey-Jennings mặc định xem 30 ngày gần nhất của nhóm lô đang vận hành.
4. Đọc kết luận, luật vi phạm và loại sai số trong **Bảng điểm QC** dưới biểu đồ Levey-Jennings. Đổi khoảng ngày chỉ đổi phần hiển thị, không đổi kết luận.
5. Bấm **In PDF** hoặc **Xuất Excel** khi cần lưu.

### 6.1. Các luật

| Luật | Điều kiện | Loại sai số | Bật sẵn |
| --- | --- | --- | --- |
| 1-2s | 1 điểm vượt ±2SD | Cảnh báo | Mọi số mức |
| 1-3s | 1 điểm vượt ±3SD | Ngẫu nhiên | Mọi số mức |
| R4s | Cùng lần chạy: một mức vượt +2SD, một mức vượt −2SD, chênh hơn 4SD | Ngẫu nhiên | Mọi số mức |
| 2-2s | 2 điểm liên tiếp, hoặc 2 mức cùng lần chạy, cùng phía vượt 2SD | Hệ thống | 1–2 mức |
| 4-1s | 4 điểm liên tiếp cùng phía vượt 1SD | Hệ thống | 1–2 mức |
| 10x | 10 điểm liên tiếp cùng một phía của Mean | Hệ thống | 1–2 mức |
| 2of3-2s | Trong 3 kết quả có từ 2 điểm cùng phía vượt 2SD | Hệ thống | Từ 3 mức |
| 3-1s | 3 điểm liên tiếp, hoặc 3 mức, cùng phía vượt 1SD | Hệ thống | Từ 3 mức |
| 12x | 12 điểm liên tiếp cùng một phía của Mean | Hệ thống | Từ 3 mức |
| 6x, 8x, 9x | 6, 8, 9 điểm liên tiếp cùng một phía | Hệ thống | Không |
| 7T | 7 điểm liên tiếp cùng tăng hoặc cùng giảm trong một mức | Hệ thống | Không |

- Các luật đếm nhiều điểm xét cả trong từng mức và giữa các mức, trừ 7T (chỉ trong một mức) và 2of3-2s (mặc định xét các mức trong cùng lần chạy). Phạm vi này đổi được theo xét nghiệm.
- Xét nghiệm từ 3 mức: hai mức cùng phía vượt 2SD thì lần chạy bị loại ngay theo 2of3-2s, kể cả khi chưa nhập mức còn lại.
- Khi bật 2of3-2s trong từng mức: hai lần chạy đầu chuỗi cùng phía vượt 2SD thì lần thứ hai bị loại ngay, không chờ lần thứ ba.
- "Vượt" là lớn hơn hẳn. Điểm đúng bằng 2SD chưa vi phạm 1-2s.
- Một mức bị loại thì **cả lần chạy** bị loại.
- Chuỗi nhiều điểm bắt đầu lại khi đổi Mean/SD và từ lần QC xác minh đã cho hoạt động trở lại.
- QC Lab tự chọn bộ luật mặc định theo số mức QC đang vận hành. Dòng **Luật áp dụng** hiển thị các luật đang bật cho xét nghiệm đã chọn.
- Để đặt ngoại lệ, quản trị viên trên máy chính chọn đúng máy và xét nghiệm trong **Phân tích Westgard**, sau đó bấm **Cấu hình xét nghiệm**. Kiểm tra tên xét nghiệm, máy và số mức QC ở đầu bảng.
- Cột **Mặc định** cho biết hành động theo số mức QC. Trong **Thiết lập riêng**, chọn **Không dùng**, **Cảnh báo** hoặc **Loại bỏ** cho luật cần đổi. Các luật còn lại tiếp tục theo mặc định.
- Chọn **Mặc định Westgard** để bỏ ngoại lệ của một luật. Để bỏ toàn bộ hành động riêng của xét nghiệm này, bấm **Bỏ thiết lập riêng**, kiểm tra danh sách rồi bấm **Đưa vào bản nháp**. Phạm vi từng mức và liên mức được giữ nguyên.
- Bấm **Xem thay đổi**, kiểm tra lần cuối rồi bấm **Lưu cho** kèm tên xét nghiệm. Có thể bấm **Huỷ** rồi **Bỏ thay đổi** để bỏ nháp. Danh mục xét nghiệm cũng hiển thị các thiết lập đã lưu.
- Khi nâng cấp từ bản có cấu hình luật chung, các lần chạy mới dùng bộ mặc định theo số mức QC và ngoại lệ riêng đã lưu. Các lần chạy đã nhập giữ bộ luật có hiệu lực khi nhập.

### 6.2. CUSUM

CUSUM cộng dồn độ lệch nhỏ để thấy trôi dần sớm hơn luật từng điểm. CUSUM chỉ báo tín hiệu, không tự loại điểm.

Mặc định CUSUM hiển thị **Toàn bộ** lô. Khi xét nghiệm có từ hai mức QC, dùng ô chọn bên trái bộ lọc ngày để chuyển giữa **Tổng hợp** và **Từng mức**. Hai chế độ dùng chung khoảng xem. Khi chuyển sang Levey-Jennings rồi quay lại, mỗi biểu đồ giữ khoảng ngày riêng. Điểm đầu tiên trong khoảng vẫn giữ giá trị cộng dồn đã tính trước khi lọc.

```text
C+ = max(0; C+ trước + Z − k)
C− = min(0; C− trước + Z + k)
Báo tín hiệu khi C+ ≥ h hoặc C− ≤ −h        (mặc định k = 0,5; h = 4)
```

*Ví dụ:* Z lần lượt 0,9 – 1,8 – 0,9 – 1,9 – 0,9 – 0,9 → C+ = 0,4 – 1,7 – 2,1 – 3,5 – 3,9 – **4,3**. Lần thứ sáu báo tín hiệu dù chưa điểm nào vượt 2SD.

Điểm thuộc lần chạy bị loại không được cộng dồn vào CUSUM.

Khi quản trị viên đổi k hoặc h, các lần chạy đã nhập giữ nguyên giá trị và tín hiệu theo ngưỡng cũ. Lần chạy nhập sau đó được xét trên cả chuỗi bằng ngưỡng mới, nên đường CUSUM có thể đổi bậc ở chỗ này. Tiêu đề biểu đồ ghi cả hai ngưỡng và vạch ±h chuyển bậc theo. Bật CUSUM lần đầu thì cả chuỗi tính theo ngưỡng vừa đặt.

Khi lần chạy mới nhất có tín hiệu, trang **Nhập QC & Biểu đồ** ghi dòng **Cảnh báo CUSUM** phía trên bảng nhập, nêu mức và hướng lệch.

---

## 7. Six Sigma & Sai số

**Dùng để** đánh giá phương pháp theo TEa, chọn thiết kế QC và tính độ không đảm bảo đo (MU).

### 7.1. Các bước cho một kỳ

1. Chọn xét nghiệm ở **Thiết lập phân tích**, kiểm tra **Nguồn TEa vận hành**.
2. Ở **Số liệu theo kỳ**, bấm **+ Thêm kỳ** hoặc chọn dòng cần sửa. Chỉ dòng đang chọn hiện các ô nhập CV% và Bias% theo từng mức QC. Chọn tháng và năm ngay trên thanh tiêu đề để tìm kỳ cũ. Chọn **Tất cả tháng** và **Tất cả năm** để xem lại toàn bộ lịch sử.
3. Bấm biểu tượng **Nạp lô** (mũi tên xuống) trong ô **CV%**, chọn lô cho từng mức, bấm **Dùng dữ liệu đã chọn**, rồi **Xác nhận rà soát IQC**. Mức đang có CV nhập tay mặc định là **Giữ nguyên**, chỉ bị thay khi bạn chọn lô cho mức đó. Nếu nhập CV bằng tay, ứng dụng ghi nguồn là "Nhập tay" và bỏ liên kết lô của mức đó sau khi bạn xác nhận.
4. Bấm biểu tượng **Chi tiết** (máy tính) trong ô **Bias%**. Chọn **Lấy từ ngoại kiểm** hoặc thêm từng vòng, rồi bấm **Áp dụng Bias%**. Các ô CV và Bias nhập tay tự lưu khi bạn rời ô.
5. Đọc Sigma, **Tình trạng**, **Thiết kế QC theo Westgard Sigma Rules** và **Khuyến nghị cải thiện**.
6. Nếu cần MU, mở phần **Độ không đảm bảo đo (MU)**, bấm **Nhập MU** ở dòng của mức, nhập số liệu rồi **Áp dụng ngân sách MU**.
7. Chọn dòng của kỳ cần báo cáo, bấm **Xuất báo cáo** và chọn PDF hoặc Excel. Bản tổng hợp bao gồm mọi kỳ của xét nghiệm, kể cả các kỳ ngoài bộ lọc.

### 7.2. TEa

App dùng nguồn TEa đã chọn cho xét nghiệm: PXN, EFLM, CLIA hoặc Ricos. Nguồn đã chọn thiếu dữ liệu thì app báo thiếu, không tự đổi sang nguồn khác. Với nguồn PXN, TEa riêng của mức được ưu tiên hơn TEa chung.

Khi CLIA cho giới hạn tuyệt đối:

```text
TEa quy đổi (%) = |Giới hạn tuyệt đối / Mean| × 100
Quy tắc "lớn hơn giữa hai giá trị": TEa = max(TEa %; TEa quy đổi)
```

Đơn vị của xét nghiệm phải khớp đơn vị trong bảng TEa hoặc văn bản CLIA. Ví dụ glucose dùng được cả mmol/L và mg/dL. Khi đơn vị không khớp hoặc chưa có Mean, app ghi lý do và chưa tính TEa, không lấy riêng phần trăm. Với troponin độ nhạy cao (ng/L), giới hạn CLIA rất rộng ở nồng độ thấp nên cần khai TEa của PXN.

Nếu Sigma báo mẫu ngoại kiểm đã thay đổi hoặc cần rà soát, app vẫn hiện Bias đã lưu nhưng không gợi ý thiết kế QC. Mở **Chi tiết** ở cột Bias để lấy lại mẫu.

Mỗi kỳ vẫn lưu TEa lúc tạo để tra cứu, nhưng màn hình, Excel và PDF tính Sigma của mọi kỳ theo nguồn TEa vận hành hiện tại. Đổi nguồn hoặc bảng TEa thì Sigma của kỳ cũ cũng đổi, nên bản in lại có thể khác bản đã ký. Để đối chiếu, Excel có cột **TEa lúc lưu kỳ** và PDF ghi TEa này kèm nguồn ở Phụ lục A. Kỳ tạo lúc chưa có TEa thì để trống.

### 7.3. CV theo lô

App lấy điểm từ đầu lô tới cuối kỳ của cùng mức và cùng lô, bỏ lần chạy bị loại đã có hồ sơ NCE đóng.

| Số điểm | Trạng thái |
| --- | --- |
| Dưới 20 | Chưa đủ, chỉ ước tính |
| 20–29 | Tạm thời |
| Từ 30 | Đủ điều kiện |

Nếu lần chạy bị loại chưa có hồ sơ NCE đóng, app báo **Mất kiểm soát chưa xử lý**. CV vẫn nạp được để tính Sigma ước tính, nhưng app không gợi ý thiết kế QC cho tới khi xử lý xong.

### 7.4. Bias từ ngoại kiểm

```text
Bias từng vòng (%) = (Kết quả PXN − Giá trị đích) / |Giá trị đích| × 100
Bias dùng cho Sigma = Trung bình có dấu của các vòng
Bias dùng cho MU    = √(Σ Bias² / n)                 (RMS)
```

*Ví dụ:* kết quả 5,2, đích 5,0 → Bias +4,0%. Ba vòng +4%, +2%, −1% → Bias cho Sigma **+1,67%**, Bias cho MU **2,65%**. App cảnh báo vì Bias đổi dấu giữa các vòng.

Mặc định lấy 3 tháng báo cáo gần nhất, khuyến cáo có từ 3 mẫu. App bỏ mẫu có hồ sơ NCE kết luận lỗi hành chính hoặc lỗi chương trình.

### 7.5. Sigma và các chỉ số

```text
Sigma        = (TEa − |Bias|) / CV
DPMO         = [1 − Φ(Sigma − 1,5)] × 1.000.000
Tỷ lệ đạt %  = 100 − DPMO / 10.000
QGI          = |Bias| / (1,5 × CV)
CV cần đạt   = (TEa − |Bias|) / 4          (để đạt 4 sigma)
|Bias| cần đạt = TEa − 4 × CV              (để đạt 4 sigma)
```

Φ là hàm phân phối chuẩn tích luỹ.

| QGI | Nên ưu tiên cải thiện |
| --- | --- |
| Dưới 0,8 | Độ chụm (giảm CV) |
| 0,8 – 1,2 | Cả hai |
| Trên 1,2 | Độ chệch (giảm Bias) |

*Ví dụ:* TEa 10%, Bias 2%, CV 2% → Sigma = (10 − 2) / 2 = **4,0**; DPMO 6.210; tỷ lệ đạt 99,38%; QGI 0,67 nên ưu tiên giảm CV.

*Ví dụ dưới 4 sigma:* TEa 10%, Bias 1,5%, CV 2,5% → Sigma **3,4**; DPMO 28.716. Để đạt 4 sigma khi giữ Bias, CV phải còn (10 − 1,5) / 4 = 2,125%.

### 7.6. Thiết kế QC theo Sigma

N là tổng số kết quả QC, R là số lần chạy dùng để xét luật.

| Sigma | 2 mức QC | 3 mức QC |
| --- | --- | --- |
| Từ 6 | 1-3s · N2 R1 | 1-3s · N3 R1 |
| 5 đến dưới 6 | 1-3s, 2-2s, R4s · N2 R1 | 1-3s, 2of3-2s, R4s · N3 R1 |
| 4 đến dưới 5 | Thêm 4-1s · N4 R1 hoặc N2 R2 | Thêm 3-1s · N3 R1 |
| 3 đến dưới 4 | Thêm 8x · N4 R2 hoặc N2 R4 | Thêm 6x · N6 R1 hoặc N3 R2 (N3 R3 dùng 9x thay 6x) |
| Dưới 3 | Phải khắc phục phương pháp | Phải khắc phục phương pháp |

Bảng chỉ là gợi ý. App không tự đổi luật đang chạy. Xét nghiệm chỉ có 1 mức không có gợi ý. Từ 4 mức, app dùng bảng 3 mức.

Mở **Thiết kế QC theo Westgard Sigma Rules** để đối chiếu. Khi kỳ đã đủ điều kiện đề xuất chung, bảng hiển thị các luật loại lần chạy, các luật cảnh báo và những luật gợi ý chưa bật hoặc mới chỉ cảnh báo. Gợi ý lấy theo mức quyết định của kỳ đang xem. Cấu hình đối chiếu là cấu hình hiện tại của xét nghiệm, kể cả khi xem kỳ cũ. Dòng “Đã bật đủ” chỉ đối chiếu danh sách luật, không đánh giá tần suất chạy, phạm vi áp dụng hoặc hiệu năng phương pháp.

### 7.7. Độ không đảm bảo đo

```text
u(Rw)   = CV nội kiểm
u(bias) = √[ Bias(RMS)² + u(Cref)² ]
u_c     = √[ u(Rw)² + u(bias)² + u(cal)² ]
U       = k × u_c                          (mặc định k = 2)
U tuyệt đối = U(%) × Giá trị / 100
```

*Ví dụ:* CV 2%; Bias 1,5%; u(Cref) 0,8%; u(cal) 0,6% → u(bias) = 1,70%; u_c = 2,69%; **U = 5,39%**. Tại 5,0 mmol/L, U = ±0,27 mmol/L. U nhỏ hơn TEa 10% nên đạt.

- `u(Cref)` lấy từ nhà cung cấp ngoại kiểm hoặc chứng chỉ, `u(cal)` lấy từ chứng chỉ chất hiệu chuẩn. Nếu chứng chỉ ghi U thì u = U / k.
- Thiếu thành phần nào, app báo ngân sách chưa đủ và không coi thành phần đó bằng 0.
- Có cộng Bias vào MU hay không do người phụ trách quyết định. Tắt nhánh này khi Bias đã được hiệu chỉnh.

---

## 8. Kho vật tư & hoá chất

**Dùng để** quản lý nhập, xuất, tồn theo lô, hạn dùng và kiểm kê. Hướng dẫn chi tiết từng nút ở [Kho vật tư và hoá chất](<Kho vật tư và hoá chất.md>).

| Thẻ con | Việc chính |
| --- | --- |
| **Tổng quan** | Mặt hàng hết tồn, lô sắp hết hạn, giao dịch gần nhất |
| **Nhập xuất** | Ghi phiếu **Nhập kho**, **Xuất kho**, tra lịch sử, in báo cáo |
| **Tồn kho** | Xem tồn theo lô trong một khoảng ngày |
| **Kiểm kê** | Lập phiếu, nhập số đếm, chốt |
| **Danh mục** | Thêm mặt hàng, nhập danh sách từ Excel |

Trình tự: tạo mặt hàng ở **Danh mục** → ghi **Nhập kho** kèm số lô, hạn dùng → ghi **Xuất kho** khi dùng (app gợi ý lô có hạn gần nhất) → kiểm kê định kỳ → quản trị viên chốt trên máy chính.

**Công thức**

```text
Tồn cuối   = Tồn đầu + Nhập − Xuất − Huỷ + Điều chỉnh
Chênh lệch = Thực đếm − Tồn sổ
Số ngày    = Hạn dùng − Ngày chốt
```

*Ví dụ:* tồn đầu 10, nhập 50, xuất 35, huỷ 2, điều chỉnh −1 → tồn cuối **22**.

- Lô sắp hết hạn là lô còn tồn và còn 0–30 ngày. Số ngày âm nghĩa là đã quá hạn.
- Ô **Thực đếm** để trống nghĩa là chưa đếm. Nhập 0 khi xác nhận đã hết.
- Chốt kiểm kê khoá giao dịch của các lô trong phiếu tới hết ngày kiểm kê.
- Số lượng như `1.000` có thể hiểu là 1 hoặc 1000, nên app hỏi **Kiểm tra lại số lượng** trước khi ghi.
- Gõ sai hoa thường ở số lô thì sửa trên phiếu nhập. Nếu đổi sang số lô khác mà lô đã có hồ sơ so sánh, app hỏi **Đổi lô đã có hồ sơ?**. Hồ sơ đã chốt ở lại với lô cũ.

---

## 9. So sánh hoá chất

**Dùng để** so lô hoá chất cũ và mới trên cùng mẫu trước khi đổi lô.

Có thể bắt đầu từ [Tồn kho hoặc Thẻ kho](<Kho vật tư và hoá chất.md#theo-dõi-lô-hoá-chất-mới>). Khi tạo hoặc sửa hồ sơ nháp, chọn **Lô mới từ kho** theo tên hàng, mã hàng hoặc số lô. Kiểm tra đúng mặt hàng vì số lô có thể trùng. Lô cũ có thể chọn từ các lô cùng mặt hàng hoặc nhập tay. Khi đã lưu liên kết, muốn đổi lô mới cần lập hồ sơ khác.

Trong **Tiêu chí đánh giá**, có thể dùng lại ngưỡng Bias của hồ sơ đã chốt gần nhất cùng tên xét nghiệm và đơn vị. Hãy kiểm tra với SOP trước khi áp dụng. Chọn tên trong bảng TEa không tự thay đổi ngưỡng Bias.

1. Bấm **+ Thêm**, nhập hoá chất, đơn vị, số lô cũ, số lô mới, người thực hiện, **Bias mong muốn** (mặc định 6%) và α (mặc định 0,05). Mở **Xét nghiệm áp dụng** rồi chọn đúng xét nghiệm trên từng máy sẽ dùng lô này. Hồ sơ chọn lô từ kho cần có mục này mới chốt được.
   - Bạn có thể tìm theo tên xét nghiệm và lọc theo máy. Ô tích ở tiêu đề chỉ chọn hoặc bỏ chọn các dòng khớp với bộ lọc, kể cả những dòng cần cuộn để xem. Các lựa chọn ngoài bộ lọc được giữ nguyên.
   - Để rà lại toàn bộ lựa chọn, xoá từ khoá, chọn **Tất cả máy** và bật **Chỉ hiện đã chọn**. Bấm **Áp dụng** để đưa lựa chọn về biểu mẫu hoặc **Huỷ** để giữ nguyên lựa chọn trước khi mở. Bấm **Thay đổi** để mở lại danh sách.
   - Nếu đã có hồ sơ cùng số lô mới, bấm **Xem hồ sơ** để kiểm tra mặt hàng, cặp lô, người thực hiện và phạm vi xét nghiệm. Chọn **Tiếp tục nhập** để mở bản đang nhập hoặc **Tạo hồ sơ riêng** khi cần so sánh độc lập. Chỉ chọn **Liên kết lô** sau khi đối chiếu đúng mặt hàng và số lô.
   - Với hồ sơ đã nhập tay, bấm **Đối chiếu lô** trong **Thông tin so sánh** trước khi chốt. Nếu nhiều mặt hàng trùng số lô, chọn đúng mặt hàng rồi kiểm tra hồ sơ và xác nhận liên kết. Liên kết giữ nguyên các cặp đo và yêu cầu xác nhận lại độ bao phủ.
   - Bấm **Chọn** hoặc **Thay đổi** ngay trên hồ sơ đang nhập để chỉnh xét nghiệm. **Áp dụng** ở đây lưu lựa chọn vào hồ sơ. Khi thay đổi phạm vi đã xác nhận độ bao phủ, ứng dụng hỏi lại trước khi lưu.
2. Chạy mỗi mẫu trên cả hai lô, nhập từng cặp. App tự lưu.
3. Theo dõi số cặp hợp lệ trên thanh tiến độ trong phần **Đánh giá**. Từ 5 cặp, ứng dụng hiển thị thống kê và biểu đồ.
4. Khi đủ **20 cặp hợp lệ**, ô xác nhận độ bao phủ xuất hiện. Chỉ đánh dấu khi mẫu đã bao phủ khoảng đo hoặc điểm quyết định lâm sàng theo SOP.
5. Xem kết luận và xuất **Báo cáo** PDF nếu cần. Bấm **Chốt hồ sơ** ở cuối phần **Đánh giá**. Nếu nút đang mờ, đưa chuột lên nút để xem điều kiện còn thiếu.
6. Kiểm tra cặp lô, số mẫu, Bias và kết quả rồi bấm **Xác nhận chốt**. Có thể chốt cả hồ sơ không đạt để lưu kết quả. Sau khi chốt, hồ sơ chỉ được xem lại.
7. Nếu hồ sơ đã chốt hiện **Cần xem xét**, có vùng nồng độ chạm hoặc vượt ngưỡng Bias dù Bias chung vẫn đạt. Quản trị viên trên máy chính mở hồ sơ, đối chiếu từng cặp ở vùng đó, bấm **Xem xét**, ghi lý do kèm số SOP rồi bấm **Đồng ý dùng lô**. Quyết định chỉ ghi một lần và được in trên báo cáo. Nếu không đồng ý thì để nguyên hồ sơ và lập hồ sơ mới khi có thêm mẫu.
8. Khi thực tế đổi lô, mở hồ sơ liên kết mới nhất đã chốt và đạt sàng lọc, bấm **Ghi đổi lô** ở cuối phần **Đánh giá**. Chọn máy, ngày, thời điểm và xét nghiệm ảnh hưởng rồi bấm **Ghi sự kiện**. Danh sách chỉ gồm máy và xét nghiệm đã khai trong hồ sơ. Hồ sơ chốt trước khi có mục **Xét nghiệm áp dụng** không dùng để ghi đổi lô, cần lập hồ sơ mới. Cần quyền truy cập cả ba thẻ trong nhóm Vận hành.

**Đạt sàng lọc** khi có đủ cả ba: từ 20 cặp, đã xác nhận độ bao phủ và Bias nhỏ hơn ngưỡng.

**Bias theo vùng nồng độ.** App xếp các cặp theo kết quả lô cũ, chia thành ba vùng thấp, giữa, cao rồi tính Bias riêng từng vùng. Dấu + nghĩa là lô mới cao hơn. Ví dụ, lô mới cao hơn 19,4% ở vùng thấp và thấp hơn 17,2% ở vùng cao vẫn cho Bias chung 0%, nên phải xem xét trước khi đổi lô.

**Công thức**

```text
Bias (%)     = |Σ lô mới − Σ lô cũ| / |Σ lô cũ| × 100
d            = Lô cũ − Lô mới (từng cặp)
t bắt cặp    = d̄ / (SDd / √n),  bậc tự do n − 1
Bland–Altman = d̄ ± 1,96 × SDd
Hồi quy      : Lô mới = a + b × Lô cũ
Chênh lệch tương đối TB theo cặp (%) = Trung bình( |d| / Trung bình của cặp ) × 100
```

*Ví dụ minh hoạ cách tính với 5 cặp:* lô cũ 4 – 5 – 6 – 7 – 8, lô mới 4,1 – 5,1 – 6,2 – 7,1 – 8,3.
Bias = 0,8 / 30 = **2,67%**; d̄ = −0,16; SDd = 0,089; t = −4,00; p = 0,016; độ dốc 1,04; R² = 0,9985; Bland–Altman từ −0,34 tới 0,02. Bias dưới 6% nhưng mới có 5 cặp nên chưa đạt sàng lọc.

Ví dụ này cũng cho thấy p < 0,05 vẫn có thể đi cùng Bias nhỏ. t, R² (≥ 0,95), độ dốc (0,9–1,1), Passing–Bablok và Bland–Altman là chỉ số tham khảo, không quyết định kết luận sàng lọc.

---

## 10. Phân tích ngoại kiểm

Thẻ có bốn chế độ: **Tổng quan**, **Lịch**, **Báo cáo** và **Khắc phục**.

### 10.1. Các bước cho một đợt

1. **Lịch** → **Thêm đợt**: chương trình, loại mẫu, đợt, năm, ngày chạy, hạn nộp, người phụ trách, máy. App nhắc từ 7 ngày trước hạn và nhắc khi đăng nhập trong 3 ngày cuối.
2. Chạy mẫu như mẫu bệnh nhân, nộp kết quả cho trung tâm, rồi bấm **Ghi nhận nộp**, tích máy đã nộp và ghi **Ngày nộp** thực tế. Ngày này sửa được bằng **Sửa đã nộp**, không được trước ngày chạy mẫu trong lịch.
3. Khi có báo cáo: **Tổng quan** → **Nhập báo cáo PDF** → chọn máy, năm, mã mẫu → **Xem trước** → ghép tên xét nghiệm → **Ghi đợt**. Đối chiếu số trên màn hình với PDF trước khi ghi.
   - Tệp hỏng hoặc có mật khẩu hiện lỗi riêng. Bỏ tệp đó rồi nhập tiếp các tệp còn lại.
   - Nếu đã nhập nhầm máy, nhập lại đúng tệp đó với máy đúng và ghi lý do. App chuyển kết quả sang máy đúng, không giữ ở máy cũ.
   - Nếu đã nhập nhầm năm hoặc đợt, huỷ đợt nhập sai trước rồi nhập lại.
4. Mở **Báo cáo** và chọn đợt. Ở ô **Máy xét nghiệm**, chọn **Tất cả máy** để xem phiếu tổng hợp hoặc chọn tên máy để xem phiếu riêng. Cũng có thể bấm vào trạng thái ký trong bảng **Đợt báo cáo** ở **Tổng quan**.
   - Kiểm tra tên phiếu và đợt trên bản xem trước. Dùng **Phóng to** để đọc toàn bộ phiếu, **Thu nhỏ** để trở về biểu mẫu.
   - Nhập nhận xét **Sơ khởi**, nội dung truyền đạt và đề xuất CAR. Người có quyền duyệt hồ sơ bấm **Ký sơ khởi** rồi xác nhận đợt, máy. Sau đó làm tương tự với **Phân tích** và **Ký phân tích**.
   - Kết quả không chấp nhận hoặc có tín hiệu qua nhiều đợt phải có hồ sơ ở bước 5 thì mới ký được **Phân tích**.
   - Trạng thái ký, bản nháp và **Lịch sử ký** tách riêng theo từng phiếu. Mở lịch sử để đọc bản đã ký, bấm **Trở về bản đang sửa** để tiếp tục.
5. **Khắc phục**: lập hồ sơ cho kết quả không chấp nhận hoặc có tín hiệu lặp lại. Mỗi mẫu không chấp nhận một hồ sơ; khi lỗi do tín hiệu qua nhiều đợt, các mẫu còn lại của xét nghiệm trên máy đó đi chung một hồ sơ. Hồ sơ mở ở thẻ Khắc phục sự cố và luôn xử lý theo CAPA.
6. Cuối năm mở **Tổng kết năm**, ký và in. Chỉ ký được khi mọi đợt trong phạm vi đã ký đủ sơ khởi và phân tích.

### 10.2. Công thức

```text
z     = (Kết quả PXN − Giá trị ấn định) / σp
% lệch = (Kết quả PXN − Giá trị ấn định) / |Giá trị ấn định| × 100
SDI   = (Kết quả PXN − Trung bình nhóm) / SD nhóm
```

| z | Kết luận |
| --- | --- |
| \|z\| ≤ 2 | Chấp nhận |
| 2 < \|z\| < 3 | Cảnh báo |
| \|z\| ≥ 3 | Không chấp nhận |

*Ví dụ:* kết quả 5,6; ấn định 5,0; σp 0,25 → z = **2,40**, % lệch 12,0%, kết luận **Cảnh báo**.

App dùng z của nhà cung cấp, thiếu thì tự tính. Hai số chênh không quá 0,02 được coi là khớp. App cũng so `|% lệch|` với TEa của PXN để tham khảo.

**Độ chắc chắn của giá trị ấn định**

```text
u(ấn định) = 1,25 × SD nhóm / √N
z′ = (Kết quả − Giá trị ấn định) / √(σp² + u²)
```

Khi u / σp trên 0,3, giá trị ấn định kém chắc chắn. Khi đó z′ chỉ để tham khảo, không thay kết luận theo z.
*Ví dụ:* nhóm N = 25, SD 0,40 → u = 0,10; u / σp = 0,40; z′ = 2,23.

### 10.3. Tín hiệu qua nhiều đợt

| Tín hiệu | Điều kiện |
| --- | --- |
| Không chấp nhận | Một kết quả \|z\| ≥ 3 |
| 2 trong 3 đợt | \|z\| > 2, cùng phía |
| 6 đợt cùng phía | 6 đợt liên tiếp cùng dấu |
| Điểm J | Cộng dồn từ 8 trở lên |

Điểm J mỗi đợt là 0, 2, 4 hoặc 8 khi |z| dưới 1, dưới 2, dưới 3 hoặc từ 3. Điểm mang dấu của z, cộng dồn qua các đợt và bắt đầu lại khi đổi dấu. Cần từ 6 đợt để xem xu hướng. Một kết quả |z| ≥ 3 đơn lẻ tự đủ 8 điểm: kết quả đó phải điều tra, các mẫu khác của đợt thì không.

---

## 11. Khắc phục sự cố

**Dùng để** xử lý lần chạy QC bị loại, kết quả ngoại kiểm không đạt và sự cố khác, từ lúc ghi nhận tới khi duyệt đóng. **Người dùng:** Quản trị và KTV.

### 11.1. Lập hồ sơ

Thẻ **Hồ sơ NCE** mặc định hiển thị **Tất cả** trạng thái. Để tìm hồ sơ đã lập, nhập mã hồ sơ hoặc tên xét nghiệm, rồi chọn nguồn và trạng thái nếu cần. Thẻ **Lần chạy QC** có bộ lọc riêng.

- Sự cố nội kiểm: tab **Lần chạy QC** → **Lập hồ sơ**. Nếu lần chạy này là diễn biến của sự cố đang xử lý, bấm **Gắn hồ sơ**.
- Sự cố ngoại kiểm: lập từ thẻ Phân tích ngoại kiểm → **Khắc phục**.
- Thiết bị, hoá chất, hiệu chuẩn, nguồn khác: **+ Lập từ nguồn khác**.

Nhập mô tả (từ 10 ký tự), xử lý tức thời (từ 5 ký tự), có dừng/giữ kết quả hay không, ngày phát hiện và người phụ trách. Để trống hạn thì app tính theo cấu hình.

Lần chạy chỉ có cảnh báo 1-2s không cần lập hồ sơ.

### 11.2. Bảy bước

| Bước | Nội dung | Điều kiện chính |
| --- | --- | --- |
| 1. Ghi nhận sự cố | Mô tả, xử lý tức thời, phạm vi đã giữ và người đã báo | Nội kiểm phải dừng/giữ kết quả |
| 2. Kiểm tra nhanh | Đánh giá từng mục vật liệu, hoá chất, hiệu chuẩn, máy, thao tác | Mục bất thường hoặc không áp dụng phải có ghi chú |
| 3. Xác minh kỹ thuật | Bản chất sai số, số liệu TEa/Bias/SD, trạng thái kiểm soát | Phải là **Đã kiểm soát** mới qua bước |
| 4. Ảnh hưởng bệnh nhân | Rà kết quả trong khoảng nghi ngờ, chọn kết luận | Bao phủ đủ khoảng tới lần QC xác minh |
| 5. Cho hoạt động trở lại | Chọn lần QC xác minh, ghi căn cứ | Cần quyền cho hoạt động trở lại |
| 6. Điều tra & CAPA | Nguy cơ, phân tầng, nguyên nhân, hành động, hiệu lực | Xong mọi hành động đang mở |
| 7. Phê duyệt & lịch sử | Nộp duyệt, duyệt đóng hoặc trả lại | Người duyệt phải độc lập |

Đầu hồ sơ có danh sách **Còn … điều kiện** cho biết việc nào còn thiếu.

### 11.3. Bước 3: xác minh kỹ thuật

App điền sẵn số liệu, người thực hiện phải kiểm tra lại:

- **Bias ổn định**: trung bình tối đa 20 điểm gần nhất được chấp nhận trước chuỗi vi phạm, cùng mức và cùng lô. Chưa đủ 20 điểm thì app chỉ hiện số tạm tính, không tự điền.
- **Bias lúc sự cố**: trung bình các điểm trong chuỗi vi phạm.
- **SD nội bộ**: CV% của giai đoạn ổn định khi đủ 20 điểm, nếu không thì CV% của dải mục tiêu.
- **Độ phân tán quan sát**: SD của Bias% trong nhóm sự cố, cần từ 2 điểm.

```text
ΔSEcrit = (TEa − |Bias ổn định|) / SD − 1,65
SEobs   = |Bias sự cố − Bias ổn định| / SD
ΔREcrit = (TEa − |Bias ổn định|) / (1,65 × SD)
REobs   = Độ phân tán quan sát / SD

Sai số tổng lúc sự cố = giá trị lớn nhất trong ba số:
  (1) |Bias sự cố| + 1,65 × max(SD; Độ phân tán)
  (2) |Bias ổn định| + |Bias sự cố − Bias ổn định| + 1,65 × SD
  (3) |Bias ổn định| + 1,65 × Độ phân tán
Vượt ngưỡng kỹ thuật khi Sai số tổng ≥ TEa
```

*Ví dụ:* TEa 10%; Bias ổn định 1%; Bias sự cố 6%; SD 2%; độ phân tán 2,2%.
ΔSEcrit = 9/2 − 1,65 = 2,85; SEobs = 2,50; ΔREcrit = 2,73; REobs = 1,10.
Ba số là 9,63%, 9,30% và 4,63%. Sai số tổng **9,63%**, dưới TEa 10% nên chưa vượt ngưỡng, nhưng rất sát.

Chưa vượt ngưỡng kỹ thuật không có nghĩa là bệnh nhân không bị ảnh hưởng. Bước 4 vẫn phải rà riêng.

Lô QC mới chưa có Bias nền thì chọn **Lô mới chưa thiết lập được Bias nền** và đánh giá theo SOP thay thế. Với luật 8x, 9x, 10x, 12x phải kết luận riêng về việc có xét lại Mean/SD hay không. Chỉ xét khi thay đổi là hợp lệ và Bias sau khắc phục không quá TEa/4.

### 11.4. Bước 4: ảnh hưởng bệnh nhân

**Khoảng nghi ngờ** bắt đầu sau lần QC đạt đủ mức cuối cùng trước khi sai số xuất hiện, kết thúc ở lần QC xác minh. Với luật nhiều điểm như 10x hay 4-1s, app lùi về đầu chuỗi vi phạm, nên khoảng này có thể gồm nhiều ngày trước lần bị loại.

| Kết luận | Phải ghi thêm |
| --- | --- |
| Chưa trả kết quả | Số đã rà soát, số mẫu hoặc kết quả đang giữ, hướng xử lý |
| Đã trả, không ảnh hưởng lâm sàng | Số đã rà soát lớn hơn 0, căn cứ |
| Cần sửa báo cáo | Số bị ảnh hưởng, tổng số đã rà soát, mã phiếu, người được thông báo |
| Không liên quan | Không dùng cho sự cố nội kiểm |

Không ghi tên hay thông tin định danh bệnh nhân, chỉ ghi mã tham chiếu cần thiết.

### 11.5. Bước 5: cho hoạt động trở lại

Lần QC xác minh phải:

- Chạy sau mọi lần bị loại của hồ sơ và từ ngày phát hiện trở đi.
- Có đủ mọi mức và không mức nào bị loại.
- Có giải thích nếu dùng lô QC khác.

Sau quyết định này, chuỗi Westgard và CUSUM bắt đầu lại từ lần QC xác minh, và hồ sơ không huỷ được nữa. App không tự trả các kết quả đang giữ.

### 11.6. Bước 6: nguy cơ và CAPA

```text
Điểm nguy cơ = Mức độ nghiêm trọng (1–5) × Khả năng xảy ra (1–5)
```

*Ví dụ:* mức độ 4, khả năng 2 → 8 điểm. Mức Thấp, Trung bình, Cao hay Nghiêm trọng lấy theo ma trận trong SOP. App tự xếp nếu ma trận đã khai ở Cài đặt.

**Bắt buộc CAPA** khi có một trong các điều sau:

- Nguy cơ từ trung bình trở lên.
- Kết quả bệnh nhân đã trả bị ảnh hưởng.
- QC tiếp tục bị loại sau xử lý tức thời.
- Chưa xác định được nguyên nhân.
- Sự cố ngoại kiểm.
- Tái diễn: cùng xét nghiệm, cùng loại sai số trong thời gian theo dõi (mặc định 90 ngày).
- Lần đánh giá hiệu lực kết luận không hiệu quả hoặc cần theo dõi thêm mà chưa được đánh giá lại.

Các trường hợp khác có thể chọn **Xử lý nhanh** và ghi lý do từ 10 ký tự.

Trình tự CAPA: kết luận nguyên nhân → đặt **tiêu chí đánh giá hiệu lực trước** → thêm hành động, người chịu trách nhiệm, hạn → ghi hoàn thành kèm bằng chứng → theo dõi QC → ghi đánh giá hiệu lực và nguy cơ còn lại.

- Nguy cơ còn lại không được cao hơn ban đầu.
- Kết luận không hiệu quả thì phải có hành động khắc phục mới rồi đánh giá lại.
- Ngày kết luận **Hiệu quả** không được trước ngày QC xác minh và lúc sửa xong.
- Phải đánh giá lại hiệu lực khi có QC bị loại sau ngày đánh giá, khi hành động hoặc nguyên nhân thay đổi, hoặc khi ảnh hưởng bệnh nhân nặng hơn.

### 11.7. Bước 7: duyệt đóng

1. Người phụ trách hoặc người báo cáo bấm **Nộp duyệt**. Hồ sơ khoá sửa.
2. Người duyệt xem toàn bộ bằng chứng, chọn **Duyệt đóng hồ sơ** hoặc **Trả lại** (lý do từ 10 ký tự).

Người duyệt không được là người báo cáo, phụ trách, xác minh, đánh giá, cho hoạt động trở lại, nộp duyệt, hoặc người được giao hay từng được giao hành động. PXN ít người có thể bật ngoại lệ ở Cài đặt, bắt buộc có mã SOP.

Hồ sơ lập nhầm có thể **Huỷ hồ sơ** khi chưa cho hoạt động trở lại và chưa phát sinh nghĩa vụ CAPA. Hồ sơ đã huỷ vẫn được lưu. Huỷ hồ sơ không xoá việc phải xử lý: lần bị loại trở lại hàng chờ để lập hồ sơ khác.

---

## 12. Báo cáo & Biểu mẫu

### 12.1. Báo cáo nội kiểm theo ngày

Chọn Panel, xét nghiệm, nhóm lô và khoảng ngày. Chọn kèm phụ lục NCE nếu cần. **In PDF** dùng cho một xét nghiệm, **Xuất Excel** được cả tất cả xét nghiệm.

Khi chỉ chọn một nhóm lô, báo cáo ghi rõ số điểm QC và hồ sơ NCE thuộc nhóm lô khác trong cùng khoảng ngày.

### 12.2. Biên bản xem xét QC tháng

Cần quyền cấu hình tiêu chí QC và làm trên máy chính.

1. Chọn tháng, xem số liệu từng máy, xét nghiệm, mức và danh sách lần bị loại chưa có hồ sơ.
2. Mở **Nhận xét & ký biên bản**, chọn kết luận **Đạt**, **Cần theo dõi** hoặc **Cần hành động**. Hai kết luận sau phải ghi nhận xét từ 10 ký tự.
3. Bấm **Xem lại trước khi ký** rồi **Ký xem xét**. Số liệu đổi sau khi ký thì phải ký lại.

Biên bản nêu số điểm **chưa đánh giá** nếu có. Tìm nguyên nhân, thường là thiếu Mean/SD, trước khi ký.

```text
Dịch (SD) = (Mean quan sát − Mean mục tiêu) / SD mục tiêu
Bias (%)  = (Mean quan sát − Mean mục tiêu) / |Mean mục tiêu| × 100
```

*Ví dụ:* mục tiêu 5,00 và SD 0,20; Mean tháng 5,10 → dịch +0,5 SD, Bias +2,0%.

Bias ở đây so với Mean mục tiêu của QC, khác Bias ngoại kiểm dùng cho Sigma. App không tự đặt ngưỡng đạt, người xem xét kết luận theo SOP.

### 12.3. Khoá kỳ báo cáo

Chỉ quản trị viên trên máy chính. Thứ tự nên theo: xử lý hồ sơ NCE → in báo cáo → ký biên bản → **Khoá kỳ này**.

App liệt kê việc còn tồn trước khi khoá: lần bị loại chưa có hồ sơ, hồ sơ chưa đóng, biên bản chưa ký hoặc cần ký lại. Vẫn khoá được sau khi xác nhận, và việc này được ghi nhật ký.

Kỳ đã khoá không cho thêm, huỷ điểm hoặc sửa ghi chú của mọi xét nghiệm, cũng không cho ghi, sửa hay huỷ sự kiện máy. Mở khoá cần lý do từ 5 ký tự và mật khẩu.

### 12.4. Biểu mẫu

Ở **Biểu mẫu báo cáo PDF và Excel**, quản trị viên khai mã, phiên bản và ngày hiệu lực. Thông tin này in trên các báo cáo.

---

## 13. Cấu hình chung

**Người dùng:** Quản trị, trên máy chính. Các thẻ con dưới đây xếp theo thứ tự khai lần đầu.

### 13.1. Máy xét nghiệm

**+ Thêm máy xét nghiệm**: tên hiển thị, khoa, nhà sản xuất, số sê-ri. Máy ngừng dùng thì bỏ chọn đang hoạt động, dữ liệu cũ vẫn giữ.

### 13.2. Bảng TEa tham chiếu

Lập hồ sơ TEa của PXN: áp dụng chung hoặc theo từng mức, kèm nguồn, tham chiếu, lý do, ngày duyệt và ngày hiệu lực. Mỗi lần sửa tạo phiên bản mới, bản cũ vẫn tra được.

### 13.3. Danh mục xét nghiệm

**+ Thêm xét nghiệm**: tên, đơn vị, phương pháp, số thập phân, **Nguồn TEa vận hành**, máy áp dụng. Chọn tên từ gợi ý để khớp bảng TEa, vì app chỉ khớp khi tên trùng.

Phần nâng cao cho phép đặt riêng từng luật Westgard (không dùng, cảnh báo, loại) và bật CUSUM với k, h riêng.

### 13.4. Panel QC

Panel gom các xét nghiệm của **một máy** chạy chung bộ QC. Xét nghiệm phải thuộc Panel đang dùng thì mới nhập được QC. Tắt Panel không làm đổi báo cáo và biên bản của các tháng cũ.

### 13.5. Lô & Nhóm QC

1. **+ Thêm lô** cho từng mức: số lô, mức, ngày mở, hạn sử dụng.
2. **+ Thêm nhóm lô** gồm từ 2 lô, mỗi mức một lô.
3. Nhập Mean/SD cho nhóm, sau đó chọn **Kích hoạt nhóm lô** (cần mật khẩu).

Lô đã có điểm QC không xoá được để giữ lịch sử.

### 13.6. Mean/SD

Chọn Panel, nhóm lô, mức. Nhập **một trong hai cách**, app tự tính phần còn lại rồi bấm **Lưu Mean/SD mức này**:

```text
Nhập Mean và SD:   Giới hạn dưới = Mean − k × SD;  Giới hạn trên = Mean + k × SD
Nhập hai giới hạn: Mean = (Dưới + Trên) / 2;       SD = (Trên − Dưới) / (2 × k)
Mặc định k = 2
```

*Ví dụ:* tờ hướng dẫn ghi 4,6 – 5,4 → Mean 5,0, SD 0,20.

> Kiểm tra tờ hướng dẫn của nhà sản xuất ghi khoảng ±2SD hay ±3SD. Nếu là ±3SD, tự tính SD = (Trên − Dưới) / 6 rồi nhập Mean và SD. Nhập thẳng hai giới hạn sẽ làm SD lớn gấp 1,5 lần và luật Westgard bỏ sót lỗi.

Nếu nhóm lô chưa chạy, chọn **Dự kiến** để lưu trước hoặc **Chuyển qua nhóm lô này** để áp dụng ngay. Dải PXN chỉ sửa ở thẻ Nhập QC & Biểu đồ.

**Sửa Mean/SD đã lưu.** Lô chưa có điểm QC thì số mới thay thẳng số cũ. Lô đã có điểm thì app hỏi **Đổi dải hay đính chính?**:

- **Đổi dải từ hôm nay**: các ngày trước vẫn dùng dải cũ. Chọn khi dải thật sự thay đổi.
- **Đính chính**: dùng khi số cũ gõ sai. Phải ghi lý do từ 10 ký tự. Số mới áp từ ngày dải sai bắt đầu, nhưng điểm đã nhập giữ Mean/SD đã chốt. Không đính chính được khi chạm kỳ đã khoá.

### 13.7. Chuyển tiếp lô

Dùng khi sắp hết lô QC cũ:

1. Thêm lô mới, bấm **+ Thêm hồ sơ chuyển lô**, chọn Panel, lô cũ, lô mới cùng mức, nhập Mean/SD ứng viên.
2. Chọn **Đang chạy song song**. Thẻ Nhập QC hiện thêm cột **Song song** cho lô mới.
3. Chạy đồng thời hai lô tới khi có từ **10 kết quả** trên **10 ngày**, không tính lần bị loại.
4. Chọn **Chấp nhận lô mới** hoặc **Không chấp nhận**, nhập mật khẩu.
5. Khi lô mới đủ 20 kết quả trên 20 ngày, lập dải PXN ([mục 5.6](#56-lập-dải-meansd-của-pxn)).

Hai Panel dùng chung một lô thì duyệt riêng từng Panel. Lô cũ chỉ được đánh dấu hết dùng khi không còn xét nghiệm nào dùng. App không cho đưa vào vận hành lô đã hết hạn, hết dùng hoặc chưa tới ngày mở.

### 13.8. Lịch sử dữ liệu

Chọn **Máy xét nghiệm**, rồi chọn **Panel QC** nếu muốn thu hẹp danh sách. Mặc định **Tất cả panel** bao gồm cả xét nghiệm chưa được gán vào panel. Tìm theo tên xét nghiệm hoặc số lô, chọn xét nghiệm rồi lọc theo mức QC. Khi đổi máy, panel hoặc xét nghiệm, bộ lọc mức trở về **Tất cả mức**.

Mở **Chi tiết** trên dòng lô cần xem để tra Mean/SD, thống kê tích luỹ và từng điểm QC. Trong bảng điểm, **Mean** và **SD** ưu tiên giá trị đã lưu khi nhập điểm. Cột **Người thực hiện** hiển thị họ tên nếu có. Màn hình này chỉ dùng để tra cứu.

---

## 14. Người dùng

1. **+ Thêm người dùng**: họ tên, tên đăng nhập, vai trò, mật khẩu tạm.
2. Chọn thẻ được truy cập và quyền nghiệp vụ.
3. Nhân viên đổi mật khẩu ở lần đăng nhập đầu.

- Mỗi người một tài khoản. Tài khoản dùng chung làm nhật ký và chữ ký mất giá trị.
- Nên có ít nhất hai người giữ quyền duyệt NCE, vì người đã tham gia hồ sơ không được duyệt hồ sơ đó.
- Nhân viên nghỉ việc: bàn giao hồ sơ, hành động NCE và lịch ngoại kiểm còn mở, rồi khoá tài khoản. App không cho xoá khi còn việc chưa bàn giao.

---

## 15. Nhật ký hoạt động

- Lọc theo thời gian, người dùng, loại hành động hoặc từ khoá để tra ai đã làm gì. Bộ lọc không ảnh hưởng đến kiểm tra chuỗi hash và xuất CSV.
- **Kiểm tra chuỗi hash** xác nhận nhật ký không bị sửa ngoài app. Nên chạy trước mỗi đợt đánh giá.
- **Xuất CSV nhật ký** để lưu hoặc gửi đoàn đánh giá.
- **Lưu trữ nhật ký cũ** gỡ phần cũ khỏi app sau khi xuất CSV, giữ lại 12, 24 hoặc 36 tháng gần nhất. Không hoàn tác được, nên cất tệp CSV ở nơi an toàn.

---

## 16. Cài đặt & Kết nối

| Mục | Dùng để | Mặc định |
| --- | --- | --- |
| Thông tin đơn vị, logo | In trên báo cáo | – |
| **Sao lưu tự động** | Sao lưu mỗi ngày, tự kiểm tra tệp | 17 giờ, giữ 14 bản |
| **Xuất bản sao lưu**, **Chọn tệp sao lưu** | Sao lưu tay, phục hồi | – |
| **Hồ sơ sự không phù hợp (NCE)** | Hạn xử lý, theo dõi tái diễn, ma trận nguy cơ, ngoại lệ duyệt | 7 ngày, 30 ngày, 90 ngày |
| **Tự khoá phiên** | Khoá khi không thao tác | 15 phút |
| LIS Gateway | Nhận QC từ LIS qua hàng chờ | Tắt |
| Đồng bộ đám mây (Firebase) | Bản sao dữ liệu trên đám mây | Chưa kết nối |
| Nhật ký lỗi | **Xuất gói log…** gửi bộ phận hỗ trợ | – |
| **Chế độ vận hành** | Khoá xoá sạch dữ liệu | Chưa bật |

**Sao lưu.** Thư mục mặc định nằm cùng ổ với dữ liệu, nên hỏng ổ cứng là mất cả hai. Hãy chọn thư mục ở ổ khác hoặc máy khác. Nhiều máy có thể dùng chung một thư mục. Tên tệp có mã riêng của từng máy và app chỉ dọn bản của chính máy đó. Các bản tự động có tên kiểu cũ (chưa có mã) hoặc mang tên máy cũ không được tự dọn, hãy xoá tay khi không còn cần.

**Giờ máy.** Nếu app báo giờ máy sớm hơn bản sao lưu gần nhất, chỉnh lại đồng hồ Windows rồi sao lưu lại. Nếu giờ đang đúng, chuyển tệp được nêu sang thư mục khác.

**Firebase.** Mỗi mã phòng chỉ nên có một máy đẩy dữ liệu. Nếu máy khác đã đưa bản mới lên, app dừng tự đẩy và yêu cầu bạn chọn hướng đồng bộ.

**Phục hồi.** Thao tác này thay toàn bộ dữ liệu hiện có. App kiểm tra tệp, tạo bản an toàn rồi mới ghi đè. Bạn chọn giữ tài khoản hiện tại hoặc lấy theo bản sao lưu. Khi đã bật chế độ vận hành, app từ chối bản sao lưu làm mất hồ sơ đã có, gồm cả kỳ Sigma, phép so sánh hoá chất và hồ sơ chuyển lô.

**LIS.** Kết quả từ LIS vào hàng chờ, người dùng đối chiếu rồi bấm **Nhận** hoặc **Bỏ**. App không tự ghi thành điểm QC. Nhận xong app báo kết luận. Giá trị vượt ±5SD phải xác nhận, và kết quả làm đổi kết luận lần chạy khác phải ghi lý do. Xem [Hướng dẫn LIS Gateway](<LIS Gateway - Hướng dẫn vận hành.md>).

**Cập nhật và giấy phép.** App tự tải bản mới rồi hỏi trước khi cài. Báo máy trạm lưu việc đang làm trước khi cập nhật. Xem [Cấp phép và phát hành](<Cấp phép và phát hành.md>).

---

## 17. Sổ sự kiện máy

Ghi những việc có thể làm lệch kết quả QC, để khi biểu đồ đổi hướng còn biết máy vừa được làm gì.

| Loại sự kiện | Cần ghi |
| --- | --- |
| **Hiệu chuẩn** | Lô calibrator nếu có |
| **Đổi lô hoá chất** | Số lô mới, lô cũ nếu biết |
| **Bảo trì**, **Sửa chữa** | Nội dung đã làm |

1. Bấm **+ Ghi sự kiện**, chọn loại và máy.
2. Chọn ngày và **Thời điểm trong ngày**. Ví dụ QC lần 1 bị loại, bạn hiệu chuẩn rồi chạy lại: chọn **Sau lần chạy QC 1**.
3. Chọn **Phạm vi ảnh hưởng**: toàn máy hoặc một số xét nghiệm.
4. Kiểm tra **Người thực hiện** rồi lưu.

Chọn **Toàn máy** để áp dụng theo danh mục hiện tại của máy. Nếu chọn **Một số xét nghiệm** rồi bấm **Chọn tất cả**, sổ lưu danh sách cụ thể tại lúc ghi. Khi có hơn 10 xét nghiệm, bạn có thể tìm theo tên và bấm **Chọn kết quả** để chỉ thay đổi các mục đang hiển thị.

**Trên biểu đồ.** Nhập QC và Phân tích Westgard vẽ vạch đứt tại đúng chỗ sự kiện xảy ra. Rê chuột vào vạch để xem nội dung. Vạch không đổi kết luận Westgard hay Mean/SD. Bản PDF và Excel của Phân tích Westgard cũng có vạch, kèm nội dung từng sự kiện dưới biểu đồ.

**Trong hồ sơ NCE.** Bước **Kiểm tra nhanh** liệt kê sự kiện từ 30 ngày trước sự cố và nhắc ở mục liên quan nếu sự kiện xảy ra trong 14 ngày trước đó. Việc làm sau lần QC bị loại được ghi **Sau sự cố** và không nhắc như nguyên nhân. Khi hồ sơ được duyệt đóng, danh sách này được lưu cùng hồ sơ và không đổi nữa.

**Tìm lại.** Lọc theo máy, loại sự kiện, trạng thái và kỳ xem. Bấm số xét nghiệm ở cột **Phạm vi** để xem danh sách. Bấm nút biểu đồ trên dòng và chọn xét nghiệm để xem các điểm QC trước và sau sự kiện trong **Nhập QC & Biểu đồ**. Để xem lý do huỷ, rê chuột đến nhãn **Đã huỷ** hoặc dùng phím Tab để đưa tiêu điểm đến nhãn.

**Đối chiếu trước và sau.** Bấm nút hai mũi tên ngược chiều cạnh nút biểu đồ trên một sự kiện còn hiệu lực. Ở góc trên bên phải bảng, gõ tên xét nghiệm (có thể bỏ dấu) hoặc mã viết tắt rồi chọn kết quả. Nhấn Esc khi đang tìm để giữ xét nghiệm cũ. Bạn cần quyền **Nhập QC & Biểu đồ** để xem. Khoảng đối chiếu dài 30 ngày, kết thúc 14 ngày sau sự kiện hoặc hôm nay nếu sớm hơn.

- Bảng trên tách riêng từng mức và lô QC. Rê chuột lên tiêu đề cột để xem giải thích. **n** là số điểm được chấp nhận. **Mean** là trung bình giá trị đo, **Z-score TB** là trung bình Z theo dải đích đã lưu ở từng điểm. Chênh lệch **Δ** lấy sau trừ trước. Dấu **—** cho biết chưa đủ số liệu để tính. Khi thay đổi Mean đích hay SD, bảng ghi **Đổi dải** và bỏ trống chênh lệch Z.
- Bảng dưới hiện điểm gần nhất mỗi bên, kể cả lần chạy bị loại. Nếu ghi **Sau lần chạy QC 1**, lần 1 thuộc phía trước và lần 2 thuộc phía sau. Đối chiếu chỉ mô tả thay đổi quan sát được.
- Chọn **Tất cả** để xem điểm chưa huỷ theo thứ tự mới nhất trước, mỗi trang 10 điểm. Dùng ô **Tất cả mức** để xem riêng một mức QC ở cả hai chế độ. Khi đổi mức, danh sách trở về trang đầu và bảng tổng hợp phía trên vẫn giữ nguyên.

**Xuất sổ.** Chọn máy, loại sự kiện, trạng thái, kỳ xem và từ khoá nếu cần. Bấm nút **…** ở cuối thanh công cụ **Danh sách sự kiện**, rồi chọn **In PDF** hoặc **Xuất Excel**. Tệp gồm tất cả các trang khớp bộ lọc. Sự kiện đã huỷ có lý do và người huỷ. Trên trình duyệt, chọn **Lưu dưới dạng PDF** trong hộp thoại in để lưu tệp.

**Ghi nhầm.** Sửa ngay trên dòng, hoặc huỷ kèm lý do. Sự kiện đã huỷ vẫn còn trong sổ nhưng không hiện trên biểu đồ.

**Tài khoản đã giới hạn thẻ** không tự có thẻ này. Quản trị viên tích thêm **Sổ sự kiện máy** ở trang Người dùng.

---

## 18. Tình huống thường gặp

| Tình huống | Cách xử lý |
| --- | --- |
| Không thấy ô nhập QC của xét nghiệm | Kiểm tra máy đang hoạt động, xét nghiệm thuộc Panel đang dùng, mức đã gán lô ở thẻ Mean/SD và nhóm lô đã kích hoạt |
| Điểm đạt nhưng ngày vẫn hiện `R` | Mức khác trong cùng lần chạy bị loại. Chạy lại đủ mọi mức |
| Gõ nhầm kết quả | Huỷ điểm, chọn Nhập sai dữ liệu, ghi bằng chứng, nhập lại |
| Đã khắc phục nhưng 10x vẫn báo | Hoàn tất bước cho hoạt động trở lại, chuỗi sẽ bắt đầu lại từ lần QC xác minh |
| Không chọn được lần QC xác minh | Đọc lý do app liệt kê. Thường do thiếu mức, chạy trước lần bị loại cuối hoặc trước ngày phát hiện |
| Không cho hoạt động trở lại được | Mở danh sách điều kiện còn thiếu ở đầu hồ sơ |
| Không duyệt được hồ sơ | Bạn đã tham gia hồ sơ. Nhờ người có quyền duyệt khác |
| Không chọn được lô để nạp CV | Lô cần ít nhất 2 điểm và CV lớn hơn 0 |
| Sigma ghi "Ước tính", không có gợi ý thiết kế QC | CV nhập tay, chưa xác nhận rà soát IQC, lô dưới 30 điểm, hoặc lần chạy bị loại chưa có hồ sơ NCE đóng |
| Sigma không có TEa | Lập hồ sơ TEa hoặc chọn nguồn TEa cho xét nghiệm |
| Không nhập hay sửa được ngày cũ | Kỳ đã khoá. Quản trị viên mở khoá có lý do nếu thật sự cần |
| Máy trạm không vào được | Kiểm tra máy chính đang mở, đúng địa chỉ `https://`, đã cài chứng chỉ gốc |
| Nút bị mờ hoặc không có trên máy trạm | Thao tác quản trị chỉ làm trên máy chính |

---

## Phụ lục A. Bảng tra công thức

| Chỉ số | Công thức | Thẻ |
| --- | --- | --- |
| Tỷ lệ đạt | Điểm đạt / Điểm đã đánh giá × 100 | Tổng quan |
| Z nội kiểm | (x − Mean) / SD | Nhập QC |
| SD mẫu | √[Σ(x − Mean)² / (n − 1)] | Nhập QC |
| CV% | SD / \|Mean\| × 100 | Nhập QC |
| CUSUM | C+ = max(0; C+ + Z − k) và C− = min(0; C− + Z + k) | Westgard |
| TEa quy đổi | \|Giới hạn / Mean\| × 100 | Six Sigma |
| Bias ngoại kiểm | (Kết quả − Đích) / \|Đích\| × 100 | Six Sigma |
| Sigma | (TEa − \|Bias\|) / CV | Six Sigma |
| DPMO | [1 − Φ(Sigma − 1,5)] × 10⁶ | Six Sigma |
| QGI | \|Bias\| / (1,5 × CV) | Six Sigma |
| CV cần đạt | (TEa − \|Bias\|) / 4 | Six Sigma |
| \|Bias\| cần đạt | TEa − 4 × CV | Six Sigma |
| MU | U = k × √[u(Rw)² + u(bias)² + u(cal)²] | Six Sigma |
| Tồn cuối | Tồn đầu + Nhập − Xuất − Huỷ + Điều chỉnh | Kho |
| Bias lô hoá chất | \|Σmới − Σcũ\| / \|Σcũ\| × 100 | So sánh hoá chất |
| t bắt cặp | d̄ / (SDd / √n) | So sánh hoá chất |
| Bland–Altman | d̄ ± 1,96 × SDd | So sánh hoá chất |
| z ngoại kiểm | (x − Ấn định) / σp | Ngoại kiểm |
| SDI | (x − TB nhóm) / SD nhóm | Ngoại kiểm |
| u(ấn định) | 1,25 × SD nhóm / √N | Ngoại kiểm |
| z′ | (x − Ấn định) / √(σp² + u²) | Ngoại kiểm |
| ΔSEcrit | (TEa − \|Bias ổn định\|) / SD − 1,65 | Khắc phục sự cố |
| ΔREcrit | (TEa − \|Bias ổn định\|) / (1,65 × SD) | Khắc phục sự cố |
| SEobs | \|Bias sự cố − Bias ổn định\| / SD | Khắc phục sự cố |
| REobs | Độ phân tán / SD | Khắc phục sự cố |
| Điểm nguy cơ | Mức độ × Khả năng | Khắc phục sự cố |
| Dịch Mean tháng | (Mean quan sát − Mean mục tiêu) / SD mục tiêu | Báo cáo |
| Giới hạn QC | Mean ± k × SD | Cấu hình chung |

## Phụ lục B. Ngưỡng mặc định

| Nội dung | Giá trị | Đổi được trong app |
| --- | --- | --- |
| Lập dải PXN | 20 kết quả trên 20 ngày | Không |
| Chấp nhận lô QC mới | 10 kết quả trên 10 ngày | Không |
| Giải trình khi đổi dải | Mean lệch hơn 1 SD hoặc SD hơn 1,5 lần | Không |
| Bias khi đổi dải sau sai số hệ thống | Không quá TEa/4 | Không |
| CV cho Sigma | Tạm thời từ 20 điểm, đủ từ 30 điểm | Không |
| Cửa sổ Bias ngoại kiểm | 3 tháng báo cáo | Có, ở từng lần lấy |
| Bias so sánh hoá chất | Dưới 6%, từ 20 cặp | Ngưỡng Bias: có. Số cặp: không |
| CUSUM | k = 0,5; h = 4 | Có, theo xét nghiệm |
| Ngoại kiểm | Cảnh báo trên 2, không chấp nhận từ 3 | Không |
| Hạn NCE | Xử lý nhanh 7 ngày, CAPA 30 ngày | Có |
| Theo dõi tái diễn | 90 ngày | Có |
| Tự khoá phiên | 15 phút | Có, 5–60 phút hoặc tắt |
| Sao lưu tự động | 17 giờ, giữ 14 bản | Có |

Căn cứ chuyên môn của từng phân hệ nằm ở [mục Nghiệp vụ](../README.md#nghiệp-vụ) trong mục lục tài liệu.
