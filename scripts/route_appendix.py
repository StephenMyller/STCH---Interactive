#!/usr/bin/env python3
"""Bypass the empty technical-appendix divider in the assembled web edition.

Leave manuscript source, anchors elsewhere, proof registry and Lwarp cache
unchanged. Keep a redirect at the historical URL for bookmarks.
"""
from html import escape, unescape
from html.parser import HTMLParser
from pathlib import Path
import re
import sys
from urllib.parse import urlsplit

DIVIDER = "Technical-Appendix.html"


class Anchors(HTMLParser):
    def __init__(self, source):
        super().__init__(convert_charrefs=True)
        self.starts = [0]
        self.starts.extend(m.end() for m in re.finditer("\n", source))
        self.anchors = []
        self.current = None
        self.feed(source)
        self.close()

    def handle_starttag(self, tag, attrs):
        if tag == "a":
            line, col = self.getpos()
            self.current = {
                "offset": self.starts[line - 1] + col,
                "raw": self.get_starttag_text(),
                "attrs": dict(attrs), "text": "",
            }
            self.anchors.append(self.current)

    def handle_data(self, data):
        if self.current is not None:
            self.current["text"] += data

    def handle_endtag(self, tag):
        if tag == "a":
            self.current = None


def local_path(href):
    p = urlsplit(href or "")
    return p.path if not (p.scheme or p.netloc) else ""


def named_link(source, name):
    links = [a["attrs"]["href"] for a in Anchors(source).anchors
             if a["text"].strip() == name and a["attrs"].get("href")]
    if len(links) != 1:
        raise ValueError(f"Expected exactly one {name!r} link, found {links}")
    return links[0]


def route(site):
    divider = site / DIVIDER
    original = divider.read_text(encoding="utf-8")
    # Use the divider's actual pager, not hardcoded chapter/section filenames.
    next_href = named_link(original, "Next section")
    prev_href = named_link(original, "Previous section")
    first = local_path(next_href)
    previous = local_path(prev_href)
    if not first or not previous or first == DIVIDER or previous == DIVIDER:
        raise ValueError("Unexpected appendix navigation")
    first_source = (site / first).read_text(encoding="utf-8")
    if not re.search(r'<h5\b[^>]*>\s*<span class="sectionnumber">A(?:&#x2003;|\s|</span>)', first_source):
        raise ValueError("Appendix destination is not the first lettered section")
    if local_path(named_link(first_source, "Previous section")) != DIVIDER:
        raise ValueError("Appendix A does not point back to the divider")
    if local_path(named_link((site / previous).read_text(encoding="utf-8"), "Next section")) != DIVIDER:
        raise ValueError("Previous manuscript page does not point to the divider")
    count = 0
    for page in sorted(site.glob("*.html")):
        if page == divider:
            continue
        source = page.read_text(encoding="utf-8")
        edits = []
        for a in Anchors(source).anchors:
            attrs = a["attrs"]
            if local_path(attrs.get("href")) != DIVIDER:
                continue
            is_previous = page.name == first and a["text"].strip() == "Previous section"
            target = prev_href if is_previous else next_href
            raw = a["raw"]
            new, n = re.subn(r'(\bhref\s*=\s*)(["\'])(.*?)\2',
                             lambda m: m[1]+m[2]+escape(target, quote=True)+m[2],
                             raw, count=1, flags=re.I | re.S)
            if n != 1:
                raise ValueError(f"Cannot rewrite appendix anchor in {page}")
            if "tocsection" in attrs.get("class", "").split():
                new = new[:-1] + ' data-book-appendix-root="true">'
            edits.append((a["offset"], len(raw), new))
        for offset, length, new in reversed(edits):
            source = source[:offset] + new + source[offset+length:]
        if edits:
            page.write_text(source, encoding="utf-8")
            count += len(edits)
        if any(local_path(a["attrs"].get("href")) == DIVIDER for a in Anchors(source).anchors):
            raise ValueError(f"Unrouted appendix link in {page}")
    # Old bookmarks, including old fragment links, still reach Appendix A.
    dest = escape(next_href, quote=True)
    divider.write_text(
        '<!doctype html>\n<html lang="en"><head><meta charset="utf-8">\n'
        '<meta name="viewport" content="width=device-width, initial-scale=1">\n'
        f'<meta http-equiv="refresh" content="0; url={dest}">\n'
        f'<link rel="canonical" href="{dest}">\n'
        '<title>Technical Appendix</title></head><body>'
        f'<p><a href="{dest}">Continue to Appendix A</a></p></body></html>\n',
        encoding="utf-8",
    )
    print(f"APPENDIX ROUTING: {count} links bypass the divider; {previous} <-> {first}")


if __name__ == "__main__":
    route(Path(sys.argv[1] if len(sys.argv) > 1 else "site"))
