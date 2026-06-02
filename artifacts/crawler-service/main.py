"""
Crawl4AI-backed crawler microservice for MyCPE One.

A small FastAPI service the Node api-server calls server-to-server. It deep-crawls
a recruiter-provided URL (following same-domain links across multiple pages) using
Crawl4AI's headless-Chromium (Playwright) strategy so JavaScript-rendered pages
(e.g. SPA careers boards whose job listings load client-side) are fully rendered
before their cleaned markdown is captured. Job-posting extraction itself happens in
the Node api-server (using the business's configured AI credential), so this service
is intentionally dumb: render, crawl, and return text.

Run: uvicorn main:app --host 127.0.0.1 --port 8000  (see start.sh / workflow)
"""

from __future__ import annotations

import asyncio
import ipaddress
import logging
import os
import socket
from typing import List
from urllib.parse import urlparse

from fastapi import FastAPI
from pydantic import BaseModel, Field

import re

from crawl4ai import AsyncWebCrawler, BrowserConfig, CrawlerRunConfig, CacheMode
from crawl4ai.deep_crawling import BFSDeepCrawlStrategy

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("crawler-service")

# Hard caps so a single agent request can never run an unbounded crawl.
MAX_PAGES_CAP = 20
MAX_DEPTH_CAP = 2
PER_PAGE_CHARS = 12000

# A realistic desktop user-agent. Some careers sites sit behind a WAF/CDN
# (e.g. CloudFront) that returns 403 to obvious headless/bot user-agents, so we
# present as a normal Chrome browser.
USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
)

# JS evaluated after render to grab the *visible* text of the page. Visible text
# excludes hidden mega-menus / hover dropdowns (which otherwise dominate a page's
# markdown and bury the real content), so it is far cleaner for extraction.
JS_VISIBLE_TEXT = "(() => (document.body ? document.body.innerText : ''))();"

# Headless Chromium rendering config shared across requests. `--no-sandbox` /
# `--disable-dev-shm-usage` are required to run Chromium in this container.
BROWSER_CFG = BrowserConfig(
    browser_type="chromium",
    headless=True,
    verbose=False,
    user_agent=USER_AGENT,
    viewport_width=1366,
    viewport_height=900,
    extra_args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
)

app = FastAPI(title="MyCPE One Crawler Service")


class CrawlRequest(BaseModel):
    url: str
    maxPages: int = Field(default=8, ge=1, le=MAX_PAGES_CAP)
    maxDepth: int = Field(default=1, ge=0, le=MAX_DEPTH_CAP)


class CrawledPage(BaseModel):
    url: str
    markdown: str


class CrawlResponse(BaseModel):
    rootUrl: str
    pages: List[CrawledPage]
    error: str | None = None


class UnsafeUrlError(ValueError):
    """Raised when a requested URL points at a non-public / internal address."""


def _ip_is_public(ip_str: str) -> bool:
    try:
        ip = ipaddress.ip_address(ip_str)
    except ValueError:
        return False
    # Block loopback, private (RFC1918), link-local (incl. 169.254.169.254
    # cloud metadata), reserved, multicast, and unspecified ranges.
    return not (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_reserved
        or ip.is_multicast
        or ip.is_unspecified
    )


def _assert_safe_url(url: str) -> None:
    """SSRF guard: only allow http/https URLs whose host resolves to public IPs.

    The recruiter-supplied URL is fetched server-side, so without this an
    attacker could target internal services (localhost, RFC1918 ranges, or the
    cloud metadata endpoint). We resolve DNS and reject if ANY resolved address
    is non-public.
    """
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https"):
        raise UnsafeUrlError("Only http and https URLs are allowed.")
    host = parsed.hostname
    if not host:
        raise UnsafeUrlError("URL has no host.")

    # Reject literal internal hostnames outright.
    lowered = host.lower()
    if lowered == "localhost" or lowered.endswith(".local") or lowered.endswith(".internal"):
        raise UnsafeUrlError("That host is not allowed.")

    try:
        infos = socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80))
    except socket.gaierror as exc:
        raise UnsafeUrlError("The host could not be resolved.") from exc

    addrs = {info[4][0] for info in infos}
    if not addrs:
        raise UnsafeUrlError("The host could not be resolved.")
    for addr in addrs:
        if not _ip_is_public(addr):
            raise UnsafeUrlError("That URL points to a non-public address and cannot be crawled.")


@app.get("/health")
async def health() -> dict:
    return {"ok": True}


def _visible_text_of(result) -> str:
    """Return the page's visible innerText captured via JS, if available.

    Crawl4AI stores js_code return values in ``js_execution_result`` as
    ``{"success": bool, "results": [...]}``. We asked for one expression
    (``JS_VISIBLE_TEXT``) so the first string result is the body innerText.
    """
    jr = getattr(result, "js_execution_result", None)
    if not isinstance(jr, dict):
        return ""
    results = jr.get("results")
    if not isinstance(results, list):
        return ""
    for item in results:
        if isinstance(item, str) and item.strip():
            return item.strip()
    return ""


def _clean_markdown(md: str) -> str:
    """Compress raw markdown into mostly-text by dropping image embeds and
    unwrapping links to their anchor text. Used as a fallback when visible
    innerText is unavailable; keeps real content without the URL/link spam that
    otherwise dominates navigation-heavy pages."""
    md = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", md)          # drop image embeds
    md = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", md)        # unwrap links -> text
    lines = []
    for ln in md.splitlines():
        ln = re.sub(r"^\s*[\*\-\+]\s*", "", ln).strip()    # strip bullet markers
        if ln:
            lines.append(ln)
    return "\n".join(lines)


