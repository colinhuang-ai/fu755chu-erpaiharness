# BRD – Hệ thống ERP cho doanh nghiệp kinh doanh xăng dầu

| Thuộc tính | Giá trị |
|---|---|
| Loại tài liệu | Business Requirements Document (BRD) |
| Phiên bản | 0.3 – bản nháp để ban giám đốc góp ý (bỏ kênh bán lẻ; thêm tạm ứng, công tác phí) |
| Ngày | 29/11/2026 |
| Chủ sở hữu | Giám đốc công ty |
| Phạm vi | Bán hàng (bán buôn), Tài chính – Kế toán, Nhân sự; responsive trên mobile và desktop |

> Quy ước ưu tiên: **Bắt buộc** = thiếu thì không go-live; **Nên có** = làm trong giai đoạn đầu nếu kịp, nếu không thì giai đoạn sau.
> Các con số có ghi "đề xuất" là giả định để thảo luận, ban giám đốc chốt lại.

---

## 1. Tổng quan và mục tiêu

Công ty cần một hệ thống ERP duy nhất gom bán hàng, tài chính – kế toán và nhân sự về cùng một dữ liệu. Hệ thống phải chạy tốt trên cả điện thoại và máy tính, để ban giám đốc xem doanh thu, công nợ, tồn kho và nhân sự theo thời gian thực, không phải chờ báo cáo Excel cuối ngày.

**Bối cảnh (giả định, cần giám đốc xác nhận).** Công ty kinh doanh xăng dầu theo kênh bán buôn: bán cho đại lý, cửa hàng xăng dầu của khách và khách công nghiệp (nhà máy, doanh nghiệp vận tải, xây dựng). Công ty không bán lẻ. Giá bán thay đổi theo kỳ điều hành của Nhà nước, biên lợi nhuận mỏng. Vì vậy giá vốn, hao hụt và công nợ phải được kiểm soát hằng ngày.

**Vấn đề thường gặp cần giải quyết:**

- Số liệu nằm rải rác ở phần mềm kế toán, file Excel của phòng kinh doanh và kho, phải nhập lại nhiều lần.
- Cập nhật giá bán theo kỳ điều hành làm thủ công, dễ báo giá và lên đơn sai giá.
- Không biết lãi gộp theo từng khách hàng, mặt hàng, kho cho đến khi khóa sổ tháng.
- Công nợ quá hạn chỉ phát hiện khi đối chiếu cuối tháng; đơn hàng vẫn được giao cho khách đang nợ quá hạn.
- Hao hụt xăng dầu ở kho và trên đường vận chuyển vượt định mức không được cảnh báo kịp thời.
- Chấm công, xếp ca ở kho, theo dõi chuyến của tài xế và tính lương làm bằng tay, mất nhiều ngày mỗi kỳ lương.
- Tạm ứng, công tác phí khi lái xe đi phục vụ khách theo dõi bằng sổ; quyết toán chậm, khó kiểm tra chứng từ, tạm ứng treo lâu không thu hồi.

**Mục tiêu kinh doanh (con số đề xuất):**

| Mục tiêu | Chỉ số đo | Mục tiêu sau 12 tháng vận hành |
|---|---|---|
| Ra quyết định nhanh hơn | Thời điểm có báo cáo doanh thu, lãi gộp ngày | Trước 8:00 sáng hôm sau, xem được trên điện thoại |
| Khóa sổ nhanh hơn | Số ngày khóa sổ tháng | Từ ngày làm việc thứ 5 trở về trước |
| Giảm nợ xấu | Tỷ lệ nợ quá hạn trên 30 ngày | Giảm 50% so với hiện tại |
| Kiểm soát hao hụt | Hao hụt thực tế so với định mức | 100% kho và chuyến giao hàng được theo dõi |
| Bán đúng giá | Số đơn hàng áp sai giá sau kỳ điều hành | 0 |
| Giảm việc thủ công | Thời gian tính lương mỗi kỳ | Dưới 1 ngày làm việc |

---

## 2. Phạm vi

Giai đoạn này gồm ba module chính là Bán hàng (bán buôn), Tài chính – Kế toán, Nhân sự, cộng phần kho và giao hàng tối thiểu để bán hàng chạy được. Không có tồn kho thì không tính được giá vốn và lãi gộp, nên kho được đưa vào phạm vi dù không phải module độc lập.

| Module | Trong phạm vi | Mục |
|---|---|---|
| Bán hàng | Giá theo kỳ điều hành, báo giá, hợp đồng, đơn hàng bán buôn, khách hàng, công nợ phải thu, Sales thị trường hưởng hoa hồng | 4 |
| Kho và giao hàng (phục vụ bán) | Tồn theo kho, bể, mặt hàng; nhập, xuất, điều chuyển; điều xe bồn; hao hụt | 4.4 |
| Tài chính – Kế toán | Sổ cái, phải thu, phải trả, tiền và ngân hàng, thuế, hóa đơn điện tử, giá vốn, tài sản cố định, ngân sách, tạm ứng và công tác phí | 5 |
| Nhân sự | Hồ sơ, tổ chức, xếp ca, chấm công, nghỉ phép, lương, bảo hiểm, an toàn PCCC, đào tạo, KPI | 6 |
| Báo cáo và dashboard | Dashboard giám đốc trên điện thoại, báo cáo quản trị, báo cáo tài chính | 9 |

**Ngoài phạm vi:**

- Bán lẻ qua cửa hàng xăng dầu: công ty không kinh doanh bán lẻ.
- Quản lý đội xe chuyên sâu: bảo dưỡng, nhiên liệu xe, lộ trình tối ưu. Giai đoạn này chỉ gán xe và tài xế cho lệnh giao.
- Sản xuất, pha chế xăng sinh học tại kho.
- Mua hàng phức tạp (đấu thầu, nhập khẩu). Giai đoạn này chỉ gồm đơn mua từ nhà cung cấp đầu mối.

