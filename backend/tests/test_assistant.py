"""Trợ lý AI: tool chỉ đọc theo quyền + endpoint SSE với client Claude giả (không gọi API thật)."""

import json
from types import SimpleNamespace as NS

import pytest

from app.modules.assistant import service, tools
from app.modules.hrm.models import User
from app.extensions import db
from conftest import BO

URL = f"{BO}/assistant/chat"
Q = {"messages": [{"role": "user", "content": "Đơn nào đang chờ duyệt?"}]}


def run(user_id, name, args):
    content, is_error = tools.run_tool(db.session.get(User, user_id), name, args)
    return (content if is_error else json.loads(content)), is_error


# ---------------- Tool ----------------
def test_nvkd_only_sees_own_orders(app):
    res, err = run("u-an", "search_orders", {"status": None, "customer": None, "limit": 30})
    assert not err and res["orders"]
    assert "DH-2611-00119" not in {o["no"] for o in res["orders"]}  # đơn của u-bich
    _, err = run("u-an", "get_order", {"order_no": "DH-2611-00119"})
    assert err
    res, err = run("u-khoa", "get_order", {"order_no": "DH-2611-00119"})
    assert not err and res["no"] == "DH-2611-00119" and res["lines"]


def test_customer_lookup_and_credit_scope(app):
    res, err = run("u-an", "get_customer_credit", {"customer": "KH0012"})
    assert not err and res["customer"]["code"] == "KH0012" and "available_vnd" in res
    _, err = run("u-an", "get_customer_credit", {"customer": "Phú Lợi"})  # khách của u-bich
    assert err
    _, err = run("u-tam", "get_customer_credit", {"customer": "KH0012"})  # điều độ không xem công nợ
    assert err


def test_pipeline_and_approvals_roles(app):
    _, err = run("u-an", "get_pipeline", {})
    assert err
    res, err = run("u-hung", "get_pipeline", {})
    assert not err and res["by_status"]
    res, err = run("u-khoa", "list_pending_approvals", {})
    assert not err and res["total"] >= 1


@pytest.mark.parametrize("args", [
    {"status": None, "customer": None},                        # thiếu trường
    {"status": None, "customer": None, "limit": 5, "x": 1},     # thừa trường
    {"status": 3, "customer": None, "limit": 5},                # sai kiểu
    "không phải object",
])
def test_invalid_tool_input_is_error(app, args):
    _, err = run("u-khoa", "search_orders", args)
    assert err


# ---------------- Endpoint ----------------
class FakeStream:
    def __init__(self, events, final):
        self.events, self.final = events, final

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def __iter__(self):
        return iter(self.events)

    def get_final_message(self):
        return self.final


class FakeClient:
    """Lượt 1: Claude gọi list_pending_approvals. Lượt 2: trả lời text."""

    def __init__(self):
        self.calls = []
        self.beta = NS(messages=NS(stream=self._stream))

    def _stream(self, **kw):
        self.calls.append(kw)
        usage = NS(input_tokens=10, output_tokens=5, cache_read_input_tokens=0)
        if len(self.calls) == 1:
            block = NS(type="tool_use", id="tu_1", name="list_pending_approvals", input={})
            return FakeStream([NS(type="content_block_start", content_block=block)],
                              NS(stop_reason="tool_use", content=[block], usage=usage))
        text = NS(type="text", text="Có 2 yêu cầu chờ duyệt.")
        return FakeStream([NS(type="text", text="Có 2 yêu cầu "), NS(type="text", text="chờ duyệt.")],
                          NS(stop_reason="end_turn", content=[text], usage=usage))


def sse(res):
    return [json.loads(line[5:]) for line in res.get_data(as_text=True).splitlines() if line.startswith("data:")]


