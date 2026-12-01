"""Kênh Sales thị trường (SPEC-BH-50): cộng tác viên ngoài công ty tìm khách, chốt đơn; công ty bán, giao, xuất HĐ, thu tiền;
Sales hưởng hoa hồng khi khách đã trả tiền.

- Hồ sơ Sales thị trường và vòng đời (mục 4), đăng ký và bảo vệ khách (mục 5)
- Báo giá, đơn qua kênh (mục 6) – dùng lại nghiệp vụ của module sales, thêm trường kênh và hoa hồng trên dòng
- Chính sách hoa hồng (mục 7), dòng hoa hồng theo tiền thực thu (mục 8), bảng kỳ và chi trả (mục 9), bút toán (mục 10)

API: `/api/dropship/...` cho app Sales thị trường (vai trò STT), `/api/backoffice/channel/...` cho quản lý kênh và kế toán,
`/api/dropship/public/...` cho form link giới thiệu (không đăng nhập).
"""