```mermaid
flowchart LR
    subgraph ERP["Hệ thống ERP – một dữ liệu dùng chung"]
        BH["Bán hàng<br/>giá · hợp đồng · đơn hàng · công nợ"]
        KHO["Kho & giao hàng<br/>tồn · nhập xuất · xe bồn · hao hụt"]
        TC["Tài chính – Kế toán<br/>sổ cái · thuế · ngân hàng · giá vốn"]
        NS["Nhân sự<br/>ca · chấm công · lương · PCCC"]
        BC["Dashboard & báo cáo"]
    end
    BH --> KHO
    BH -->|bút toán tự động| TC
    KHO -->|giá vốn| TC
    NS -->|bút toán lương| TC
    BH & TC & NS & KHO --> BC
    HD["Nhà cung cấp hóa đơn điện tử"] <--> TC
    NH["Ngân hàng"] <--> TC
    CC["Máy chấm công / app mobile"] --> NS
    TX["App tài xế / GPS xe bồn"] --> KHO
```

---

## 3. Các bên liên quan và vai trò người dùng

| Vai trò | Thiết bị chính | Việc chính trên hệ thống |
|---|---|---|
| Giám đốc / Ban giám đốc | Điện thoại | Xem dashboard, duyệt chiết khấu, duyệt chi, duyệt vượt hạn mức công nợ |
| Kế toán trưởng | Máy tính | Khóa sổ, báo cáo tài chính, thuế, kiểm soát bút toán |
| Kế toán viên (công nợ, kho, thuế, ngân hàng) | Máy tính | Hạch toán, đối chiếu, xuất hóa đơn, thu chi |
| Thủ quỹ | Máy tính | Thu chi tiền mặt, quản lý quỹ |
| Trưởng phòng kinh doanh | Máy tính + điện thoại | Bảng giá, chính sách chiết khấu, duyệt đơn, theo dõi sản lượng |
| Nhân viên kinh doanh | Điện thoại | Báo giá, tạo đơn, xem công nợ khách, nhắc nợ, đề nghị tạm ứng và quyết toán công tác |
| Sales thị trường (cộng tác viên ngoài công ty) | Điện thoại | Đăng ký khách, báo giá, tạo đơn cho khách mình mang về, theo dõi đơn và công nợ khách mình, xem và xác nhận hoa hồng. Không giữ hàng, không thu tiền |
| Quản lý kênh Sales thị trường | Máy tính + điện thoại | Duyệt hồ sơ Sales thị trường, duyệt đăng ký khách, xác minh khách mới, gán chính sách hoa hồng, duyệt bảng hoa hồng |
| Trưởng kho / thủ kho | Máy tính bảng + điện thoại | Nhập, xuất, điều chuyển, đo bể, xếp ca nhân viên kho |
| Nhân viên kho | Điện thoại | Chấm công, xem ca, xin nghỉ, xem phiếu lương |
| Điều độ vận tải | Máy tính + điện thoại | Gán xe bồn, tài xế cho lệnh xuất; duyệt tạm ứng chuyến giao hàng |
| Tài xế xe bồn | Điện thoại | Nhận lệnh, xác nhận giao nhận, chụp ảnh chứng từ, chấm công; đề nghị tạm ứng, chụp hóa đơn chi phí, quyết toán chuyến |
| Phòng Nhân sự | Máy tính | Hồ sơ, hợp đồng, lương, bảo hiểm, đào tạo |
| Cán bộ an toàn (HSE) | Điện thoại + máy tính | Chứng chỉ PCCC, sự cố, kiểm tra an toàn |
| Quản trị hệ thống (IT) | Máy tính | Người dùng, phân quyền, cấu hình, tích hợp |

**Nguyên tắc phân quyền:**

- Phân quyền theo **vai trò** (được làm gì) và theo **đơn vị** (thấy dữ liệu của chi nhánh, kho nào).
- Người lập chứng từ không được tự duyệt chứng từ của mình.
- Dữ liệu lương chỉ phòng Nhân sự, kế toán lương và ban giám đốc xem được.
- Mọi thao tác tạo, sửa, xóa, duyệt đều được ghi nhật ký (ai, lúc nào, giá trị trước và sau).

---

## 4. Module Bán hàng

Bán hàng phải chốt đúng giá theo kỳ điều hành, chặn đơn vượt hạn mức công nợ, và ra hóa đơn điện tử ngay khi giao hàng.

### 4.1 Danh mục hàng hóa và giá

| Mã | Yêu cầu | Ưu tiên |
|---|---|---|
| BR-BH-01 | Danh mục mặt hàng: xăng RON95, xăng E5 RON92, dầu DO 0,05S, DO 0,001S, dầu hỏa, dầu mazut, dầu nhờn. Đơn vị: lít thực tế và lít quy đổi 15°C; kg cho mazut; chai/thùng cho dầu nhờn | Bắt buộc |
| BR-BH-02 | Bảng giá theo kỳ điều hành: nhập giá mới kèm giờ hiệu lực (ví dụ 15:00). Hệ thống tự áp giá mới cho mọi báo giá, đơn hàng tạo từ giờ hiệu lực; lưu toàn bộ lịch sử giá | Bắt buộc |
| BR-BH-03 | Giá bán buôn theo khách / nhóm khách / vùng: chiết khấu đ/lít cố định hoặc theo bậc sản lượng tháng, có ngày hiệu lực | Bắt buộc |
| BR-BH-04 | Duyệt chiết khấu vượt ngưỡng: vượt mức nhân viên → trưởng phòng duyệt; vượt mức trưởng phòng → giám đốc duyệt trên điện thoại | Bắt buộc |
| BR-BH-05 | Cảnh báo khi giá bán thấp hơn giá vốn bình quân hiện tại (bán lỗ) | Nên có |