def _text_of(result) -> str:
    """Best available text for extraction: prefer visible innerText, fall back
    to cleaned markdown, then raw markdown."""
    text = _visible_text_of(result)
    if not text:
        md = getattr(result, "markdown", None)
        raw = getattr(md, "raw_markdown", None) if md is not None else None
        if not isinstance(raw, str):
            raw = str(md) if md is not None else ""
        raw = raw or ""
        cleaned = _clean_markdown(raw)
        # If cleaning stripped the page down to almost nothing (e.g. a page made
        # mostly of links/images), keep the raw markdown rather than losing real
        # content and reporting a false "no readable pages".
        text = cleaned if len(cleaned) >= 40 else raw
    return text.strip()[:PER_PAGE_CHARS]


# Substrings (case-insensitive) that indicate a WAF/CDN block or anti-bot
# interstitial rather than real page content.
_BLOCK_SIGNATURES = (
    "403 error",
    "request blocked",
    "anti-bot",
    "no <body>",
    "access denied",
    "attention required",  # Cloudflare challenge
    "are you a robot",
)


def _looks_blocked(*texts: str) -> bool:
    blob = " ".join(t for t in texts if t).lower()
    return any(sig in blob for sig in _BLOCK_SIGNATURES)


@app.post("/crawl", response_model=CrawlResponse)
async def crawl(req: CrawlRequest) -> CrawlResponse:
    url = req.url.strip()
    if not url.startswith("http://") and not url.startswith("https://"):
        url = "https://" + url

    try:
        _assert_safe_url(url)
    except UnsafeUrlError as exc:
        logger.warning("rejected unsafe crawl target %s: %s", url, exc)
        return CrawlResponse(rootUrl=url, pages=[], error=str(exc))

    max_pages = min(MAX_PAGES_CAP, max(1, req.maxPages))
    max_depth = min(MAX_DEPTH_CAP, max(0, req.maxDepth))

    deep = BFSDeepCrawlStrategy(
        max_depth=max_depth,
        max_pages=max_pages,
        include_external=False,
    )
    run_cfg = CrawlerRunConfig(
        deep_crawl_strategy=deep,
        cache_mode=CacheMode.BYPASS,
        stream=False,
        verbose=False,
        # SPA careers pages do client-side routing and background polling, so they
        # rarely reach true "networkidle" — waiting for it races with in-flight
        # navigation and makes page.content() throw "page is navigating". Wait for
        # the DOM instead and give client-side JS a fixed moment to render the list.
        wait_until="domcontentloaded",
        page_timeout=30000,
        delay_before_return_html=3.0,
        # Capture the rendered *visible* text (innerText) — this drops the hidden
        # mega-menu / hover navigation that bloats markdown and buries real
        # content. See _text_of / JS_VISIBLE_TEXT.
        js_code=[JS_VISIBLE_TEXT],
        exclude_external_links=True,
        remove_overlay_elements=True,
    )

    pages: List[CrawledPage] = []
    blocked = False
    last_error: str = ""
    # SPAs that keep navigating can make Playwright's page.content() fail
    # ("page is navigating and changing the content"). First attempt scrolls the
    # page (scan_full_page) to trigger lazy-loaded listings; if that yields
    # nothing, retry WITHOUT scrolling — on aggressive SPAs the programmatic
    # scroll itself re-triggers client-side navigation and breaks content capture.
    for attempt in range(2):
        pages = []
        run_cfg = run_cfg.clone(scan_full_page=(attempt == 0))
        try:
            async with AsyncWebCrawler(config=BROWSER_CFG) as crawler:
                results = await crawler.arun(url, config=run_cfg)
                results = results if isinstance(results, list) else [results]
                for r in results:
                    if not getattr(r, "success", False):
                        err = str(getattr(r, "error_message", "") or "")
                        last_error = err or last_error
                        # Crawl4AI flags tiny no-<body> interstitials served by
                        # CloudFront/WAFs as an anti-bot failure — record that
                        # so it isn't lost if a later result fails differently.
                        if _looks_blocked(err):
                            blocked = True
                        continue
                    text = _text_of(r)
                    if len(text) < 40:
                        continue
                    # Some CDNs/WAFs (e.g. CloudFront) serve a short interstitial
                    # block page instead of the real content; don't treat it as data.
                    if _looks_blocked(text):
                        blocked = True
                        logger.warning("blocked by WAF/CDN for %s", getattr(r, "url", url))
                        continue
                    pages.append(CrawledPage(url=getattr(r, "url", url), markdown=text))
        except Exception as exc:  # noqa: BLE001 - surface a friendly error to the caller
            logger.exception("crawl failed for %s", url)
            last_error = str(exc)
            if _looks_blocked(last_error):
                blocked = True
        if pages or blocked:
            break
        if attempt == 0:
            logger.info("retrying crawl of %s (no usable pages yet)", url)
            await asyncio.sleep(2.0)

    # Treat both our own block-page detection and Crawl4AI's anti-bot detection
    # (tiny no-<body> interstitials served by CloudFront/WAFs) as a block.
    if not pages and blocked:
        logger.info("crawl of %s blocked by site WAF/CDN", url)
        return CrawlResponse(
            rootUrl=url,
            pages=[],
            error="The site blocked the request (WAF/CDN). It may be rate-limiting "
            "automated access; try again shortly.",
        )

    if not pages and last_error:
        logger.info("crawl of %s produced no pages: %s", url, last_error[:200])
        return CrawlResponse(rootUrl=url, pages=[], error=last_error[:300])

    logger.info("crawled %s -> %d pages", url, len(pages))
    return CrawlResponse(rootUrl=url, pages=pages[:max_pages])


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("CRAWLER_PORT", "8000"))
    uvicorn.run(app, host="127.0.0.1", port=port)
