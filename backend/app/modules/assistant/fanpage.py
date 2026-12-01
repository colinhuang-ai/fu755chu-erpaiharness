"""Đăng bài lên fanpage Facebook qua Graph API, từ một bài viết trên website của công ty (vuongquocdau).

Luồng (trợ lý gọi qua tool trong `tools.py`):
  1. read_article(url)          đọc tiêu đề, mô tả, nội dung bài – chỉ URL thuộc FANPAGE_SOURCE_DOMAINS
  2. draft_post(url, message)   lưu bản nháp FB-YYMM-NNNNN, trợ lý cho người dùng xem trước
  3. publish_post(no)           đăng thật – chỉ ở lượt chat SAU lượt tạo nháp (người dùng đã xác nhận)

Cấu hình (backend/.env):
  FACEBOOK_PAGE_ID              id fanpage
  FACEBOOK_PAGE_ACCESS_TOKEN    Page access token (quyền pages_manage_posts, pages_read_engagement)
  FACEBOOK_GRAPH_VERSION        mặc định v23.0
  FANPAGE_SOURCE_DOMAINS        tên miền được phép lấy bài, cách nhau dấu phẩy; mặc định vuongquocdau.com
  FANPAGE_ROLES                 vai trò được soạn / đăng bài; mặc định GD,TPKD
"""

import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from datetime import timedelta
from html.parser import HTMLParser

from sqlalchemy import select

from app.core.clock import now
from app.core.db import new_id
from app.core.services import next_no
from app.extensions import db
from app.modules.assistant.models import FB_DRAFT, FB_PUBLISHED, FanpagePost
from app.modules.hrm.models import User

FETCH_TIMEOUT = 10
MAX_HTML_BYTES = 2_000_000
MAX_TEXT_CHARS = 6000
MAX_MESSAGE_CHARS = 5000
DRAFT_TTL = timedelta(hours=24)
USER_AGENT = "VibeERP-Assistant/1.0"


class FanpageError(Exception):
    """Lỗi nghiệp vụ trả về cho trợ lý (không phải lỗi hệ thống)."""


# ---------------- Cấu hình ----------------
def source_domains() -> list[str]:
    raw = os.getenv("FANPAGE_SOURCE_DOMAINS") or "vuongquocdau.com"
    return [d.strip().lower().lstrip(".") for d in raw.split(",") if d.strip()]


def allowed_roles() -> set[str]:
    return {r.strip() for r in (os.getenv("FANPAGE_ROLES") or "GD,TPKD").split(",") if r.strip()}


def graph_version() -> str:
    return os.getenv("FACEBOOK_GRAPH_VERSION") or "v23.0"


def configured() -> bool:
    return bool(os.getenv("FACEBOOK_PAGE_ID") and os.getenv("FACEBOOK_PAGE_ACCESS_TOKEN"))


def ensure_role(user: User) -> None:
    if user.role not in allowed_roles():
        raise FanpageError(f"Vai trò của bạn không được đăng bài fanpage (chỉ {', '.join(sorted(allowed_roles()))})")


def check_url(url: str) -> str:
    """Chỉ nhận http(s) thuộc tên miền được phép (tên miền đó hoặc tên miền con)."""
    url = (url or "").strip()
    parts = urllib.parse.urlsplit(url)
    host = (parts.hostname or "").lower()
    if parts.scheme not in ("http", "https") or not host:
        raise FanpageError("URL không hợp lệ, cần dạng https://...")
    if not any(host == d or host.endswith("." + d) for d in source_domains()):
        raise FanpageError(f"Chỉ đăng bài từ {', '.join(source_domains())}; '{host}' không thuộc danh sách")
    return url


# ---------------- Đọc bài viết ----------------
class _ArticleParser(HTMLParser):
    SKIP = {"script", "style", "noscript", "svg", "nav", "footer", "header", "form", "iframe"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.meta: dict[str, str] = {}
        self.title = ""
        self._in_title = False
        self._skip = 0
        self.chunks: list[str] = []

    def handle_starttag(self, tag, attrs):
        a = {k: v or "" for k, v in attrs}
        if tag == "meta":
            key = (a.get("property") or a.get("name") or "").lower()
            if key in ("og:title", "og:description", "og:image", "description") and a.get("content"):
                self.meta.setdefault(key, a["content"].strip())
        elif tag == "title":
            self._in_title = True
        elif tag in self.SKIP:
            self._skip += 1

    def handle_endtag(self, tag):
        if tag == "title":
            self._in_title = False
        elif tag in self.SKIP and self._skip:
            self._skip -= 1

    def handle_data(self, data):
        if self._in_title:
            self.title += data
        elif not self._skip and data.strip():
            self.chunks.append(data.strip())


class _SameDomainRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        check_url(urllib.parse.urljoin(req.full_url, newurl))  # không cho chuyển hướng ra ngoài tên miền
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def fetch_html(url: str) -> str:
    """Tải HTML của bài viết (test thay hàm này)."""
    opener = urllib.request.build_opener(_SameDomainRedirect)
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "text/html"})
    try:
        with opener.open(req, timeout=FETCH_TIMEOUT) as res:
            raw = res.read(MAX_HTML_BYTES + 1)
            charset = res.headers.get_content_charset() or "utf-8"
    except urllib.error.HTTPError as exc:
        raise FanpageError(f"Trang trả lỗi HTTP {exc.code}") from exc
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise FanpageError(f"Không tải được trang: {getattr(exc, 'reason', exc)}") from exc
    return raw[:MAX_HTML_BYTES].decode(charset, errors="replace")