### 4.2 Bán buôn (đại lý, khách công nghiệp)

| Mã | Yêu cầu | Ưu tiên |
|---|---|---|
| BR-BH-10 | Quy trình báo giá → đơn hàng → lệnh xuất kho → giao hàng → hóa đơn → thu tiền; mỗi bước có trạng thái và người chịu trách nhiệm | Bắt buộc |
| BR-BH-11 | Khi lập đơn, kiểm tra hạn mức công nợ và nợ quá hạn của khách. Vượt hạn mức hoặc có nợ quá hạn thì chặn đơn và chuyển duyệt | Bắt buộc |
| BR-BH-12 | Hợp đồng nguyên tắc: sản lượng cam kết, kỳ hạn thanh toán, công thức giá; theo dõi % thực hiện hợp đồng | Bắt buộc |
| BR-BH-13 | Một đơn hàng giao nhiều lần (nhiều chuyến xe) và từ nhiều kho | Bắt buộc |
| BR-BH-14 | Phiếu giao nhận: số lít thực tế, nhiệt độ, tỷ trọng, số lít quy đổi 15°C, số niêm chì, ảnh và chữ ký xác nhận của khách | Bắt buộc |
| BR-BH-15 | Trả hàng / điều chỉnh do sai lệch số lượng, kèm hóa đơn điều chỉnh | Bắt buộc |
| BR-BH-16 | Nhân viên kinh doanh tạo báo giá, đơn hàng và xem công nợ khách ngay trên điện thoại | Bắt buộc |
| BR-BH-17 | Khách nhận hàng tại kho (tự chở): kiểm tra phương tiện, giấy tờ người nhận trước khi xuất | Nên có |

Luồng xử lý đơn bán buôn:

```mermaid
flowchart LR
    A[Nhân viên KD tạo đơn] --> B{Trong hạn mức<br/>& không nợ quá hạn?}
    B -- Có --> D[Lệnh xuất kho]
    B -- Không --> C{Cấp có thẩm quyền<br/>duyệt trên mobile?}
    C -- Duyệt --> D
    C -- Từ chối --> X[Trả lại nhân viên KD]
    D --> E[Điều độ gán xe bồn, tài xế]
    E --> F[Giao hàng, khách xác nhận<br/>lít thực tế / lít 15°C]
    F --> G[Hóa đơn điện tử]
    G --> H[Ghi nhận công nợ]
    H --> I[Thu tiền, tự khớp sao kê ngân hàng]
```

### 4.3 Khách hàng và công nợ phải thu

| Mã | Yêu cầu | Ưu tiên |
|---|---|---|
| BR-BH-30 | Hồ sơ khách hàng: mã số thuế, địa chỉ xuất hóa đơn, địa điểm giao hàng, người liên hệ, hạn mức, kỳ hạn thanh toán, nhân viên phụ trách | Bắt buộc |
| BR-BH-31 | Báo cáo tuổi nợ (0–30, 31–60, 61–90, trên 90 ngày) theo khách, nhân viên, khu vực | Bắt buộc |
| BR-BH-32 | Tự động nhắc nợ qua email / Zalo / SMS trước và sau ngày đến hạn | Nên có |
| BR-BH-33 | Đối chiếu công nợ hằng tháng, khách xác nhận trực tuyến | Nên có |
| BR-BH-34 | Báo cáo sản lượng, doanh thu, lãi gộp theo khách hàng và nhân viên kinh doanh | Bắt buộc |

### 4.4 Kho và giao hàng (phục vụ bán)

| Mã | Yêu cầu | Ưu tiên |
|---|---|---|
| BR-BH-40 | Tồn kho theo kho / bể / mặt hàng, cả lít thực tế và lít 15°C | Bắt buộc |
| BR-BH-41 | Nhập hàng từ nhà cung cấp đầu mối; điều chuyển giữa các kho | Bắt buộc |
| BR-BH-42 | Điều độ gán xe bồn, tài xế, ngăn bồn cho lệnh xuất; tài xế nhận lệnh và xác nhận giao trên điện thoại | Bắt buộc |
| BR-BH-43 | Tính hao hụt nhập, xuất, tồn chứa, vận chuyển theo định mức của công ty; vượt định mức thì cảnh báo trưởng kho và giám đốc | Bắt buộc |
| BR-BH-44 | Đo bể (thủ công hoặc đầu đo tự động) để đối chiếu tồn sổ sách và tồn thực tế | Bắt buộc |
| BR-BH-45 | Cảnh báo tồn kho dưới mức tối thiểu và số ngày tồn còn lại theo sản lượng bán bình quân | Nên có |

### 4.5 Sales thị trường (cộng tác viên hưởng hoa hồng)

Ngoài nhân viên kinh doanh, công ty mở kênh Sales thị trường: cá nhân hoặc tổ chức bên ngoài tìm khách và chốt đơn, công ty giao hàng thẳng cho khách. Vì kinh doanh xăng dầu là ngành có điều kiện, công ty luôn là bên bán: ký với khách, giao hàng, xuất hóa đơn, nhận tiền. Sales thị trường hưởng hoa hồng khi khách đã thanh toán. Đặc tả chi tiết: `specs/SPEC-BH-50-sales-thi-truong.html`.

