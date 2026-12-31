# Kho vật tư & hoá chất

Mở thẻ **Kho vật tư & hoá chất**. Mọi tài khoản có quyền kho kết nối đến cùng một máy chủ đều xem chung một sổ. Bản xem trước trên cổng 5174 có dữ liệu riêng của trình duyệt. Sao lưu và phục hồi dữ liệu trên **máy chính Electron**.

## Bắt đầu

Kho mở ở thẻ **Tổng quan**, tiếp theo là **Nhập xuất**, **Tồn kho**, **Kiểm kê** và **Danh mục**. Bấm vào một ô thống kê để mở danh sách đã lọc. Mặt hàng đang dùng được tính là hết tồn khi không còn lô nào có số dư, kể cả khi chưa nhập lần nào. Hai ô hạn dùng chỉ tính lô còn tồn, tính từ ngày máy chủ. Lô hết hạn hôm nay thuộc nhóm còn 0–30 ngày.

Trong **Mặt hàng cần chú ý**, bấm tên mặt hàng để xem thẻ kho của lô hoặc chi tiết mặt hàng hết tồn. Bảng này hiển thị 20 dòng mỗi trang. **Giao dịch gần nhất** hiển thị tối đa 8 phiếu nhập, xuất còn hiệu lực. Bấm số phiếu để xem đầy đủ các dòng hoặc **Xem tất cả** để mở lịch sử nhập xuất.

1. Trong **Người dùng**, quản trị viên chọn thẻ **Kho vật tư & hoá chất** cho những tài khoản cần truy cập. Khi nâng cấp, các tài khoản kỹ thuật viên và người xem cũ giữ nguyên phạm vi đã có.
2. Vào **Danh mục** để thêm mặt hàng. Nhập tên, ĐVT, mã hàng, nhóm và đơn vị cung cấp. Hệ thống tự cấp mã nội bộ riêng cho từng mặt hàng và hiển thị mã này khi để trống mã hàng. Có thể gõ nhóm, đơn vị tính và nhà cung cấp mới hoặc chọn lại giá trị đã dùng. Mở **Thiết lập nâng cao** để chọn số chữ số thập phân từ 0 đến 3 (mặc định 0), theo dõi lô, hạn dùng và trạng thái đang dùng. Giữ nguyên mã, số lô có số 0 đầu.
3. Chọn **Danh mục → ⋯ → Nhập từ Excel** để thêm danh sách sản phẩm. Ghi các giao dịch bằng **Nhập kho** và **Xuất kho** trong thẻ **Nhập xuất**.
4. Trong **Tồn kho**, chọn **Khoảng ngày**, đặt ngày kết thúc là ngày chuyển và chọn **Tất cả lô**. Đối chiếu số lượng cuối kỳ theo từng đơn vị tính và số lô với số thực đếm. Nếu có chênh lệch, tra các giao dịch trong thẻ kho và so với chứng từ gốc.

Trong **Danh mục**, bấm biểu tượng **Chi tiết** ở cuối dòng. Quản trị viên trên máy chính có thể chọn **Sửa mặt hàng** hoặc **Xoá mặt hàng** ở chân khung bên phải. Chỉ có thể xác nhận xoá khi mặt hàng chưa có giao dịch. Thao tác này xoá cả các tên cũ của mặt hàng.

Mặt hàng đã có phiếu được giữ lại kể cả khi hết tồn. Để ngừng dùng, vào **Chi tiết → Sửa mặt hàng → Thiết lập nâng cao**, bỏ chọn **Đang dùng** rồi lưu. Vẫn có thể đổi tên và tìm theo tên cũ. Đơn vị, độ chính xác và quy tắc theo dõi lô, hạn được giữ cố định.

## Theo dõi lô hoá chất mới

