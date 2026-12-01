"""Nền dùng chung cho mọi module: DB, đồng hồ nghiệp vụ, lỗi, xác thực, nhật ký, thông báo.

Quy tắc: core không import app.modules, ngoại trừ auth.py dùng hrm.models.User."""