| Mã | Yêu cầu | Ưu tiên |
|---|---|---|
| BR-BH-50 | Quản lý Sales thị trường: tự đăng ký trên điện thoại, xác minh danh tính (CCCD, tài khoản ngân hàng chính chủ, MST), ký hợp đồng cộng tác điện tử, tạm ngưng, chấm dứt | Bắt buộc |
| BR-BH-51 | Đăng ký và bảo vệ khách hàng: Sales thị trường đăng ký khách trước khi bán; hệ thống chặn trùng với khách công ty đang hoạt động và khách của Sales khác; có thời hạn bảo vệ | Bắt buộc |
| BR-BH-52 | Sales thị trường tạo báo giá, đơn hàng trên điện thoại cho khách của mình, trong phạm vi chính sách; đơn đầu tiên của khách mới phải được công ty xác minh | Bắt buộc |
| BR-BH-53 | Chính sách hoa hồng cấu hình được, có ngày hiệu lực: đ/lít theo mặt hàng, bậc sản lượng, hoặc chênh lệch so với giá sàn; Sales được nhường một phần hoa hồng thành chiết khấu cho khách | Bắt buộc |
| BR-BH-54 | Hoa hồng chỉ được ghi nhận khi khách đã thanh toán hóa đơn; giảm hoặc mất khi khách trả quá hạn; thu hồi khi hóa đơn bị điều chỉnh giảm hoặc trả hàng | Bắt buộc |
| BR-BH-55 | Bảng hoa hồng theo tháng: Sales xác nhận trên điện thoại, công ty duyệt, chi chuyển khoản, khấu trừ thuế TNCN theo quy định, cấp chứng từ khấu trừ thuế | Bắt buộc |
| BR-BH-56 | Sales thị trường chỉ thấy dữ liệu khách của mình; không thấy giá vốn, lãi gộp, khách khác; không được thu tiền hộ công ty | Bắt buộc |
| BR-BH-57 | Link / mã QR giới thiệu riêng của từng Sales thị trường để khách gửi yêu cầu báo giá, tự gắn với Sales đó | Nên có |
| BR-BH-58 | Báo cáo kênh Sales thị trường: sản lượng, doanh thu, lãi gộp sau hoa hồng, nợ quá hạn theo từng Sales và khách | Bắt buộc |

---

## 5. Module Tài chính – Kế toán

Mọi nghiệp vụ bán hàng, kho, lương tự sinh bút toán; kế toán chỉ kiểm soát và điều chỉnh, không nhập lại chứng từ.

### 5.1 Kế toán tổng hợp

| Mã | Yêu cầu | Ưu tiên |
|---|---|---|
| BR-TC-01 | Hệ thống tài khoản theo chế độ kế toán doanh nghiệp Việt Nam hiện hành | Bắt buộc |
| BR-TC-02 | Nhiều đơn vị hạch toán: công ty, chi nhánh, kho; báo cáo hợp nhất toàn công ty | Bắt buộc |
| BR-TC-03 | Bút toán tự động từ bán hàng, kho, ngân hàng, lương, khấu hao | Bắt buộc |
| BR-TC-04 | Khóa sổ theo kỳ; sau khi khóa không ai sửa được nếu kế toán trưởng chưa mở khóa | Bắt buộc |
| BR-TC-05 | Báo cáo tài chính: Bảng cân đối kế toán, Kết quả kinh doanh, Lưu chuyển tiền tệ, Thuyết minh | Bắt buộc |

### 5.2 Phải thu, phải trả

| Mã | Yêu cầu | Ưu tiên |
|---|---|---|
| BR-TC-10 | Công nợ phải thu đồng bộ từ module Bán hàng (mục 4.3) | Bắt buộc |
| BR-TC-11 | Công nợ phải trả nhà cung cấp đầu mối theo hạn; lịch thanh toán dự kiến | Bắt buộc |
| BR-TC-12 | Bù trừ công nợ giữa khách vừa mua vừa bán | Nên có |

### 5.3 Tiền và ngân hàng

| Mã | Yêu cầu | Ưu tiên |
|---|---|---|
| BR-TC-20 | Kết nối ngân hàng lấy sao kê tự động; tự khớp tiền khách chuyển khoản với hóa đơn | Bắt buộc |
| BR-TC-21 | Quỹ tiền mặt công ty, chi nhánh; cảnh báo tồn quỹ vượt mức cho phép | Bắt buộc |
| BR-TC-22 | Kế hoạch dòng tiền 13 tuần (thu dự kiến từ công nợ, chi dự kiến cho nhà cung cấp, lương, thuế) | Nên có |

### 5.4 Thuế và hóa đơn điện tử

| Mã | Yêu cầu | Ưu tiên |
|---|---|---|
| BR-TC-30 | Kết nối nhà cung cấp hóa đơn điện tử; hóa đơn có mã của cơ quan thuế; xử lý hóa đơn sai sót, điều chỉnh, thay thế | Bắt buộc |
| BR-TC-31 | Thuế GTGT, thuế bảo vệ môi trường tính theo lít cho từng mặt hàng; lập tờ khai | Bắt buộc |
| BR-TC-32 | Quỹ bình ổn giá: trích / chi theo từng kỳ điều hành (nếu công ty có nghĩa vụ – xem câu hỏi mở) | Nên có |
| BR-TC-33 | Thuế TNDN tạm tính quý, quyết toán năm | Bắt buộc |

### 5.5 Giá vốn và lợi nhuận

| Mã | Yêu cầu | Ưu tiên |
|---|---|---|
| BR-TC-40 | Giá vốn bình quân gia quyền theo kho / mặt hàng (hoặc phương pháp công ty đang áp dụng) | Bắt buộc |
| BR-TC-41 | Lãi gộp theo khách hàng, mặt hàng, kho, nhân viên kinh doanh, vùng, theo ngày | Bắt buộc |
| BR-TC-42 | Báo cáo lãi / lỗ do biến động giá trên hàng tồn kho khi đổi giá | Nên có |

### 5.6 Tài sản, chi phí và phê duyệt

| Mã | Yêu cầu | Ưu tiên |
|---|---|---|
| BR-TC-50 | Tài sản cố định (kho, bể chứa, xe bồn, thiết bị xuất nhập): khấu hao, điều chuyển, nhắc hạn kiểm định | Bắt buộc |
| BR-TC-51 | Ngân sách theo phòng ban / chi nhánh; cảnh báo khi chi vượt ngân sách | Nên có |
| BR-TC-52 | Đề nghị tạm ứng, đề nghị thanh toán duyệt nhiều cấp theo hạn mức số tiền, duyệt được trên điện thoại (tạm ứng đi công tác, giao hàng: mục 5.7) | Bắt buộc |

