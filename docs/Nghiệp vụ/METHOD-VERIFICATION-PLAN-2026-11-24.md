# Kế hoạch phân hệ Xác minh & thẩm định phương pháp

Ngày lập 24/11/2026. Đây là đặc tả để thống nhất nghiệp vụ, thiết kế và nghiệm thu trước khi triển khai trong QC Lab.

### Phạm vi bản thử nghiệm trong ứng dụng

- Mỗi phiên bản là một hồ sơ Natri gắn với một máy đang hoạt động. Phiên bản mới kế thừa kế hoạch, mở bộ số đo mới và dẫn về phiên bản trước. Các bảng SQLite `method_studies` và `method_study_events` chứa bản ghi theo phiên bản và lịch sử nối tiếp. Mỗi phiên bản lưu hai mức và tối đa năm phiên hiệu lực. Lịch sử giữ ảnh trước thay đổi, tệp gốc, lý do, người thao tác và thời gian. Cả hai bảng thuộc diện bảo vệ khi phục hồi dữ liệu vận hành.
- Mẫu Excel `EP15-v1` lấy đơn vị và mã mẫu từ kế hoạch đã chốt. Có thể bổ sung từng phần trong cùng ngày. Nếu thay ngày của một phiên, xem trước số liệu sẽ dùng của phiên mới và yêu cầu giải trình. SOP, IFU và chứng chỉ có thể lưu dưới dạng PDF cùng tham chiếu theo từng mức. Tệp nguồn có mã SHA-256 và được kiểm tra lại khi tải.
- `method.approve` cho phép trả hồ sơ, ký và ghi nhận đưa phương pháp vào sử dụng. Quản trị viên có quyền này theo cơ chế chung. Kế hoạch có lựa chọn yêu cầu quyền chốt và người ký độc lập theo SOP. Bản PDF `QC-EP15 v1.0` lấy số liệu, tiêu chí, nhận diện đơn vị và người ký từ ảnh chụp đã chốt. Ghi nhận ngày áp dụng có lịch sử riêng.
- Phép tính hỗ trợ ANOVA cân bằng, giới hạn UVL theo tuyên bố độ chụm, Bias tương đối hoặc tuyệt đối và khoảng xác minh cho vật liệu chuẩn có bất định ghi trong chứng chỉ. Hồ sơ còn số thiếu, QC không đạt, số đo nghi ngoại lai hay bất định thuộc nguồn chưa hỗ trợ có thể gửi xem xét với căn cứ. Để xác minh bằng thiết kế cân bằng, xử lý theo SOP và thay phiên có lý do. Khi phòng xét nghiệm dùng bố trí khác, lưu hồ sơ ở trạng thái phù hợp để người duyệt xem xét.
- Ca nghiệm thu Natri dùng 50 số đo mô phỏng với phân vị và giá trị đối chiếu độc lập từ SciPy. Quy định nội bộ về tiêu chí, nguồn vật liệu, chứng chỉ và đối chiếu workbook CLSI đã đính chính cần được xác nhận theo SOP của đơn vị trước khi dùng hồ sơ để quyết định về phương pháp. [Đính chính EP15-A3 năm 2017](https://clsi.org/media/1649/ep15_correction_notice_20170523_web.pdf) · [Đính chính workbook năm 2024](https://clsi.org/media/eswdtvyc/ep15ed3ig1ig2_correction_notice_web_20240508.pdf)

## 1. Mục tiêu và phạm vi

Thêm một mục **Xác minh & thẩm định** trong nhóm **Vận hành**. Phân hệ quản lý bằng chứng đánh giá phương pháp trước khi đưa vào sử dụng, từ tiêu chí đã xác định đến kết luận được người có thẩm quyền phê duyệt. Hồ sơ dùng danh mục xét nghiệm và máy hiện có, có dữ liệu thực nghiệm, quyền thao tác, lịch sử và báo cáo riêng.

| Loại hồ sơ | Khi dùng | Phạm vi triển khai |
| --- | --- | --- |
| Xác minh phương pháp, tên đầy đủ trên báo cáo là **Xác nhận giá trị sử dụng của phương pháp** | Phòng xét nghiệm triển khai phương pháp đã được thiết lập và sử dụng trong phạm vi đã công bố | Bản đầu hỗ trợ phương pháp định lượng theo EP15. Hồ sơ chạy thử đầu tiên là Natri trên một máy |
| Thẩm định phương pháp | Phương pháp do phòng xét nghiệm phát triển, phương pháp đã thẩm định được sửa đổi, hoặc sử dụng ngoài phạm vi công bố | Giai đoạn sau có kế hoạch thẩm định theo mục đích sử dụng, nhiều nghiên cứu thành phần và kết luận chung |
| Đánh giá lô thuốc thử | Thay lô trong quy trình vận hành | Tiếp tục dùng **So sánh hoá chất** của QC Lab. Về sau có thể đính kèm kết quả đã duyệt làm bằng chứng liên quan |

ISO 15189:2022 phân biệt xác minh ở mục 7.3.2 và thẩm định ở mục 7.3.3. Sổ tay của Cục Quản lý Khám, chữa bệnh dùng thuật ngữ “xác nhận giá trị sử dụng” và trình bày ví dụ thực hiện tại tiêu chí 8.16. Ví dụ độ chụm trong sổ tay có bố trí khác thiết kế EP15. Hồ sơ lưu rõ SOP, phiên bản và thiết kế thực nghiệm đã áp dụng. Khi SOP yêu cầu thiết kế khác, phát triển và nghiệm thu mẫu riêng cho thiết kế đó. [ISO 15189:2022](https://www.iso.org/standard/15189) · [Bảng đối chiếu HOKLAS, trang 29](https://www.itc.gov.hk/en/quality/hkas/doc/hoklas/HOKLAS016-A2.pdf#page=29) · [Quyết định 2429/QĐ-BYT](https://kcb.vn/van-ban/quyet-dinh-so-2429-qd-byt-ngay-12-6-2017-ban-hanh-tieu-chi-danh-gia-muc-chat-luong-phong-xet-nghiem-y-hoc.html) · [Sổ tay của Cục Quản lý Khám, chữa bệnh, mục 8.16](https://kcb.vn/upload/2005611/20210723/SO-TAY-HUONG-DAN-DANH-GIA-THUC-HIEN-TIEU-PXN_ban-cuoi_up.pdf)

### Bản đầu

- Một hồ sơ cho **một xét nghiệm trên một máy và một cấu hình phương pháp**. Mỗi mức nồng độ có tiêu chí và bảng số liệu riêng. Mẫu mặc định gồm hai mức, một phiên đo mỗi ngày, năm ngày, năm lần lặp mỗi mức trong mỗi phiên. Chọn vật liệu và mức phù hợp với mục đích sử dụng theo SOP.
- Một luồng đầy đủ từ lập kế hoạch, nhập tay hoặc nhập Excel, xử lý sai lệch, tính kết quả, xem xét, ký đến in PDF. Có thể chọn hồ sơ trước đó để lập lần xác minh lại, với tiêu chí và các số đo được quản lý theo từng phiên bản.
- Phạm vi kết luận bản đầu là **độ chụm lặp lại, độ chụm trong phòng xét nghiệm và độ chệch so với giá trị ấn định**. Báo cáo nêu những đặc tính đã đánh giá, điều kiện áp dụng và các việc còn phải hoàn thành theo SOP trước khi đưa vào sử dụng. [CLSI EP15](https://clsi.org/shop/standards/ep15/) · [CLSI EP15IG2, ví dụ thiết kế nghiên cứu](https://clsi.org/media/gadj0t1l/ep15ed3ig2e_sample.pdf)

Tuyến tính, khoảng đo mở rộng, giới hạn phát hiện và định lượng, khoảng tham chiếu, nhiễu, xét nghiệm định tính, kết nối LIS và chuyển dữ liệu sang Sigma có lộ trình riêng. Số đo thực nghiệm được lưu trong phân hệ mới. Hồ sơ có thể ghi mã căn cứ IQC hoặc tệp chứng minh tình trạng QC của phiên đo.

## 2. Luồng hồ sơ

| Trạng thái | Người thao tác | Điều kiện và kết quả |
| --- | --- | --- |
| **Nháp kế hoạch** | Người lập được phân công | Chọn máy, xét nghiệm, phạm vi sử dụng, vật liệu, tiêu chí, mốc dự kiến và SOP. Có thể lưu thiếu trường trong khi soạn |
| **Đang thực hiện** | Người thực hiện | Chốt kế hoạch trước khi ghi số đo đầu tiên. Nếu SOP yêu cầu duyệt kế hoạch thì người có thẩm quyền thực hiện bước chốt. Nhập kết quả theo phiên và theo mức, lưu tình trạng QC, giải trình sai lệch và lần chạy lại |
| **Chờ xem xét** | Người thực hiện gửi | Kiểm tra dữ liệu, tính một bản kết quả gắn với phiên bản. Người xem xét đọc được kế hoạch, số đo gốc, số đo dùng trong phân tích và sai lệch. Có thể trả về với lý do |
| **Đã ký** | Người có thẩm quyền | Xác nhận đúng bản xem trước, chọn **Đạt phạm vi đánh giá**, **Không đạt** hoặc **Chưa kết luận**, ghi căn cứ và hướng xử lý phù hợp. Lưu bản chụp bất biến của nội dung ký |
| **Đã huỷ** | Người có quyền | Huỷ hồ sơ chưa ký có lý do. Hồ sơ đã ký cần đính chính bằng phiên bản mới có liên kết và lịch sử đầy đủ |

- **Chốt kế hoạch** lưu người chốt, thời điểm, phiên bản SOP, tuyên bố của nhà sản xuất và nguồn của từng giới hạn. Nếu đổi tiêu chí, máy, vật liệu hoặc thiết kế sau khi đã có số liệu, lập phiên bản kế hoạch mới có lý do. Việc tiếp tục hoặc làm lại nghiên cứu do người xem xét quyết định theo SOP và được lưu trong hồ sơ.
- **Chạy lại và loại kết quả** lưu cả lần đo ban đầu, lý do, người thao tác và liên kết lần thay thế. App hiển thị các số đo cần xem xét và để người có thẩm quyền quyết định theo SOP. Hồ sơ có phiên QC không hợp lệ, số liệu thiếu hoặc sai lệch chưa xử lý vẫn đọc được tiến độ và nguyên nhân chưa thể kết luận.
- **Ký và phát hành** là hai mốc trong hồ sơ. Ký xác nhận kết luận cho nghiên cứu. Nếu đơn vị cần theo dõi quyết định đưa phương pháp vào sử dụng, lưu người quyết định, ngày áp dụng và bằng chứng của các đặc tính khác theo SOP. Bản đầu ghi nhận quyết định này dưới dạng thông tin có nhật ký, độc lập với trạng thái hoạt động của danh mục xét nghiệm.
- **Kết luận** dựa trên từng đặc tính bắt buộc đã chốt và tình trạng hợp lệ của dữ liệu. Nhánh tính chưa được thẩm tra hoặc thiếu căn cứ khiến đặc tính tương ứng ở trạng thái chưa kết luận. Kết luận không đạt có thể ký với căn cứ và hướng xử lý. Trường hợp vượt khoảng xác minh thống kê nhưng trong giới hạn cho phép chỉ được kết luận theo quy tắc đã định trong SOP, cùng lý giải được lưu khi ký.
- **Xác minh lại** tạo hồ sơ hoặc phiên bản liên kết khi thay đổi đáng kể cấu hình hoặc theo yêu cầu của đơn vị. Một hồ sơ có thể ghi kết luận không đạt và biện pháp xử lý, kể cả khi chưa lập NCE. Khi cần điều tra, bản đầu lưu tham chiếu hồ sơ NCE đã có. Giai đoạn sau mới mở luồng tạo NCE từ nguồn phương pháp và cập nhật bộ lọc nguồn tương ứng.

### Dữ liệu cần chốt

- **Phương pháp** gồm chỉ định hoặc phạm vi sử dụng, loại mẫu, tên và mã máy, nguyên lý, hệ thuốc thử và lô thuốc thử, hiệu chuẩn, đơn vị, tài liệu nhà sản xuất và SOP. Lưu bản chụp các định danh và tên hiển thị để hồ sơ đã ký đọc được sau khi danh mục thay đổi.
- **Mỗi mức nồng độ** gồm mã vật liệu, lô, nhà cung cấp, nồng độ dự kiến, giá trị ấn định, nguồn và độ không đảm bảo nếu có. Với độ không đảm bảo mở rộng, lưu hệ số phủ và loại độ không đảm bảo cùng giá trị gốc. Ghi tuyên bố độ chụm lặp lại và trong phòng xét nghiệm theo đúng mức hoặc phạm vi nồng độ, đơn vị tuyệt đối hay phần trăm và nguồn.
- **Mỗi phiên và lần lặp** gồm ngày chạy, thứ tự phiên, mã mức, thứ tự lần lặp, giá trị, đơn vị, người nhập, phương thức nhập, trạng thái QC, tình trạng hợp lệ và lý do. Mã mẫu thử nghiệm đủ để truy vết trong phòng xét nghiệm. Mẫu Excel của bản đầu chỉ chứa vật liệu kiểm tra và mã nội bộ.

## 3. Tính toán và diễn giải

### Độ chụm

Với thiết kế cân bằng một phiên mỗi ngày, dùng ANOVA một yếu tố theo phiên. Lưu số phiên và số lần lặp hợp lệ, trung bình, bậc tự do, tổng bình phương, trung bình bình phương và các thành phần phương sai. Từ đó hiển thị SD và CV của độ lặp lại và độ chụm trong phòng xét nghiệm. Giữ ước tính thành phần giữa phiên và thông báo khi phương sai ước tính âm được đưa về 0 theo phương pháp đã đối chiếu. CV chỉ có ý nghĩa nếu mẫu số hợp lệ và đại lượng phù hợp để biểu diễn bằng tỷ lệ.

Hiển thị riêng cột **Kết quả**, **Tuyên bố của nhà sản xuất**, **Giới hạn xác minh trên (UVL)** và **Nhận định** cho mỗi loại độ chụm ở mỗi mức. Khi kết quả lớn hơn tuyên bố, áp dụng nhánh UVL theo đúng phiên bản EP15 đã kiểm chứng. Thống kê nhiều mức được diễn giải theo tiêu chí chốt cho từng mức. Thiếu tuyên bố hợp lệ hoặc thiết kế lệch phạm vi hỗ trợ thì chỉ cung cấp phần mô tả cùng lý do chưa xác minh được. [CLSI EP15](https://clsi.org/shop/standards/ep15/) · [Hướng dẫn CLSI về xác minh độ chụm](https://clsi.org/shop/standards/ep15ig/) · [Nghiên cứu gốc về UVL và thiết kế xác minh](https://academic.oup.com/ajcp/article/156/6/1058/6296072)

### Độ chệch

- `Bias tuyệt đối = trung bình đo − giá trị ấn định`. `Bias% = 100 × Bias tuyệt đối / giá trị ấn định` đối với giá trị ấn định và đại lượng phù hợp để biểu diễn phần trăm. Giá trị ấn định bằng 0 có thể xem Bias theo đơn vị gốc. Giá trị ấn định thiếu, đơn vị lệch hoặc nguồn chưa đủ căn cứ có trạng thái riêng.
- Lưu riêng **Bias quan sát**, **khoảng xác minh thống kê** theo loại giá trị ấn định và **giới hạn Bias cho phép** chốt trước nghiên cứu. Khi độ chệch có ý nghĩa thống kê vẫn có thể nằm trong giới hạn cho phép. Hai nhận định được hiện riêng, kèm nguồn tiêu chí và lý giải của người xem xét. Chọn giới hạn theo SOP và mục đích sử dụng, tránh lấy mặc định ngưỡng TEa hay Bias của Sigma cho mọi hồ sơ.
- Bản đầu dự kiến hỗ trợ vật liệu có giá trị ấn định và tài liệu truy xuất rõ, với trường hợp bất định được kiểm chứng trước khi bật kết luận tự động. Mỗi trường hợp giá trị ấn định cần ánh xạ đúng cách tính khoảng xác minh, cách xử lý bất định và số mẫu/mức. Các tình huống chưa được hỗ trợ hiển thị phần ước tính mô tả và hướng dẫn thông tin nào còn thiếu.
- Khi tính sai số chuẩn của trung bình, dùng các ước tính độ chụm **theo đơn vị nồng độ**, rồi mới đổi cách biểu diễn khi cần. Khóa ca này bằng workbook đã sửa và thông báo đính chính chính thức ngày 08/05/2024. [Hướng dẫn CLSI về xác minh Bias](https://clsi.org/shop/standards/ep15ig2/) · [Đính chính workbook CLSI](https://clsi.org/media/eswdtvyc/ep15ed3ig1ig2_correction_notice_web_20240508.pdf)

### Chốt đặc tả thống kê trước khi bật đánh giá

Bản kế hoạch dựa trên nguồn công khai. Phòng xét nghiệm cần đối chiếu EP15 đầy đủ, hai hướng dẫn triển khai và workbook đã đính chính để chốt bảng đặc tả tính toán. Đặc tả ghi từng nhánh UVL, khoảng xác minh, bậc tự do, xử lý nhiều mức, bất định của giá trị ấn định, làm tròn và dữ liệu thiếu. Kết luận so trên giá trị chưa làm tròn. Quy tắc loại ngoại lai hay chấp nhận lượt chạy lại cần xác định theo SOP. Bản đầu chỉ tự đánh giá những thiết kế đã có dữ liệu đối chiếu. Dữ liệu khác thiết kế cân bằng được giữ nguyên để xem xét, kèm trạng thái chưa đủ điều kiện đánh giá theo mẫu đã chọn.

**Ca kiểm tra số học độc lập** dùng 25 số đo Natri mô phỏng ở một mức. Trung bình năm phiên lần lượt là 138, 139, 140, 141 và 142 mmol/L. Mỗi phiên có độ lệch −1, −0,5, 0, +0,5 và +1 mmol/L quanh trung bình của phiên. Kết quả cần ra trung bình 140, phương sai trong phiên 0,625 và phương sai giữa phiên 2,375 (mmol/L)², SD lặp lại 0,790569 và SD trong phòng 1,732051 mmol/L. Với giá trị ấn định giả lập 139,5 mmol/L, Bias là +0,5 mmol/L, khoảng +0,3584%. Ca này kiểm phép tính cơ bản. Bộ nghiệm thu cần đủ hai mức và có các nhánh UVL, khoảng xác minh và sai lệch dữ liệu.

## 4. Giao diện và biểu mẫu

- **Danh sách hồ sơ** lọc theo xét nghiệm, máy, năm, người phụ trách và trạng thái. Các cột gồm hồ sơ, xét nghiệm/máy, thiết kế, tiến độ thu thập, trạng thái và thao tác. Từ danh sách mở hồ sơ đã có hoặc lập hồ sơ mới.
- **Chi tiết hồ sơ** có bốn mục **Kế hoạch**, **Dữ liệu**, **Kết quả**, **Phê duyệt**. Tóm tắt ở đầu cho biết mã hồ sơ, SOP, phiên bản và trạng thái. Bảng nhập hiển thị các phiên theo ngày, tiêu đề cố định khi cuộn. Cho đổi mức nhanh bằng ô chọn, giữ số liệu đang nhập khi qua lại.
- **Excel** có mẫu tiếng Việt tải từ app và mã mẫu/phiên bản. Sheet dữ liệu dùng cột ngày chạy, mã phiên, mã mức, lần lặp, giá trị, đơn vị và ghi chú. Xem trước hiển thị dòng/cột lỗi, trùng khoá, khác đơn vị, ngày không hợp lệ và ô công thức. Chỉ nhập giá trị; kiểm tra kiểu số có dấu phẩy hoặc chấm thập phân theo quy tắc nhất quán. Cho biết sẽ thêm hay thay dòng nào trước khi ghi. Nạp lại cùng tệp cho cùng phạm vi phải an toàn khi thử lại. Ghi bản nhập và dấu vết nguồn trong một giao dịch.
- **Kết quả** tóm tắt từng mức bằng bảng đặt cạnh tiêu chí. Bảng chi tiết mở theo nhu cầu để xem từng phiên, thành phần ANOVA, sai lệch và điểm được đưa vào tính. Số đo thô và kết quả phân tích luôn truy ngược được tới nhau.
- **Báo cáo** ưu tiên một trang tóm tắt có mã và phiên bản biểu mẫu, mục đích, phạm vi, số liệu chính, kết luận, hành động sau đánh giá và phần ký. Phụ lục mang bảng gốc, điểm loại/chạy lại, tiêu chí, nguồn, các phép tính và bằng chứng. Bản xem trước và bản in lấy cùng nguồn. Khi mở lại hồ sơ đã ký, báo cáo dùng bản chụp có tên đơn vị, tên người ký và phiên bản biểu mẫu như tại thời điểm ký.
- **Cấu hình biểu mẫu EP15** nằm cùng các báo cáo khác tại Báo cáo & Biểu mẫu, gồm mã, phiên bản và ngày hiệu lực; mặc định `QC-EP15`, `1.0`, chưa khai ngày hiệu lực. Khi chưa ký, dùng cấu hình hiện hành. Lúc ký, main lưu đủ ba trường trong bản chụp có dấu vân tay. Bản ký cũ chỉ có chuỗi `template` tiếp tục dùng mã/phiên bản cũ và không có ngày hiệu lực; không viết lại bản ký hoặc lấy cấu hình mới để bổ sung ngược.
- **Đồng bộ giao diện** dùng PageHeader, bảng, nút, trạng thái và token QC Lab hiện có. Giữ chữ 14 / 13,5 / 13 px theo vai trò, khoảng cách dọc 16 px và icon điều hướng 16 px. Kiểm tra chiều rộng 1680, 1366 và 1050 px, điều khiển bằng bàn phím, cuộn bảng và bản in A4. [Hệ thiết kế QC Lab](../DESIGN-SYSTEM.md)

## 5. Kiến trúc, quyền và lưu trữ

| Thực thể đề xuất | Trách nhiệm |
| --- | --- |
| `method_studies` | Mã hồ sơ, xét nghiệm/máy tham chiếu, chủ hồ sơ và quan hệ với lần đánh giá trước |
| `method_study_revisions` | Phiên bản kế hoạch, trạng thái, SOP/chuẩn và bản chụp cấu hình, `row_version` để kiểm ghi đồng thời |
| `method_study_levels`, `method_study_runs`, `method_study_results` | Vật liệu/mức và giới hạn, các phiên thử nghiệm, số đo và liên kết lượt thay thế. Khoá nghiệp vụ ngăn một ô có hai số đo hiệu lực cùng lúc |
| `method_study_evidence` | Tài liệu căn cứ, tệp nguồn, tên tệp, mã băm, loại nội dung và thông tin nhập. Sử dụng đường lưu và đọc có kiểm soát của app để sao lưu mang theo được bằng chứng |
| `method_study_decisions` | Lịch sử chốt, trả về, huỷ, ký và đính chính. Quyết định ký chứa bản chụp dữ liệu dùng tính, kết quả, phiên bản thuật toán và biểu mẫu, người ký, thời điểm và dấu vân tay nội dung |

- **Main process** phân tích và phân quyền cho cả IPC và LAN. Đặt phép tính ở lớp nghiệp vụ thuần để kiểm thử độc lập, bản xem trước dùng cùng logic. Hợp đồng IPC khai ở `app/shared/qc-api.d.ts`, dòng đọc giữ `snake_case` và nháp biểu mẫu dùng `camelCase`. Renderer hiển thị dữ liệu, điều phối bước và in kết quả đã tính.
- **Quyền** tách quyền mở trang, quyền ghi của vai trò và quyền nghiệp vụ `method.approve` dự kiến. Người thực hiện được nhập khi hồ sơ còn mở. Người được giao quyền ký thực hiện kết luận theo SOP. Xác nhận với đơn vị cách cấp quyền cho quản trị viên và điều kiện ký khác người thực hiện nếu SOP yêu cầu. Rà các tài khoản cũ có quyền mặc định để trang mới xuất hiện đúng đối tượng khi nâng cấp.
- **Toàn vẹn** dùng `writeCommand()` theo trình tự quyền, kiểm dữ liệu, giao dịch, nhật ký và thông báo sau commit. Quyền lấy từ phiên đăng nhập. Khi ghi hoặc ký, kiểm `expectedVersion` cùng dấu vân tay bản xem trước phù hợp. Khi hai máy cùng sửa, báo xung đột và giữ phần người thứ hai đang gõ để đối chiếu. Giữ dữ liệu gốc và lịch sử sửa; tránh ghi hàng loạt vào nhật ký từng ô khi một lần nhập theo lô đã có bản ghi truy vết.
- **Nâng cấp và sao lưu** thêm migration tiến theo schema hiện tại. Cập nhật danh sách bảng, thứ tự phục hồi, kiểm khoá ngoại, sao lưu SQLite, dữ liệu xem trước và các đường Firebase nếu site dùng. Gói khôi phục có chữ ký hồ sơ phải chứa đủ bản chụp và bằng chứng. Bảo vệ hồ sơ đã ký khỏi phục hồi đè mất ở chế độ vận hành. Chốt phạm vi dữ liệu đưa lên Firebase theo cấu hình đơn vị, đồng thời kiểm thử dung lượng tệp và tính toàn vẹn của tệp khi xuất/nhập lại.
- **Phạm vi tích hợp bản đầu** dùng chung danh mục, quyền, nhật ký, biểu mẫu và sao lưu. Hồ sơ thực nghiệm có định danh riêng. Thay đổi tiêu chí trong phân hệ có hiệu lực với hồ sơ tương ứng. Cấu hình Mean/SD, TEa, Bias, Westgard và các kỳ đã lưu của QC Lab tiếp tục do các luồng hiện tại quản lý.

## 6. Thứ tự triển khai và tiêu chí nghiệm thu

| Giai đoạn | Bàn giao | Điều kiện nghiệm thu |
| --- | --- | --- |
| **0 · Chốt nghiệp vụ** | SOP và ví dụ mẫu của đơn vị, đặc tả EP15 kèm nguồn, mẫu báo cáo và sơ đồ quyền | Chọn phạm vi Natri trên một máy, vật liệu/nguồn giá trị ấn định, tuyên bố độ chụm, tiêu chí Bias và thẩm quyền ký. Đối chiếu một bộ dữ liệu chuẩn có kết quả đã biết |
| **1 · Hồ sơ và engine** | Migration, quyền, lưu hồ sơ, nhập tay, phiên bản kế hoạch, tính độ chụm và Bias | Kiểm thử bằng dữ liệu chuẩn, ca mô phỏng, dữ liệu thiếu, UVL, bất định, kết quả cận ngưỡng và hai máy sửa cùng lúc |
| **2 · Xem xét và phát hành** | Danh sách, bốn mục chi tiết, gửi/trả/ký, PDF và lịch sử | Lập trọn hồ sơ Natri, in tóm tắt/phụ lục, ký, đổi tên máy rồi in lại đúng nội dung đã ký. Ký sai phiên bản phải bị chặn và có phản hồi rõ |
| **3 · Excel và chạy thử** | Mẫu Excel, xem trước, nhập giao dịch, sao lưu/phục hồi và kiểm thử Electron/LAN | Nhập file sạch, file có lỗi và file nhập lại. Khôi phục một hồ sơ đã ký trên dữ liệu thử rồi đối chiếu kết quả, dấu vân tay, tệp căn cứ và lịch sử |

### Danh sách nghiệm thu bắt buộc

1. **Thiết kế và số liệu** kiểm đủ lịch, số phiên/số lần lặp, mức và đơn vị. Ca thiếu ô, trùng ô, QC phiên không đạt, làm lại phiên và loại một kết quả giữ đúng lịch sử và trạng thái. So đầu vào, tổng và trung gian thống kê với bộ đối chiếu đã duyệt.
2. **Độ chụm** kiểm các nhánh dưới tuyên bố, vượt tuyên bố nhưng trong UVL, vượt UVL, thiếu tuyên bố, phương sai giữa phiên ước tính âm và tình huống CV không phù hợp. Kết luận không đổi do định dạng hoặc làm tròn.
3. **Bias** kiểm sai khác theo dấu, đơn vị nồng độ của sai số chuẩn, nguồn có/thiếu bất định, giá trị ấn định bằng 0, nhiều mức, vượt khoảng xác minh nhưng vẫn trong giới hạn Phòng xét nghiệm và vượt đồng thời hai giới hạn.
4. **Quyền và đồng thời** kiểm người chỉ xem, kỹ thuật viên, người duyệt, tài khoản bị thu hồi quyền giữa lúc thao tác, hai phiên ghi cạnh tranh và gửi lặp. Đăng nhập LAN phải áp cùng quyền với Electron. Ký áp lên đúng bản đã xem.
5. **Báo cáo và phục hồi** kiểm A4, bảng nhiều trang, tiếng Việt, dữ liệu thiếu, đính chính, tên/mã theo thời điểm ký và tệp nguồn. Khôi phục backup trước khi có phân hệ phải nâng schema và giữ dữ liệu cũ. Khôi phục sau khi có phân hệ phải giữ đủ hồ sơ và phiên bản.
6. **Hồi quy QC Lab** chạy `npm test`, `npm run typecheck`, `npm run build`, bài giao diện theo hệ thiết kế và luồng đầu-cuối trên bản dev/Electron/LAN. Đối chiếu số liệu IQC, Westgard, Sigma, Ngoại kiểm và NCE của bộ thử trước và sau khi thêm phân hệ.

Trước khi chạy thử tại đơn vị, người phụ trách nghiệp vụ đối chiếu hồ sơ Natri với SOP, workbook và mẫu báo cáo đang dùng. Biên bản nghiệm thu ghi bộ dữ liệu đối chiếu, phiên bản tiêu chuẩn, sai số số học chấp nhận được và kết quả so từng ca. Đây là căn cứ để chốt việc mở chức năng cho người dùng.

## 7. Lộ trình sau bản đầu

| Ưu tiên đề xuất | Nghiệp vụ mới trong phân hệ | Căn cứ |
| --- | --- | --- |
| 1 | So sánh hai phương pháp hoặc hai hệ đo trên mẫu ghép cặp. Đánh giá Bias ở nồng độ quyết định đã chốt. Đánh giá tương đương kết quả giữa nhiều máy trong cùng hệ thống được đặc tả riêng khi có nhu cầu | [CLSI EP09](https://clsi.org/shop/standards/ep09/) · [CLSI EP31 Plus](https://clsi.org/shop/standards/ep31-plus/) |
| 2 | Xác minh tuyến tính. Chốt nồng độ thử và giới hạn sai lệch theo nồng độ. Xác minh khoảng đo mở rộng khi dùng quy trình pha loãng được quản lý như nghiên cứu riêng | [CLSI EP06](https://clsi.org/shop/standards/ep06/) · [CLSI EP34](https://clsi.org/shop/standards/ep34/) |
| 3 | Các loại hồ sơ theo nhu cầu gồm khoảng tham chiếu, khả năng phát hiện, nhiễu hoặc phương pháp định tính | [Danh mục tài liệu xác minh của CLSI](https://clsi.org/resources/insights-blog/verifying-performance-claims-for-medical-laboratory-tests/) |
| 4 | Hồ sơ thẩm định nhiều nghiên cứu cho phương pháp tự phát triển, sửa đổi hoặc ngoài phạm vi. Mỗi đặc tính có kế hoạch, dữ liệu, tiêu chí và bằng chứng riêng trước khi ký kết luận cho mục đích sử dụng | [CLSI EP19](https://clsi.org/shop/standards/ep19/) · [CLSI EP05 Plus](https://clsi.org/shop/standards/ep05-plus/) |

Mỗi loại nghiên cứu có phiên bản giao thức và bộ kiểm thử riêng. Hồ sơ đã ký tiếp tục đọc được bằng bản chụp, kể cả sau khi cập nhật giao thức hoặc thuật toán.

## 8. Mở rộng EP15 cho nhiều xét nghiệm

Cập nhật 24/11/2026. Phân hệ chuyển từ hồ sơ thử Natri sang dùng cho sinh hoá, điện giải và khí máu. Thuật toán đổi phiên bản thành `EP15-A3 · QC Lab 1.1`. Hồ sơ đã ký giữ nguyên kết quả trong bản chụp. Hồ sơ đang chờ xem xét giữ bản tính đã lưu lúc gửi.

### Giai đoạn A · Sửa quy tắc kết luận

| Nội dung | Quyết định | Căn cứ |
| --- | --- | --- |
| Độ nhạy của khoảng xác minh | Nửa độ rộng khoảng lớn hơn giới hạn Bias chỉ là cảnh báo “Chưa đủ độ nhạy”, không chuyển kết luận sang chưa kết luận. Trung bình nằm trong khoảng xác minh và Bias trong giới hạn thì độ chệch được xác minh | EP15-A3: trung bình nằm trong khoảng xác minh là đã xác minh độ chệch |
| Giá trị ấn định từ ngoại kiểm hoặc nhóm đồng đẳng | Thêm nguồn **Nhóm đồng đẳng / ngoại kiểm** với SD nhóm và số phòng xét nghiệm `n`. `u = SD nhóm / √n`, bậc tự do `n − 1` đưa vào công thức Satterthwaite cùng sai số chuẩn của trung bình (4 bậc tự do). Vật liệu chuẩn có chứng chỉ giữ bậc tự do vô hạn | EP15-A3, xác minh độ chệch với vật liệu có giá trị từ khảo sát liên phòng. Đối chiếu workbook đã đính chính trước khi dùng hồ sơ để quyết định |
| Quy định SOP cấp phòng xét nghiệm | “Duyệt khi chốt kế hoạch” và “Người ký độc lập” do người có quyền `method.approve` đặt một lần cho cả phân hệ. Kế hoạch lưu bản chụp quy định tại thời điểm chốt. Khi ký, áp quy định chặt hơn giữa bản chụp và quy định hiện hành | ISO 15189:2022 mục 7.3.2 và 8.3 về kiểm soát và phê duyệt |
| Ngày chạy trước ngày chốt kế hoạch | Không chặn nhập, nhưng hồ sơ hiện cảnh báo và bắt buộc giải trình khi gửi xem xét. Người duyệt đọc cảnh báo trên kết quả và báo cáo | Tiêu chí phải xác định trước khi thực nghiệm |

### Giai đoạn B · Tổng quát cho mọi xét nghiệm định lượng

- Chọn xét nghiệm từ danh mục TEa tham chiếu dùng chung với Cấu hình chung, kể cả xét nghiệm tham chiếu do phòng xét nghiệm bổ sung. Chọn máy đang hoạt động riêng, kể cả khi máy chưa có cấu hình nội kiểm cho xét nghiệm đó. Có thể chỉnh đơn vị gợi ý trước khi lập hồ sơ hoặc để trống với xét nghiệm như pH. Các tiêu chí EP15 vẫn nhập theo căn cứ của kế hoạch xác minh.
- Số đo và giá trị ấn định nhận số âm và số 0, ví dụ kiềm dư (BE). Tuyên bố độ chụm và giới hạn Bias vẫn phải dương.
- CV và giới hạn Bias theo phần trăm chỉ dùng khi giá trị ấn định dương. Với pH và các đại lượng thang log, chọn SD và Bias theo đơn vị gốc theo SOP. Bias % hiển thị “—” khi giá trị ấn định bằng 0.
- Mỗi hồ sơ có 2 hoặc 3 mức. Hệ số UVL dùng phân vị `1 − 0,05/L` của χ², khoảng xác minh Bias dùng phân vị `1 − 0,05/(2L)` của Student, với `L` là số mức đã chốt. Các mức phải khác nhau về mã mẫu và giá trị ấn định.

### Giai đoạn C · Hồ sơ theo bảng xét nghiệm (chưa triển khai)

Điện giải và khí máu đo nhiều xét nghiệm trong cùng lần chạy. Hồ sơ theo bảng dùng chung lịch phiên, trạng thái QC phiên, vật liệu và tệp Excel. Mỗi xét nghiệm vẫn có tiêu chí, kết quả và kết luận riêng. Người duyệt ký theo từng xét nghiệm hoặc ký cả bảng khi mọi xét nghiệm đã có kết luận. Thiết kế dữ liệu cần chốt trước khi làm: bảng con theo xét nghiệm, cách tạo phiên bản khi chỉ một xét nghiệm cần làm lại, và mẫu báo cáo nhiều xét nghiệm.

### Giai đoạn D · So sánh phương pháp EP09 (chưa triển khai)

Dùng khi thay máy hoặc khi một xét nghiệm chạy trên nhiều máy. Đây là ưu tiên 1 của lộ trình ở mục 7.

### Nghiệm thu giai đoạn A và B

- Ca Natri cũ cho cùng ANOVA, UVL và khoảng xác minh.
- Ca thiếu độ nhạy cho kết luận đạt kèm cảnh báo. Ca nhóm đồng đẳng khớp phép tính Satterthwaite độc lập.
- Ca 3 mức dùng phân vị Bonferroni theo 3 mức. Ca BE âm và pH không đơn vị lập, chốt và tính được.
- Kỹ thuật viên không bỏ được quy định duyệt kế hoạch hoặc người ký độc lập bằng nội dung kế hoạch.
- Ngày chạy trước ngày chốt bắt buộc giải trình khi gửi xem xét.