1. Trong **Nhập xuất → Xuất kho**, chọn mặt hàng và số lô. Nếu bạn có quyền xem **So sánh hoá chất**, mục **So sánh lô** hiện ngay. Ở lần xuất sử dụng đầu tiên của lô chưa có hồ sơ, chọn một trong hai mục.
   - **So sánh** được chọn sẵn. Sau khi lưu, bấm **Chưa so sánh** trên dòng **Lô mới** để lập hồ sơ.
   - **Không yêu cầu so sánh** áp dụng riêng cho lô đang xuất. Khi lưu thành công, nhật ký và thẻ kho của lô hiện trạng thái này. Tổng quan ngừng nhắc so sánh lô đó, các nhắc việc về hạn dùng và tồn kho vẫn hoạt động.
2. Nếu đã liên kết hồ sơ so sánh với lô kho trước khi xuất, phiếu hiện trạng thái hồ sơ và ẩn hai lựa chọn ngay từ lần xuất đầu. Các lần xuất sau cũng chỉ hiện trạng thái. Khi sửa, xoá hoặc đảo hết phiếu xuất sử dụng, bạn có thể chọn lại ở lần xuất tiếp theo nếu lô chưa có hồ sơ còn hiệu lực. Phiếu xuất vẫn trừ tồn bình thường và không tự tạo hồ sơ hay sự kiện đổi lô. Hàng không chia lô và phiếu xuất huỷ không kích hoạt gợi ý.
3. Trong **Tồn kho**, mở **Thẻ kho** ở cuối dòng của lô rồi bấm **Lập so sánh**. Bạn có thể lập hồ sơ trước lần xuất đầu tiên. Với lô đã xuất sử dụng, mở **Nhập xuất** và bấm nhãn có mũi tên trên dòng **Lô mới** để xem hồ sơ gần nhất chưa huỷ hoặc lập hồ sơ nếu chưa có.
   Nếu ứng dụng tìm thấy hồ sơ cùng số lô mới, kiểm tra mặt hàng và hồ sơ trước khi tạo. Bấm **Tiếp tục nhập** để mở bản đang nhập hoặc **Liên kết lô** để gắn lô kho sau khi đối chiếu. **Tạo hồ sơ riêng** mở biểu mẫu cho một phép so sánh độc lập.