def read_article(url: str) -> dict:
    url = check_url(url)
    p = _ArticleParser()
    p.feed(fetch_html(url))
    text = re.sub(r"\s+", " ", " ".join(p.chunks)).strip()
    return {
        "url": url,
        "title": p.meta.get("og:title") or p.title.strip() or None,
        "description": p.meta.get("og:description") or p.meta.get("description"),
        "image": p.meta.get("og:image"),
        "text": text[:MAX_TEXT_CHARS],
        "truncated": len(text) > MAX_TEXT_CHARS,
    }


# ---------------- Nháp & đăng ----------------
def _brief(post: FanpagePost) -> dict:
    return {
        "draft_no": post.no, "status": post.status, "url": post.source_url, "title": post.source_title,
        "message": post.message, "created_at": post.created_at.isoformat(),
        "published_at": post.published_at.isoformat() if post.published_at else None,
        "facebook_url": f"https://www.facebook.com/{post.fb_post_id}" if post.fb_post_id else None,
    }


def draft_post(user: User, url: str, message: str, turn_id: str) -> dict:
    ensure_role(user)
    url = check_url(url)
    message = (message or "").strip()
    if not message:
        raise FanpageError("Nội dung bài đăng đang trống")
    if len(message) > MAX_MESSAGE_CHARS:
        raise FanpageError(f"Nội dung dài quá {MAX_MESSAGE_CHARS} ký tự")
    try:
        title = read_article(url)["title"]
    except FanpageError:
        title = None
    post = FanpagePost(id=new_id("fb"), no=next_no("FB"), status=FB_DRAFT, source_url=url,
                       source_title=(title or "")[:500] or None, message=message, turn_id=turn_id,
                       created_by=user.id, created_at=now())
    db.session.add(post)
    db.session.commit()
    return {**_brief(post), "fanpage_configured": configured(),
            "next_step": "Cho người dùng xem nguyên văn nội dung và link, hỏi có đăng không. "
                         "Chỉ gọi publish_fanpage_post sau khi người dùng trả lời đồng ý ở tin nhắn tiếp theo."}


def graph_post(path: str, data: dict) -> dict:
    """POST lên Graph API, trả JSON (test thay hàm này)."""
    body = urllib.parse.urlencode({**data, "access_token": os.environ["FACEBOOK_PAGE_ACCESS_TOKEN"]}).encode()
    req = urllib.request.Request(f"https://graph.facebook.com/{graph_version()}/{path}", data=body, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=FETCH_TIMEOUT) as res:
            return json.loads(res.read())
    except urllib.error.HTTPError as exc:
        try:
            err = json.loads(exc.read()).get("error", {})
            msg = err.get("message") or f"HTTP {exc.code}"
        except ValueError:
            msg = f"HTTP {exc.code}"
        raise FanpageError(f"Facebook từ chối: {msg}") from exc
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise FanpageError(f"Không kết nối được Facebook: {getattr(exc, 'reason', exc)}") from exc


def publish_post(user: User, draft_no: str, turn_id: str) -> dict:
    ensure_role(user)
    post = db.session.scalars(select(FanpagePost).where(FanpagePost.no == (draft_no or "").strip())).first()
    if post is None or post.created_by != user.id:
        raise FanpageError(f"Không có bản nháp '{draft_no}' của bạn")
    if post.status == FB_PUBLISHED:
        return {**_brief(post), "note": "Bài này đã đăng trước đó, không đăng lại"}
    if post.status != FB_DRAFT:
        raise FanpageError(f"Bản nháp {post.no} đang ở trạng thái '{post.status}', không đăng được")
    if post.turn_id == turn_id:
        raise FanpageError("Chưa được đăng: người dùng phải xem bản nháp và xác nhận ở tin nhắn tiếp theo")
    if now() - post.created_at > DRAFT_TTL:
        raise FanpageError(f"Bản nháp {post.no} đã quá 24 giờ, hãy soạn lại")
    if not configured():
        raise FanpageError("Backend chưa cấu hình FACEBOOK_PAGE_ID / FACEBOOK_PAGE_ACCESS_TOKEN")
    try:
        res = graph_post(f"{os.environ['FACEBOOK_PAGE_ID']}/feed", {"message": post.message, "link": post.source_url})
    except FanpageError as exc:
        post.last_error = str(exc)
        db.session.commit()
        raise
    post.status, post.fb_post_id = FB_PUBLISHED, res.get("id")
    post.published_by, post.published_at, post.last_error = user.id, now(), None
    db.session.commit()
    return _brief(post)