### 5.7 Tạm ứng và công tác phí khi lái xe phục vụ khách

Mỗi chuyến đi phục vụ khách có một hồ sơ chi phí riêng: tạm ứng trước khi đi, chụp chứng từ trong chuyến, quyết toán sau khi về. Hồ sơ này áp dụng cho hai loại chuyến:

- **Chuyến giao hàng**: tài xế xe bồn, gắn với lệnh giao hàng (mục 4.4).
- **Chuyến công tác**: nhân viên kinh doanh, kỹ thuật lái xe đi gặp khách, khảo sát, xử lý sự cố. Gắn với kế hoạch công tác.

| Mã | Yêu cầu | Ưu tiên |
|---|---|---|
| BR-TC-60 | Định mức công tác phí cấu hình được, có ngày hiệu lực: phụ cấp lưu trú theo ngày, tiền ngủ (khoán hoặc theo hóa đơn), ăn, phí cầu đường / BOT, gửi xe, nhiên liệu (cho xe không phải xe bồn). Định mức theo tuyến, vùng, khoảng cách hoặc chức danh | Bắt buộc |
| BR-TC-61 | Kế hoạch công tác cho chuyến không gắn lệnh giao: người đi, xe, khách hàng cần gặp, lộ trình, ngày đi, ngày về, mục đích | Bắt buộc |
| BR-TC-62 | Đề nghị tạm ứng tạo từ lệnh giao hàng hoặc kế hoạch công tác. Hệ thống tự gợi ý số tiền theo tuyến, số ngày và định mức; người đi chỉnh và nêu lý do nếu khác gợi ý. Tạo được trên điện thoại | Bắt buộc |
| BR-TC-63 | Duyệt tạm ứng theo hạn mức số tiền: điều độ hoặc trưởng phòng → kế toán → giám đốc nếu vượt ngưỡng. Duyệt trên điện thoại, có thông báo đẩy | Bắt buộc |
| BR-TC-64 | Chi tạm ứng bằng tiền mặt hoặc chuyển khoản vào tài khoản cá nhân; tự sinh bút toán tạm ứng; người nhận xác nhận đã nhận trên điện thoại | Bắt buộc |
| BR-TC-65 | Trong chuyến, người đi chụp hóa đơn, biên lai (BOT, ăn, nghỉ, gửi xe, sửa chữa nhỏ) bằng điện thoại, kể cả khi mất mạng. Mỗi chứng từ tự gắn chuyến, thời gian, vị trí GPS. Nhắc lấy hóa đơn ghi tên, mã số thuế công ty với khoản chi cần hóa đơn | Bắt buộc |
| BR-TC-66 | Quyết toán sau chuyến trong thời hạn quy định (đề xuất 3 ngày làm việc). Hệ thống so chi thực tế với định mức và số đã tạm ứng, tự tính số người đi phải hoàn lại hoặc công ty trả thêm | Bắt buộc |
| BR-TC-67 | Kiểm tra tự động khi quyết toán: hóa đơn trùng (số hóa đơn đã dùng ở chuyến khác), khoản chi vượt định mức phải giải trình, ngày và lộ trình chi không khớp lệnh giao / GPS thì cảnh báo người duyệt | Bắt buộc |
| BR-TC-68 | Không cho tạm ứng mới khi người đi còn khoản tạm ứng quá hạn chưa quyết toán, trừ khi giám đốc duyệt ngoại lệ | Bắt buộc |
| BR-TC-69 | Tạm ứng quá hạn: nhắc người đi và quản lý hằng ngày; quá số ngày quy định thì chuyển khấu trừ lương (BR-NS-45) | Bắt buộc |
| BR-TC-70 | Chi phí chuyến hạch toán theo chuyến, khách hàng, tuyến, xe; báo cáo lãi gộp của khách hàng **sau** chi phí giao hàng và chi phí công tác | Nên có |

Luồng tạm ứng và quyết toán một chuyến:

```mermaid
flowchart LR
    A["Lệnh giao hàng<br/>hoặc kế hoạch công tác"] --> B["Đề nghị tạm ứng<br/>gợi ý theo định mức"]
    B --> C{Còn tạm ứng<br/>quá hạn?}
    C -- Có --> C2{Giám đốc duyệt<br/>ngoại lệ?}
    C2 -- Không --> X[Từ chối]
    C2 -- Có --> D
    C -- Không --> D{Duyệt theo<br/>hạn mức}
    D -- Duyệt --> E[Chi tiền mặt / chuyển khoản]
    D -- Từ chối --> X
    E --> F["Trong chuyến:<br/>chụp hóa đơn, biên lai"]
    F --> G[Về: lập quyết toán]
    G --> H{Chi thực tế<br/>so với tạm ứng}
    H -- Ít hơn --> I[Người đi hoàn lại]
    H -- Nhiều hơn --> J[Công ty trả thêm]
    H -- Bằng --> K[Đóng hồ sơ chuyến]
    I & J --> K
    G -. quá hạn không quyết toán .-> L[Khấu trừ lương]
```

---

## 6. Module Nhân sự

Nhân viên kho làm theo ca, tài xế xe bồn làm theo chuyến, nên xếp ca, chấm công, lương và chứng chỉ an toàn là trọng tâm.

### 6.1 Hồ sơ và tổ chức