4. Mở **Xét nghiệm áp dụng**, chọn xét nghiệm theo đúng máy rồi bấm **Áp dụng** và lưu hồ sơ. Trong phần **Đánh giá**, bấm **Chốt hồ sơ**, kiểm tra hai số lô, số cặp, Bias và kết quả trước khi bấm **Xác nhận chốt**. Hồ sơ đã chốt chỉ được xem lại.
5. Khi hồ sơ mới nhất đã chốt và đạt sàng lọc, bấm **Ghi đổi lô** ở cùng vị trí. Nếu hồ sơ hiện **Cần xem xét**, quản trị viên phải ghi quyết định trước theo [mục So sánh hoá chất](<Quy trình sử dụng QC Lab.md#9-so-sánh-hoá-chất>). Kiểm tra máy, ngày, thời điểm và phạm vi xét nghiệm rồi lưu. Từ dòng sự kiện, bấm **Xem hồ sơ so sánh** để tra cứu.

Tổng quan tiếp tục nhắc lô đã xuất mà chưa so sánh hoặc chưa được miễn, kể cả khi lô đã hết tồn hoặc hết hạn. Để dừng nhắc, lập hồ sơ so sánh hoặc để quản trị viên ghi miễn khi ghi đổi lô.

**Lô đã xuất trước khi nâng cấp lên 1.2.2**. Nếu vật tư không cần so sánh, quản trị viên trên máy chính mở **Tồn kho → Thẻ kho**, chọn đúng lô còn tồn, bấm **Không yêu cầu so sánh**, nhập lý do và xác nhận. Nút này chỉ hiện khi lô còn phiếu xuất sử dụng và chưa có hồ sơ so sánh hoặc sự kiện miễn còn hiệu lực. Nhật ký lưu người xác nhận và lý do. Tổng quan ngừng nhắc so sánh riêng lô đó. Phiếu xuất và số tồn giữ nguyên. Các lô cũ này tự hết nhắc khi xuất hết.

Khi ghi đổi lô trên máy, lựa chọn trên phiếu xuất không thay thế căn cứ đổi lô. Nếu SOP không yêu cầu so sánh và chưa có hồ sơ còn hiệu lực, quản trị viên chọn lô từ kho trong **Sổ sự kiện máy → Ghi sự kiện → Đổi lô hoá chất** và ghi rõ căn cứ. Việc miễn so sánh này chỉ áp dụng cho sự kiện đó.

## Nhập và xuất danh mục Excel

Để xuất tất cả mặt hàng sau lọc, kể cả các trang sau, chọn **Danh mục → ⋯ → Xuất Excel**.

Với cùng bộ lọc, tên tệp PDF và Excel trong kho chỉ khác đuôi **.pdf** và **.xlsx**. Tên báo cáo đi kèm ngày hoặc khoảng ngày theo dạng **ngày-tháng-năm**, ví dụ **Tồn kho theo lô - 01-12-2026 đến 23-12-2026.pdf**. Nếu chọn một ngày, tên tệp chỉ ghi ngày đó một lần. Tên tệp **Thẻ kho** có thêm tên mặt hàng, còn **Phiếu kiểm kê** có thêm số phiếu hoặc chữ **Nháp**.

Khi nhập, nên đặt cột **Mã hàng** ở dạng văn bản để giữ nguyên mã, nhất là mã dài hơn 15 chữ số. Nếu ô là số nguyên và có định dạng như `00000`, kho giữ các số 0 ở đầu theo mẫu đó. Ví dụ, số 17 hiển thị thành `00017` sẽ được nhập là `00017`. Kho không thể khôi phục các chữ số mà Excel đã làm tròn.

1. Trên máy chính, bấm **Danh mục → ⋯ → Nhập từ Excel** để mở cửa sổ chọn tệp. Chọn tệp danh sách sản phẩm có một trang **Danh mục mặt hàng** (mẫu cũ `Product_Master`) và không kèm trang lịch sử giao dịch, kể cả `In_Out` hoặc `InOut_Report`. Năm cột từ A đến E ở dòng 1 lần lượt là **STT**, **Tên sản phẩm**, **ĐVT**, **Mã hàng**, **Nhóm**. Tệp có thể dùng **ID** thay **STT**.
2. Sau khi chọn tệp, ứng dụng tự mở bản xem trước. Kiểm tra số mặt hàng mới và đã có. Kho đối chiếu theo tên hiện tại và tên cũ. Tên đã có cùng ĐVT được bỏ qua, kể cả khi mã hàng hoặc nhóm khác. Nhiều sản phẩm có thể dùng chung mã hàng. Nếu thiếu tên, ĐVT hoặc nhóm, trùng tên trong tệp hay khác ĐVT trong kho, sửa ở dòng Excel được báo rồi bấm **Đổi tệp**.
3. Bấm **Nhập danh mục** và xác nhận. Mỗi mặt hàng mới có mã nội bộ riêng, mặc định theo dõi số lô, hạn dùng và số lượng nguyên. Cột **STT** không dùng làm mã. Kho không tự suy ra đơn vị cung cấp. Có thể sửa thiết lập trong danh mục trước giao dịch đầu tiên.

Nhập riêng danh mục không tạo lô, phiếu hoặc số dư. Mặt hàng mới sẽ hiện trong nhóm **Hết tồn** cho đến khi nhập kho.

## Sửa hạn dùng, huỷ nháp và xử lý đề nghị

- **Sửa hạn dùng.** Khi nhập sai hạn trên dòng nhập đầu tiên, mở chi tiết phiếu, chọn **Sửa phiếu**, nhập hạn đúng và lý do. Nếu phiếu sai đã xoá và lô không còn phát sinh phụ thuộc, có thể nhập lại với hạn đúng. Kho lưu hạn trước khi sửa và ghi nhật ký. Khi có giao dịch khác hoặc nháp kiểm kê liên quan, xử lý các ràng buộc được thông báo trên màn hình trước.
- **Đổi ngày xuất.** Kiểm tra lại số lượng được phép xuất trên lô đã chọn. Khi lô không còn đủ điều kiện, chọn lại lô. Ngày đã chốt kiểm kê không cho xuất trên lô thuộc phiếu chốt.
- **Kết thúc nháp.** Người có quyền ghi kho mở nháp, chọn **Huỷ nháp** và nhập lý do. Số kiểm đếm đã ghi, người huỷ và thời điểm được giữ để tra cứu. Việc huỷ nháp giữ nguyên số dư.
- **Đề nghị sửa.** Quản trị viên có thể xử lý trên phiếu đủ điều kiện, từ chối hoặc chuyển sang phiếu bù và ghi lý do. Nếu đã chốt, giữ nguyên phiếu gốc. Chuyển sang phiếu bù chỉ ghi nhận phương án xử lý. Cần lập phiếu bù riêng để ghi biến động kho.

## Sao lưu và phục hồi kho

Bản sao lưu của QC Lab bao gồm danh mục, lô, phiếu nhập xuất, các dòng chi tiết, sổ sử dụng và phiếu kiểm kê cả nháp lẫn đã chốt. Để khôi phục dữ liệu về thời điểm sao lưu, dùng chức năng phục hồi trong **Cài đặt & Kết nối** trên máy chính. Thao tác này áp dụng cho dữ liệu toàn ứng dụng.

Thẻ **Nhập xuất** hỗ trợ xuất báo cáo Excel và in PDF để đối chiếu. Chỉ thẻ **Danh mục** có chức năng **Nhập từ Excel**.

## Kiểm kê theo lô

Người xem có quyền kho có thể tra phiếu và xuất báo cáo. Kỹ thuật viên và quản trị viên có thể lập và sửa nháp. Chỉ quản trị viên trên máy chính được chốt hoặc huỷ chốt.

1. Vào **Kiểm kê → + Lập phiếu kiểm kê**. Chọn ngày trước khi nhập liệu. Số dư lấy đến cuối ngày đã chọn. Các lô còn tồn được chọn sẵn nếu chưa bị khoá. Có thể chọn thêm lô hết tồn hoặc bỏ chọn lô chưa kiểm kê. Ô trên tiêu đề áp dụng cho tất cả các trang sau lọc. Tìm kiếm không tự bỏ chọn những dòng bị ẩn.
2. Nhập **Thực đếm** theo đúng ĐVT. Để trống khi chưa đếm và nhập **0** khi xác nhận đã hết. Chênh lệch bằng thực đếm trừ tồn sổ. Chọn **Lưu nháp** để lưu các lô đã chọn mà chưa thay đổi tồn. Bấm **Xem nháp → Sửa nháp** để tiếp tục.
3. Nhập giải trình cho từng lô chênh lệch. Nếu có giao dịch làm thay đổi tồn sổ, kiểm tra lại và lưu nháp trước khi chốt. Quản trị viên chọn **Chốt kiểm kê** sau khi hoàn tất nhập xuất trong ngày. Kho ghi điều chỉnh theo lô và giữ tồn sổ, thực đếm, giải trình, người kiểm kê, người duyệt và thời điểm thực hiện.
4. Phiếu đã chốt khoá giao dịch của từng lô có trên phiếu **đến hết ngày kiểm kê**, kể cả lô không chênh lệch. Các lô khác vẫn giao dịch bình thường. Kho kiểm tra cả lô cũ và lô mới khi sửa giao dịch. Giao dịch sau ngày chốt tiếp tục tính từ số đã kiểm kê.
5. Để xử lý sai sót, mở phiếu, chọn **Huỷ chốt**, nhập lý do và xác nhận. Kho bỏ điều chỉnh tại ngày kiểm kê, giữ phiếu cũ và tính lại các giao dịch tiếp theo. Nếu có nhiều mốc trên cùng lô, huỷ mốc mới nhất trước. Kho từ chối cả chốt và huỷ chốt nếu có thời điểm âm tồn. Lập phiếu mới nếu cần chốt lại.
6. Trong chi tiết phiếu, mở **⋯ → Xuất Excel** hoặc **In PDF** để lấy toàn bộ các dòng kèm trạng thái, thông tin xác nhận và chỗ ký tên.

Ngày của phiếu nháp đã lưu được giữ cố định. Nếu đang nhập số đếm mà kho có giao dịch mới, chọn **Cập nhật tồn sổ**. Kiểm tra số cũ bên dưới tồn sổ mới và các lô bị khoá hoặc bị loại khỏi phiếu. Những lô mới phát sinh cần được chọn thêm nếu muốn kiểm kê. Nếu người khác đã sửa chính phiếu đang mở, đối chiếu phần chưa lưu trước khi đóng và mở lại phiên bản mới nhất.

## Làm việc hằng ngày

| Việc cần làm | Thao tác |
| --- | --- |
| Tra mặt hàng | Trong **Danh mục**, bấm **Chi tiết** ở cuối dòng. Khung bên phải hiển thị thông tin mặt hàng, tổng tồn và số lượng có thể xuất đến hôm nay, độc lập với kỳ đang lọc ở thẻ khác. Với mặt hàng theo dõi lô, bấm số lô để xem thẻ kho riêng hoặc **Xem thẻ kho** để xem tất cả lô. |
| Tra phiếu gần nhất | Trong **Chi tiết mặt hàng**, xem tối đa 5 phiếu nhập hoặc xuất gần nhất. Mỗi phiếu chỉ cộng số lượng của mặt hàng đang xem trên các lô trong phiếu đó. Bấm số phiếu để xem phiếu gốc. Nhấn Esc để đóng từng khung và trở lại danh mục. |
| Xem tồn | Thẻ **Tồn kho** mặc định xem **Toàn bộ** giao dịch đến hôm nay. Chọn **Khoảng ngày** để đặt ngày bắt đầu và kết thúc. Tồn đầu kỳ tính đến trước ngày bắt đầu, tồn cuối kỳ và hạn dùng tính đến hết ngày kết thúc. Kỳ xem này độc lập với các thẻ khác. Có thể lọc theo nhóm, tên, mã hoặc số lô. |
| Lọc theo tồn cuối kỳ | **Lô còn tồn** (mặc định) hiển thị các lô có số dư lớn hơn 0. **Lô hết tồn** hiển thị các lô có số dư bằng 0. **Tất cả lô** hiển thị cả hai nhóm. Bấm thẻ cảnh báo hạn dùng sẽ chuyển về **Lô còn tồn**. Đổi lựa chọn trong bộ lọc tồn sẽ bỏ lọc cảnh báo. |
| Báo cáo tồn kho | Trong **Tồn kho**, bấm **In PDF** hoặc **Xuất Excel** để lấy tất cả các trang theo kỳ, bộ lọc lô, cảnh báo, nhóm và từ khoá đang chọn. Bản PDF khổ A4 ngang và trang Excel **Tồn kho theo lô** có cùng 11 cột cơ bản. Khi có lô đã huỷ trong kỳ, cả hai thêm cột **Huỷ** sau **Xuất**. Khi có lô với tổng điều chỉnh khác 0, cả hai thêm cột **Điều chỉnh** trước **Tồn cuối**. **Số ngày** tính từ ngày chốt đến hạn dùng. Số âm cho biết đã quá hạn, số 0 là hết hạn đúng ngày chốt. Lô chưa có hạn dùng để trống cột này. |
| Đối chiếu số dư | Tồn cuối bằng tồn đầu cộng nhập, trừ xuất, trừ huỷ rồi cộng điều chỉnh. Điều chỉnh gồm chốt tồn đầu phát sinh trong kỳ, chênh lệch kiểm kê và phiếu đảo, có thể âm hoặc dương. Thẻ kho hiển thị từng dòng điều chỉnh kể cả khi tổng bằng 0. Phiếu đã huỷ và phiếu huỷ tương ứng không tính vào số dư. |
| Tra lịch sử | Thẻ **Nhập xuất** mặc định hiển thị phiếu **Hôm nay**. Chọn **Khoảng ngày** để nhập **Từ ngày** và **Đến ngày**, hoặc **Toàn bộ** để xem đủ lịch sử. Có thể lọc **Tất cả / Nhập / Xuất / Huỷ** và tìm theo tên mặt hàng, mã, số lô, số phiếu, người tạo hoặc ghi chú. Cột **Người thực hiện** luôn ghi tên người tạo phiếu đầu tiên. Với phiếu nhập từ Excel, đây là người nhập tệp vào QC Lab. |
| Nhận biết lô xuất lần đầu | Cột **Ghi chú** tự hiện **Lô mới** trước ghi chú đã nhập ở dòng xuất sử dụng đầu tiên còn hiệu lực của từng mặt hàng và số lô. Hệ thống xét toàn bộ lịch sử theo ngày giao dịch, kể cả khi lọc ngày hoặc đổi trang. Nếu xoá hoặc đảo phiếu, dấu này chuyển sang lần xuất hợp lệ kế tiếp. Xuất huỷ và hàng không theo dõi số lô không được đánh dấu. |
| Xuất hoặc in lịch sử | Trong **Nhập xuất**, bấm **⋯** ở cuối thanh công cụ rồi chọn **Xuất Excel** hoặc **In PDF**. Cả hai lấy toàn bộ kết quả sau lọc, kể cả các trang sau. Bản PDF in khổ A4 ngang, có số phiếu và lặp lại tên cột trên mỗi trang. |
| Xem tổng trong Excel | Tên trang theo bộ lọc là **Lịch sử nhập xuất**, **Lịch sử nhập kho**, **Lịch sử xuất kho** hoặc **Lịch sử xuất huỷ**. Trang tính giữ mã hàng và số lô dạng chữ, tính tổng riêng theo loại giao dịch và đơn vị tính. Phiếu đã xoá, thay thế hoặc đảo được ghi rõ trạng thái và không cộng vào tổng. |
| Lập sổ kiểm soát VTTH | Trong **Nhập xuất**, chọn **Xuất**, lọc theo ngày xuất và từ khoá rồi bấm **⋯ → Sổ kiểm soát VTTH**. Khung bên phải lấy các dòng xuất còn hiệu lực trên tất cả các trang. Phiếu bị thay thế, xoá hoặc đảo không đưa vào sổ. |
| Đơn vị và phòng xét nghiệm | Tên đơn vị và khoa ở đầu sổ lấy từ Cài đặt. Ô **Phòng xét nghiệm** để trống khi mở sổ. Nhập tên rồi rời ô để lưu gợi ý. Bấm vào ô hoặc gõ không dấu để chọn lại. Ứng dụng nhớ tối đa 20 tên gần nhất trên máy này, riêng theo tài khoản và đơn vị. Nếu bỏ trống, Excel và PDF chừa dòng chấm để điền tay. |
| Người thực hiện | Chọn hoặc nhập họ tên rồi rời ô để lưu gợi ý. Ô này nhớ riêng 20 tên gần nhất theo tài khoản và đơn vị trên máy đang dùng. Bấm vào ô hoặc gõ không dấu để tìm. Tên vừa dùng hiện trước, tiếp theo là tên tài khoản hiện tại và người đã lập phiếu. |
| Chọn dữ liệu cho sổ | Chọn loại vật tư và người thực hiện chung. Bỏ chọn các dòng không cần, nhập ghi chú riêng từng dòng. Ô chọn trên tiêu đề áp dụng cho tất cả các trang. Mỗi dòng phiếu đã chọn tạo một dòng trong sổ, kể cả khi trùng số lô. |
| Ngày mở hộp | Chỉ chọn **Dùng ngày xuất làm ngày mở hộp** khi hai ngày trùng nhau trên các dòng đã chọn. Mặc định ngày mở hộp để trống. Kết quả QC và ngày kết thúc sử dụng để trống để điền sau. |
| Mã biểu mẫu | Quản trị viên mở **Báo cáo & Biểu mẫu → Biểu mẫu báo cáo PDF và Excel → Sổ kiểm soát VTTH** để sửa mã, phiên bản và ngày hiệu lực. Mặc định là **BMQL 05-13-25**, phiên bản **1.0**. Ngày hiệu lực chỉ hiện khi đã khai báo. |
| Xuất biểu mẫu | Trong khung lập sổ, chọn **In PDF** hoặc **Xuất Excel** để lấy riêng sổ khổ A4 ngang. Cả hai định dạng lấy cấu hình biểu mẫu tại thời điểm xuất. Các thông tin nhập ở đây chỉ áp dụng cho bản xuất, không ghi vào kho. Nút **⋯ → Xuất Excel** bên ngoài khung chỉ xuất bảng lịch sử. |
| Xem người tạo và người sửa | Bấm vào dòng hoặc biểu tượng **Chi tiết** cuối dòng để xem người tạo và thời gian tạo phiếu. Nếu phiếu đã sửa, khung bên phải hiển thị thêm **Người sửa gần nhất** và **Thời gian sửa gần nhất**. Bấm liên kết tới phiếu trước để xem thông tin tại lần ghi đó. |
| Tra phiếu cũ | Chọn kỳ chứa ngày của phiếu gốc. Nhập đầy đủ số phiếu vào ô tìm kiếm hoặc gõ **Đã xoá** hay **Đã thay thế** để tra các phiếu cùng trạng thái. Xoá từ khoá để về danh sách thông thường. |
| Nhập kho | Trong **Nhập xuất**, bấm **Nhập kho**, tìm mặt hàng theo tên hoặc mã. Kiểm tra ngày, nhập số lô mới và hạn dùng hoặc chọn lô cũ để điền hạn đã lưu. Khi tạo hoặc sửa phiếu nhập cho mặt hàng theo dõi hạn dùng, ngày nhập phải trước hoặc trùng ngày hết hạn. Điền **Số lượng nhập** và kiểm tra số lượng tồn. Mã chỉ khác chữ hoa, chữ thường hoặc khoảng trắng được coi là cùng lô, app sẽ yêu cầu dùng mã đã có. |
| Xuất kho | Trong **Nhập xuất**, bấm **Xuất kho**, chọn mặt hàng và ngày thực tế. Kho gợi ý lô còn hàng có hạn gần nhất. Điền **Số lượng xuất** và kiểm tra tồn sau xuất. Khi tạo hoặc sửa phiếu, kho chặn xuất quá tồn và ngày xuất sau hạn dùng. Nếu ghi bù cho lô hiện đã hết hạn, chỉ xác nhận khi đã xuất thực tế vào ngày còn hạn trên phiếu. Kho lưu riêng thời điểm ghi. |
| Xuất huỷ | Quản trị viên trên máy chính bấm **Xuất huỷ** trong **Nhập xuất** để ghi lượng hàng đã tiêu huỷ hoặc trả lại do hết hạn, hỏng hay vỡ. Chọn mặt hàng, lô, ngày huỷ thực tế, số lượng và nhập **Lý do huỷ**. Kho liệt kê mọi lô còn tồn, kể cả lô đã hết hạn và mặt hàng ngừng dùng, lô hết hạn đứng trước. Phiếu có số **XH**, không tính vào xuất sử dụng hay sổ kiểm soát VTTH và hiện thành cột **Huỷ** riêng trên thẻ kho, bảng tồn và báo cáo. Kho chặn huỷ quá tồn và ngày từ mốc chốt kiểm kê của lô trở về trước. |
| Số lượng tồn | Ô này luôn khoá và hiển thị số dư đã ghi sổ cuối ngày theo mặt hàng và lô. Khi xuất lùi ngày, giới hạn xuất dựa vào số dư thấp nhất từ thời điểm ghi đến hôm nay để tránh làm âm tồn ở giao dịch sau. Khi sửa phiếu xuất, kho bỏ qua lượng đã xuất trên đúng dòng đang sửa khi tính giới hạn. |
| Ghi liên tiếp | Mỗi lần lưu tạo một phiếu riêng cho một mặt hàng và một lô, với số phiếu tự cấp. Chọn **Lưu và tiếp tục** để giữ ngày và lập phiếu kế tiếp, kể cả khi cần xuất từ lô thứ hai. Tại ô số lượng hoặc ghi chú, dùng **Enter** để lưu hoặc **Ctrl + Enter** để lưu và tiếp tục. |
| Dùng lại thông tin | Mở dòng nhập hoặc xuất trong lịch sử rồi chọn **Lập mới tương tự**. Với phiếu cũ có nhiều dòng, chọn **Lập mới từ dòng …**. Kiểm tra lại ngày, lô, số lượng và ghi chú trước khi lưu. |
| Xem thẻ kho | Nhấn biểu tượng cuối dòng. Chọn **Tất cả lô** để xem chung mặt hàng. Bấm số phiếu để tra chứng từ và chọn sẵn dòng tương ứng. Cột **Người tạo** giữ tên người lập phiếu đầu tiên. Với phiếu nhiều dòng mở từ Tổng quan hoặc Danh mục, bấm tên mặt hàng trên phiếu để chọn dòng cần thao tác. Đóng khung bằng Esc để trở lại trang đang xem. |
| Sửa sai | Trong chi tiết phiếu nhập hoặc xuất, quản trị viên trên máy chính chọn **Sửa phiếu** rồi **Lưu thay đổi**, hoặc **Xoá phiếu** rồi **Xác nhận xoá** khi lô chưa bị khoá. Với phiếu nhiều dòng, thao tác chỉ áp dụng cho dòng đang chọn và giữ nguyên ngày, ghi chú cùng các dòng khác. Kỹ thuật viên có thể đề nghị sửa. Tồn đầu dùng **Đảo phiếu**. Kiểm kê dùng **Huỷ chốt** có lý do. Phiếu xuất huỷ không sửa được: quản trị viên chọn **Huỷ phiếu**, nhập lý do rồi lập phiếu mới nếu cần. Kho bỏ lượng huỷ tại ngày ghi phiếu, giữ phiếu gốc và từ chối nếu lô đã chốt kiểm kê từ ngày đó. |
| Kiểm tra sau khi sửa | Kho giữ phiếu gốc để tra cứu, huỷ hiệu lực tại ngày giao dịch và lập phiếu thay thế nếu còn dòng cần ghi. Thẻ kho và báo cáo chỉ tính giao dịch có hiệu lực. Kho chặn thao tác trùng, thay đổi gây âm tồn ở bất kỳ thời điểm nào và sửa hoặc xoá phiếu xuất đã ghi nhận sử dụng. |

Khi một máy khác vừa ghi, kiểm tra số dư mới trước khi lưu lại. Nếu đã nhập số lượng xuất, phiếu giữ lô đang chọn dù có thêm lô hạn gần hơn. Nếu lô đã chọn không còn đủ điều kiện xuất, hãy kiểm tra và chọn lại lô.

Nếu bị ngắt kết nối, kiểm tra số phiếu trong **Nhập xuất** trước khi lập lại. Các phiếu không tự phát sinh từ điểm QC. Kho không tự quy đổi giữa hộp, lọ và chai.
