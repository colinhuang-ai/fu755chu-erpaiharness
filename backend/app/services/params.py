"""Tham số nghiệp vụ (giá trị đề xuất – xem SPEC-BH-10 mục 17, câu hỏi mở)."""

PARAMS = {
    "discount_limit": {"NVKD": 150, "TPKD": 300},  # đ/lít (4.4)
    "credit_over_tpkd_pct": 10,  # vượt hạn mức ≤ 10% → TP KD duyệt
    "overdue_tpkd_days": 15,  # quá hạn ≤ 15 ngày → TP KD duyệt
    "grace_days": 0,  # Q6: số ngày ân hạn
    "overdue_ignore_amount": 100_000,  # Q6: ngưỡng số dư bỏ qua
    "qty_tolerance_pct": 2,  # SL-R4: dung sai số lượng ±2%
    "gps_radius_m": 300,  # 8.1: bán kính check-in
    "clock_skew_min": 10,  # GN-R1: lệch giờ thiết bị
    "cash_limit": 20_000_000,  # TT-R5: cảnh báo thu tiền mặt
    "price_hold_hours": 24,  # GIA-R4: giữ giá khi cơ sở chốt giá theo duyệt đơn
}