def test_chat_disabled_without_key(app, call, monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    status, body = call("post", URL, "u-khoa", Q)
    assert status == 503 and body["error"]["code"] == "assistant_disabled"
    status, body = call("get", f"{BO}/assistant/status", "u-khoa")
    assert status == 200 and body["enabled"] is False


def test_chat_requires_login_and_valid_history(app, call, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test")
    assert call("post", URL, None, Q)[0] == 401
    bad = {"messages": [{"role": "user", "content": "a"}, {"role": "user", "content": "b"}]}
    assert call("post", URL, "u-khoa", bad)[0] == 422


def test_chat_streams_tool_loop(app, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test")
    fake = FakeClient()
    monkeypatch.setattr(service, "get_client", lambda: fake)
    res = app.test_client().post(URL, json=Q, headers={"X-User-Id": "u-khoa"})
    assert res.status_code == 200 and res.mimetype == "text/event-stream"
    events = sse(res)
    assert [e["type"] for e in events] == ["tool", "text", "text", "done"]
    assert "".join(e["text"] for e in events if e["type"] == "text") == "Có 2 yêu cầu chờ duyệt."
    assert events[-1]["usage"]["input_tokens"] == 20

    first, second = fake.calls
    assert first["model"] == service.model() and first["tools"] == tools.TOOLS
    assert first["system"] == second["system"]  # system ổn định để cache trúng
    tool_result = second["messages"][-1]["content"][0]
    assert tool_result["tool_use_id"] == "tu_1" and "is_error" not in tool_result
    assert json.loads(tool_result["content"])["total"] >= 1


# ---------------- Đăng bài fanpage ----------------
from app.modules.assistant import fanpage  # noqa: E402
from app.modules.assistant.models import FanpagePost  # noqa: E402

ARTICLE = "https://vuongquocdau.com/tin-tuc/gia-dau-thang-12"
HTML = """<html><head><title>Giá dầu tháng 12</title>
<meta property="og:title" content="Giá dầu tháng 12 giảm nhẹ">
<meta property="og:description" content="Cập nhật giá DO 0,05S">
<script>var x = 1;</script></head>
<body><nav>Menu</nav><article><p>Giá dầu DO giảm 200 đ/lít từ 15:00.</p></article></body></html>"""


@pytest.fixture
def fb(monkeypatch):
    """Không gọi mạng thật: thay hàm tải HTML và hàm gọi Graph API."""
    monkeypatch.setenv("FANPAGE_SOURCE_DOMAINS", "vuongquocdau.com")
    monkeypatch.setenv("FACEBOOK_PAGE_ID", "123")
    monkeypatch.setenv("FACEBOOK_PAGE_ACCESS_TOKEN", "tok")
    monkeypatch.delenv("FANPAGE_ROLES", raising=False)
    monkeypatch.setattr(fanpage, "fetch_html", lambda url: HTML)
    posted = []

    def graph_post(path, data):
        posted.append((path, data))
        return {"id": "123_456"}

    monkeypatch.setattr(fanpage, "graph_post", graph_post)
    return posted


def turn(user_id, name, args, turn_id):
    content, is_error = tools.run_tool(db.session.get(User, user_id), name, args, turn_id=turn_id)
    return (content if is_error else json.loads(content)), is_error


def test_read_article_and_domain_allowlist(app, fb):
    res, err = turn("u-hung", "read_web_article", {"url": ARTICLE}, "t1")
    assert not err and res["title"] == "Giá dầu tháng 12 giảm nhẹ"
    assert "giảm 200" in res["text"] and "Menu" not in res["text"] and "var x" not in res["text"]
    res, err = turn("u-hung", "read_web_article", {"url": "https://shop.vuongquocdau.com/a"}, "t1")
    assert not err  # tên miền con được phép
    for bad in ("https://evil.com/?q=vuongquocdau.com", "https://vuongquocdau.com.evil.com/a", "file:///etc/passwd"):
        _, err = turn("u-hung", "read_web_article", {"url": bad}, "t1")
        assert err, bad


def test_fanpage_needs_role(app, fb):
    _, err = turn("u-an", "draft_fanpage_post", {"url": ARTICLE, "message": "Tin mới"}, "t1")  # NV KD
    assert err and "không được đăng" in _


def test_draft_then_publish_in_later_turn(app, fb):
    draft, err = turn("u-hung", "draft_fanpage_post", {"url": ARTICLE, "message": "Giá dầu giảm! Xem ngay"}, "t1")
    assert not err and draft["status"] == "Nháp" and draft["draft_no"].startswith("FB-")
    no = draft["draft_no"]

    msg, err = turn("u-hung", "publish_fanpage_post", {"draft_no": no}, "t1")  # cùng lượt → chặn
    assert err and "xác nhận" in msg and fb == []
    _, err = turn("u-khoa", "publish_fanpage_post", {"draft_no": no}, "t2")  # người khác không đăng nháp của mình
    assert err and fb == []

    res, err = turn("u-hung", "publish_fanpage_post", {"draft_no": no}, "t2")
    assert not err and res["status"] == "Đã đăng" and res["facebook_url"] == "https://www.facebook.com/123_456"
    assert fb == [("123/feed", {"message": "Giá dầu giảm! Xem ngay", "link": ARTICLE})]

    res, err = turn("u-hung", "publish_fanpage_post", {"draft_no": no}, "t3")  # không đăng lại
    assert not err and len(fb) == 1
    assert db.session.scalars(select_post(no)).one().published_by == "u-hung"


def test_publish_error_keeps_draft(app, fb, monkeypatch):
    draft, _ = turn("u-hung", "draft_fanpage_post", {"url": ARTICLE, "message": "Tin mới"}, "t1")

    def fail(path, data):
        raise fanpage.FanpageError("Facebook từ chối: token hết hạn")

    monkeypatch.setattr(fanpage, "graph_post", fail)
    msg, err = turn("u-hung", "publish_fanpage_post", {"draft_no": draft["draft_no"]}, "t2")
    assert err and "token hết hạn" in msg
    post = db.session.scalars(select_post(draft["draft_no"])).one()
    assert post.status == "Nháp" and "token" in post.last_error


def select_post(no):
    from sqlalchemy import select
    return select(FanpagePost).where(FanpagePost.no == no)