| Mã | Yêu cầu | Ưu tiên |
|---|---|---|
| BR-NS-01 | Sơ đồ tổ chức: công ty, chi nhánh, phòng ban, kho, chức danh | Bắt buộc |
| BR-NS-02 | Hồ sơ nhân viên: thông tin cá nhân, giấy tờ, hợp đồng lao động, quá trình công tác; nhắc hợp đồng sắp hết hạn | Bắt buộc |
| BR-NS-03 | Nhân viên tự cập nhật thông tin cá nhân trên điện thoại, nhân sự duyệt | Nên có |

### 6.2 Tuyển dụng và hội nhập

| Mã | Yêu cầu | Ưu tiên |
|---|---|---|
| BR-NS-10 | Yêu cầu tuyển dụng, theo dõi ứng viên, chuyển ứng viên trúng tuyển thành nhân viên | Nên có |
| BR-NS-11 | Danh sách việc hội nhập cho nhân viên mới (đào tạo an toàn, cấp bảo hộ lao động, tài khoản) | Nên có |

### 6.3 Xếp ca và chấm công

| Mã | Yêu cầu | Ưu tiên |
|---|---|---|
| BR-NS-20 | Xếp ca kho theo tuần / tháng; nhân viên xin đổi ca, trưởng kho duyệt | Bắt buộc |
| BR-NS-21 | Chấm công bằng điện thoại (GPS trong bán kính kho / văn phòng + ảnh khuôn mặt) hoặc máy chấm công | Bắt buộc |
| BR-NS-22 | Tính tăng ca, làm đêm, làm ngày lễ tết theo Bộ luật Lao động | Bắt buộc |
| BR-NS-23 | Ghi nhận chuyến của tài xế từ lệnh giao hàng để tính công | Bắt buộc |
| BR-NS-24 | Cảnh báo kho thiếu người trong ca | Nên có |

### 6.4 Nghỉ phép

| Mã | Yêu cầu | Ưu tiên |
|---|---|---|
| BR-NS-30 | Xin nghỉ trên điện thoại (từ ngày, đến ngày, loại nghỉ, lý do), số ngày tự tính, quản lý duyệt | Bắt buộc |
| BR-NS-31 | Số ngày phép còn lại, phép tồn năm trước | Bắt buộc |

### 6.5 Lương và phúc lợi

| Mã | Yêu cầu | Ưu tiên |
|---|---|---|
| BR-NS-40 | Công thức lương cấu hình được: lương tháng, lương theo ca, lương theo chuyến cho tài xế, phụ cấp, KPI sản lượng bán và thu hồi công nợ, thưởng | Bắt buộc |
| BR-NS-41 | BHXH, BHYT, BHTN, thuế TNCN; xuất báo cáo nộp cơ quan BHXH và thuế | Bắt buộc |
| BR-NS-42 | Phiếu lương xem trên điện thoại, có mật khẩu riêng | Bắt buộc |
| BR-NS-43 | Khấu trừ lương do hao hụt vượt định mức có lỗi cá nhân (kho, vận chuyển), phải có biên bản và được duyệt | Bắt buộc |
| BR-NS-44 | Chuyển lương qua ngân hàng bằng file / API | Bắt buộc |
| BR-NS-45 | Khấu trừ vào lương khoản tạm ứng công tác quá hạn chưa quyết toán (BR-TC-69), theo quy chế công ty và Bộ luật Lao động; người lao động được thông báo trước trên điện thoại | Bắt buộc |

### 6.6 An toàn, PCCC và đào tạo

| Mã | Yêu cầu | Ưu tiên |
|---|---|---|
| BR-NS-50 | Quản lý chứng chỉ PCCC, an toàn hóa chất, giấy phép lái xe chở hàng nguy hiểm; nhắc trước khi hết hạn | Bắt buộc |
| BR-NS-51 | Không cho xếp ca / gán chuyến cho người có chứng chỉ bắt buộc đã hết hạn | Bắt buộc |
| BR-NS-52 | Kế hoạch đào tạo, lịch sử đào tạo, kết quả kiểm tra | Nên có |
| BR-NS-53 | Ghi nhận sự cố an toàn (rò rỉ, cháy, tai nạn) kèm ảnh, theo dõi xử lý | Bắt buộc |

### 6.7 Đánh giá hiệu quả

| Mã | Yêu cầu | Ưu tiên |
|---|---|---|
| BR-NS-60 | KPI theo phòng ban, kho và cá nhân: sản lượng bán, thu hồi công nợ, hao hụt, giao hàng đúng hẹn, tuân thủ an toàn | Nên có |
| BR-NS-61 | Đánh giá định kỳ 6 tháng / năm, kết quả nối vào thưởng | Nên có |

---

## 7. Yêu cầu responsive (mobile và desktop)

Một hệ thống duy nhất, giao diện tự co giãn theo màn hình. Chức năng ngoài hiện trường thiết kế cho điện thoại trước; chức năng nhập liệu nặng tối ưu cho máy tính.

**Kích thước màn hình:**

| Loại | Độ rộng | Cách hiển thị |
|---|---|---|
| Điện thoại | Dưới 768 px | Một cột, menu dưới đáy, bảng dữ liệu chuyển thành dạng thẻ |
| Máy tính bảng | 768 – 1279 px | Hai cột, menu thu gọn bên trái |
| Máy tính | Từ 1280 px | Menu đầy đủ, bảng nhiều cột, nhiều bảng cạnh nhau |

**Chức năng ưu tiên trên điện thoại:**

| Vai trò | Chức năng phải dùng tốt trên điện thoại |
|---|---|
| Giám đốc | Dashboard, duyệt (chiết khấu, công nợ, chi tiền, tạm ứng vượt ngưỡng, nghỉ phép cấp quản lý), cảnh báo |
| Nhân viên kinh doanh | Báo giá, tạo đơn, công nợ khách, lịch sử mua hàng, tạm ứng và quyết toán công tác |
| Sales thị trường | Đăng ký khách, báo giá, tạo đơn, theo dõi đơn, công nợ khách của mình, hoa hồng |
| Trưởng kho / thủ kho | Nhập xuất, đo bể, xếp ca, duyệt đổi ca / nghỉ phép |
| Nhân viên kho, tài xế | Chấm công, xem ca, nhận lệnh và xác nhận giao hàng, đề nghị tạm ứng, chụp hóa đơn chi phí, quyết toán chuyến, xin nghỉ, phiếu lương, báo sự cố |

