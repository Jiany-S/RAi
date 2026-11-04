"""Offline public-page diagnostic; no model, network, manuscript or label access."""

import argparse
import hashlib
import json
import re
from html.parser import HTMLParser
from pathlib import Path


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.metadata = {}
        self.depth = 0
        self.parts = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "meta":
            self.metadata[attrs.get("name", attrs.get("property", ""))] = attrs.get(
                "content", ""
            )
        if tag == "blockquote" and "abstract" in attrs.get("class", ""):
            self.depth = 1
        elif self.depth and tag not in {"br", "hr", "img", "input", "meta", "link"}:
            self.depth += 1

    def handle_endtag(self, tag):
        if self.depth:
            self.depth -= 1

    def handle_data(self, data):
        if self.depth:
            self.parts.append(data)


def inspect(raw):
    page = Page()
    page.feed(raw.decode("utf-8"))
    title = page.metadata.get("citation_title", "")
    abstract = " ".join(" ".join(page.parts).split())
    if not title or not abstract:
        raise ValueError("Expected title and abstract were not found")
    return {
        "raw_sha256": hashlib.sha256(raw).hexdigest(),
        "bytes": len(raw),
        "citation_date": page.metadata.get("citation_date"),
        "citation_online_date": page.metadata.get("citation_online_date"),
        "title_lora": bool(re.search(r"\blora\b", title, re.I)),
        "title_low_rank": bool(re.search(r"low.rank", title, re.I)),
        "abstract_lora": bool(re.search(r"\blora\b", abstract, re.I)),
        "abstract_rank_decomposition": bool(re.search(r"rank decomposition", abstract, re.I)),
        "abstract_text_sha256": hashlib.sha256(abstract.encode("utf-8")).hexdigest(),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("manifest", type=Path)
    args = parser.parse_args()
    root = args.cache.resolve()
    manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
    results = []
    for record in manifest["sources"]:
        path = (root / record["filename"]).resolve()
        if not path.is_relative_to(root) or path.suffix != ".html":
            raise ValueError("Invalid cache path")
        if path.stat().st_size > 2 * 1024 * 1024:
            raise ValueError("Public-page body cap exceeded")
        observed = inspect(path.read_bytes())
        if observed != record["expected"]:
            raise ValueError(f"Snapshot/observation mismatch: {record['version_id']}")
        results.append({"version_id": record["version_id"], "snapshot_and_checks": "pass"})
    print(json.dumps({"status": "partial_metadata_probe_reproduced", "results": results}))


if __name__ == "__main__":
    main()
