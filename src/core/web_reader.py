"""公开网页安全读取模块（SSRF 防护 + HTML 正文提取）。"""

from __future__ import annotations

import ipaddress
import re
import socket
from html.parser import HTMLParser
from typing import Any
from urllib.parse import urlparse

import httpx

MAX_RESPONSE_BYTES = 1_500_000  # 1.5 MB 上限
MAX_TEXT_CHARS = 12_000
URL_PATTERN = re.compile(r"https?://[^\s<>\"'()\[\]{}，。；！？、]+")


class _ReadableHTMLParser(HTMLParser):
    """基于标准库的轻量 HTML 正文提取器，自动跳过脚本、样式与导航噪声。"""

    SKIP_TAGS = {"script", "style", "noscript", "svg", "iframe", "template"}
    BLOCK_TAGS = {
        "p", "div", "section", "article", "main", "header", "footer",
        "h1", "h2", "h3", "h4", "h5", "h6", "li", "tr", "br", "blockquote", "pre",
    }

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self._skip_depth = 0
        self._in_title = False
        self.title_parts: list[str] = []
        self.text_parts: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        t = tag.lower()
        if t in self.SKIP_TAGS:
            self._skip_depth += 1
            return
        if t == "title" and self._skip_depth == 0:
            self._in_title = True
        if t in self.BLOCK_TAGS and self._skip_depth == 0:
            self.text_parts.append("\n")

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t in self.SKIP_TAGS and self._skip_depth > 0:
            self._skip_depth -= 1
            return
        if t == "title":
            self._in_title = False
        if t in self.BLOCK_TAGS and self._skip_depth == 0:
            self.text_parts.append("\n")

    def handle_data(self, data: str) -> None:
        if self._skip_depth > 0:
            return
        if self._in_title:
            self.title_parts.append(data)
        else:
            self.text_parts.append(data)


def _is_blocked_ip(ip_str: str) -> bool:
    try:
        addr = ipaddress.ip_address(ip_str)
    except ValueError:
        return True
    return (
        addr.is_private
        or addr.is_loopback
        or addr.is_link_local
        or addr.is_multicast
        or addr.is_reserved
        or addr.is_unspecified
    )


def validate_public_url(raw_url: str) -> str:
    """校验 URL 仅限公开 http/https，并阻止访问本机/内网地址（防 SSRF）。"""
    url = raw_url.strip()
    if not url:
        raise ValueError("网址不能为空")

    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https"):
        raise ValueError("仅支持读取公开的 http:// 或 https:// 网页")
    if not parsed.hostname:
        raise ValueError("网址格式不正确，缺少主机名")

    host = parsed.hostname.lower()
    if host in {"localhost", "localhost.localdomain"} or host.endswith(".local"):
        raise ValueError("出于本机安全保护，不支持读取本机或内网地址")

    # 直接 IP 字面量检查
    try:
        if _is_blocked_ip(host):
            raise ValueError("出于本机安全保护，不支持读取内网或私有网段地址")
    except ValueError as e:
        if "本机安全保护" in str(e):
            raise

    # DNS 解析检查所有目标 IP
    try:
        infos = socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80))
    except socket.gaierror as e:
        raise ValueError(f"无法解析域名 {host}：{e}") from e

    if not infos:
        raise ValueError(f"域名 {host} 无有效解析记录")

    for info in infos:
        ip_str = info[4][0]
        if _is_blocked_ip(ip_str):
            raise ValueError(f"目标地址 {host} 解析到内网 IP，已拒绝读取")

    return url


def extract_urls(text: str, limit: int = 3) -> list[str]:
    """从用户输入中提取去重后的公开 URL 列表。"""
    seen: set[str] = set()
    urls: list[str] = []
    for match in URL_PATTERN.findall(text):
        cleaned = match.rstrip(".,;:!?，。；！？）)】》\"'")
        if cleaned and cleaned not in seen:
            seen.add(cleaned)
            urls.append(cleaned)
            if len(urls) >= limit:
                break
    return urls


def _clean_text(raw: str) -> str:
    lines = [re.sub(r"[ \t]+", " ", ln).strip() for ln in raw.splitlines()]
    non_empty = [ln for ln in lines if ln]
    text = "\n".join(non_empty)
    if len(text) > MAX_TEXT_CHARS:
        text = text[:MAX_TEXT_CHARS] + "\n\n...(正文已截断)"
    return text


async def fetch_public_webpage(raw_url: str) -> dict[str, Any]:
    """抓取公开网页并提取标题与干净正文。"""
    url = validate_public_url(raw_url)
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) "
            "Chrome/131.0.0.0 Safari/537.36"
        ),
        "Accept": "text/html,application/xhtml+xml,text/plain,application/json;q=0.9,*/*;q=0.8",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
    }

    async with httpx.AsyncClient(
        follow_redirects=True,
        timeout=httpx.Timeout(15.0, connect=8.0),
        max_redirects=5,
    ) as client:
        resp = await client.get(url, headers=headers)
        final_url = str(resp.url)
        # 重定向后再次校验目标地址防 SSRF 绕过
        validate_public_url(final_url)
        resp.raise_for_status()

        content_type = (resp.headers.get("content-type") or "").lower()
        raw_bytes = resp.content[:MAX_RESPONSE_BYTES]
        encoding = resp.encoding or "utf-8"
        raw_str = raw_bytes.decode(encoding, errors="replace")

    if "html" in content_type or "<html" in raw_str[:500].lower():
        parser = _ReadableHTMLParser()
        parser.feed(raw_str)
        title = re.sub(r"\s+", " ", "".join(parser.title_parts)).strip()
        text = _clean_text("".join(parser.text_parts))
    else:
        title = urlparse(final_url).path.rsplit("/", 1)[-1] or urlparse(final_url).netloc
        text = _clean_text(raw_str)

    if not title:
        title = urlparse(final_url).netloc

    if not text.strip():
        raise ValueError("网页正文为空或需要登录后才能查看")

    return {
        "url": final_url,
        "title": title[:120],
        "content": text,
        "char_count": len(text),
        "excerpt": text[:240],
    }