**Yêu cầu chi tiết:**

| Mã | Yêu cầu | Ưu tiên |
|---|---|---|
| BR-UX-01 | Toàn bộ chức năng dùng được trên điện thoại; chức năng trong bảng trên phải thao tác được bằng một tay | Bắt buộc |
| BR-UX-02 | Bảng dữ liệu lớn trên điện thoại hiển thị dạng thẻ, có tìm kiếm và lọc; không cuộn ngang cả trang | Bắt buộc |
| BR-UX-03 | Nút và vùng chạm tối thiểu 44 × 44 px; chữ tối thiểu 14 px trên điện thoại | Bắt buộc |
| BR-UX-04 | Cài được lên màn hình chính điện thoại (PWA hoặc app), có thông báo đẩy cho việc cần duyệt và cảnh báo | Bắt buộc |
| BR-UX-05 | Chấm công, xác nhận giao hàng, đo bể, chụp chứng từ chi phí chuyến vẫn làm được khi mất mạng; tự đồng bộ khi có mạng | Bắt buộc |
| BR-UX-06 | Dùng camera (chụp chứng từ, quét QR / mã vạch) và GPS của điện thoại | Bắt buộc |
| BR-UX-07 | Trên máy tính: phím tắt, nhập liệu hàng loạt, nhập / xuất Excel, in chứng từ | Bắt buộc |
| BR-UX-08 | Tiếng Việt mặc định; số dạng 1.234.567; ngày dd/mm/yyyy; tiền VND | Bắt buộc |
| BR-UX-09 | Trang mở trong dưới 3 giây trên mạng 4G | Bắt buộc |
| BR-UX-10 | Hỗ trợ iOS Safari, Android Chrome (2 phiên bản gần nhất); Chrome, Edge trên máy tính | Bắt buộc |
| BR-UX-11 | Chế độ tối (dark mode) | Nên có |

---

## 8. Yêu cầu phi chức năng

| Nhóm | Yêu cầu |
|---|---|
| Bảo mật | Đăng nhập một lần cho mọi module; xác thực 2 lớp bắt buộc với ban giám đốc, kế toán, nhân sự; mã hóa dữ liệu khi truyền và khi lưu |
| Phân quyền | Theo vai trò và đơn vị (mục 3); tách quyền lập và duyệt |
| Nhật ký | Ghi lại mọi thao tác tạo, sửa, xóa, duyệt; không ai xóa được nhật ký |
| Dữ liệu cá nhân | Tuân thủ quy định bảo vệ dữ liệu cá nhân của Việt Nam (Nghị định 13/2023 và văn bản thay thế nếu có) |
| Sẵn sàng | Tối thiểu 99,5% thời gian mỗi tháng (đề xuất); kho và tài xế vẫn ghi nhận được khi mất mạng |
| Sao lưu | Mất dữ liệu tối đa 15 phút; khôi phục trong tối đa 4 giờ (đề xuất) |
| Hiệu năng | 150 người dùng đồng thời (đề xuất); báo cáo tháng chạy dưới 10 giây |
| Lưu trữ | Chứng từ kế toán lưu tối thiểu 10 năm theo Luật Kế toán |
| Mở rộng | Thêm kho, chi nhánh mới bằng cấu hình, không cần lập trình |
| Hỗ trợ | Hỗ trợ 24/7 cho sự cố ảnh hưởng xuất hàng, giao hàng |

---

## 9. Tích hợp, báo cáo và dashboard

### 9.1 Tích hợp

| Hệ thống bên ngoài | Dữ liệu | Chiều |
|---|---|---|
| Đầu đo bể tự động (nếu có) | Mức, nhiệt độ, thể tích bể | Vào ERP |
| Nhà cung cấp hóa đơn điện tử | Phát hành, điều chỉnh, tra cứu hóa đơn | Hai chiều |
| Ngân hàng | Sao kê, chi lương, chi nhà cung cấp | Hai chiều |
| Cổng thuế điện tử | Tờ khai thuế | Ra ngoài |
| Cổng BHXH | Báo tăng giảm, tờ khai | Ra ngoài |
| Máy chấm công | Dữ liệu chấm công | Vào ERP |
| Zalo OA / SMS / email | Nhắc nợ, thông báo, phiếu lương | Ra ngoài |
| GPS xe bồn, app tài xế | Vị trí xe, trạng thái giao hàng | Vào ERP |

### 9.2 Dashboard giám đốc (xem trên điện thoại)

- Sản lượng (lít) và doanh thu hôm nay, tháng này, so với cùng kỳ; theo mặt hàng, khách hàng, vùng.
- Lãi gộp theo ngày, mặt hàng, khách hàng lớn.
- Công nợ phải thu: tổng, quá hạn, 10 khách nợ lớn nhất.
- Tồn kho và số ngày tồn còn lại theo mặt hàng.
- Tiền mặt và số dư ngân hàng.
- Hao hụt vượt định mức theo kho và chuyến xe.
- Tạm ứng đang treo, tạm ứng quá hạn quyết toán; chi phí chuyến trên mỗi lít giao theo tuyến.
- Việc đang chờ giám đốc duyệt.

### 9.3 Báo cáo khác

| Nhóm | Báo cáo chính |
|---|---|
| Bán hàng | Sản lượng, doanh thu theo khách / nhân viên / vùng; thực hiện hợp đồng; tuổi nợ |
| Kho và giao hàng | Nhập – xuất – tồn; hao hụt theo định mức; đối chiếu đo bể; chuyến giao hàng |
| Tài chính | Báo cáo tài chính; lãi lỗ theo khách hàng, chi nhánh; dòng tiền; thuế; tạm ứng theo người và tuổi tạm ứng; chi phí công tác theo chuyến, khách hàng, tuyến, xe |
| Nhân sự | Biến động nhân sự; chi phí lương theo đơn vị; chứng chỉ sắp hết hạn; ngày công, tăng ca, số chuyến |

Mọi báo cáo xuất được Excel và PDF.

---

## 10. Lộ trình triển khai, nghiệm thu, rủi ro và câu hỏi mở

### 10.1 Lộ trình đề xuất

Triển khai theo 4 giai đoạn; mỗi giai đoạn chỉ chuyển sang giai đoạn sau khi qua cổng nghiệm thu. Thời lượng cụ thể chốt sau khảo sát.

```mermaid
flowchart LR
    P0["GĐ 0 – Khảo sát & thiết kế<br/>chốt quy trình, dữ liệu, mẫu báo cáo"] --> G0{{"Cổng 0: BGĐ ký duyệt thiết kế"}}
    G0 --> P1["GĐ 1 – Nền tảng<br/>Tài chính + Bán buôn + Kho & giao hàng"]
    P1 --> G1{{"Cổng 1: chạy song song 1 kỳ khóa sổ, số liệu khớp"}}
    G1 --> P2["GĐ 2 – Nhân sự & lương<br/>ca, chấm công, chuyến, lương, PCCC"]
    P2 --> G2{{"Cổng 2: chạy song song 1 kỳ lương, khớp 100%"}}
    G2 --> P3["GĐ 3 – Dashboard & mở rộng<br/>toàn bộ chi nhánh, tối ưu"]
```

### 10.2 Tiêu chí nghiệm thu chung

- [ ] 100% yêu cầu **Bắt buộc** của giai đoạn đã kiểm thử đạt.
- [ ] Số liệu chạy song song với hệ thống cũ khớp (doanh thu, công nợ, tồn kho, lương).
- [ ] Người dùng chính của từng vai trò đã được đào tạo và tự làm được nghiệp vụ hằng ngày.
- [ ] Các chức năng ưu tiên trên điện thoại (mục 7) chạy được trên iPhone và Android thực tế.
- [ ] Đổi giá theo kỳ điều hành áp đúng cho mọi báo giá, đơn hàng mới.
- [ ] Đã diễn tập sao lưu và khôi phục dữ liệu.

### 10.3 Rủi ro

| Rủi ro | Ảnh hưởng | Cách giảm thiểu |
|---|---|---|
| Dữ liệu cũ (khách hàng, công nợ, tồn kho) sai, thiếu | Số dư đầu kỳ sai, mất niềm tin vào hệ thống | Làm sạch dữ liệu trước khi chuyển; kế toán trưởng ký xác nhận số dư đầu kỳ |
| Nhân viên kho, tài xế ngại dùng điện thoại | Chấm công, xác nhận giao hàng không đầy đủ | Giao diện đơn giản, đào tạo tại chỗ, trưởng kho và điều độ chịu trách nhiệm |
| Quy định về xăng dầu, hóa đơn, thuế thay đổi | Phải sửa hệ thống gấp | Tham số hóa giá, thuế, mẫu hóa đơn; hợp đồng có điều khoản cập nhật theo luật |
| Mạng tại kho hoặc trên đường giao hàng không ổn định | Gián đoạn ghi nhận xuất hàng, giao hàng | Chế độ offline (BR-UX-05); đường truyền dự phòng 4G tại kho |

### 10.4 Câu hỏi mở (cần ban giám đốc trả lời)

- [ ] Công ty có bao nhiêu kho, chi nhánh? Số người dùng dự kiến theo từng vai trò?
- [ ] Công ty là thương nhân đầu mối, thương nhân phân phối hay tổng đại lý? (Ảnh hưởng nghĩa vụ quỹ bình ổn giá, báo cáo cho Bộ Công Thương.)
- [ ] Đang dùng phần mềm kế toán, hóa đơn điện tử, chấm công, lương nào? Có cần chuyển dữ liệu bao nhiêu năm?
- [ ] Công ty có đội xe bồn riêng hay thuê vận tải?
- [ ] Định mức hao hụt công ty đang áp dụng cho từng khâu?
- [ ] Phương pháp tính giá vốn hiện tại?
- [ ] Ưu tiên triển khai trên cloud hay máy chủ tại công ty? Có yêu cầu dữ liệu đặt tại Việt Nam không?
- [ ] Ngân sách và thời điểm mong muốn go-live?
- [ ] Hạn mức duyệt (chiết khấu, công nợ, chi tiền, tạm ứng) cho từng cấp?
- [ ] Quy chế công tác phí hiện tại: khoán theo ngày / tuyến hay thanh toán theo hóa đơn thực tế? Mức cụ thể từng khoản?
- [ ] Ngoài tài xế xe bồn, những ai được tạm ứng công tác (kinh doanh, kỹ thuật)? Đi bằng xe công ty hay xe cá nhân (có khoán xăng xe không)?
- [ ] Thời hạn quyết toán sau chuyến và số ngày quá hạn thì trừ lương? Quy chế hoặc hợp đồng lao động đã có điều khoản khấu trừ chưa?
- [ ] Sales thị trường hưởng hoa hồng theo mô hình nào (đ/lít cố định, chênh lệch giá sàn, hay cả hai)? Mức cụ thể? Thời hạn bảo vệ khách bao lâu?
- [ ] Hình thức hợp đồng với Sales thị trường (cộng tác viên, môi giới thương mại) và cách khấu trừ thuế TNCN trên hoa hồng? Cần pháp chế và kế toán trưởng xác nhận.
