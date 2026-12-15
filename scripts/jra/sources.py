"""Fetch or replay an explicit, year-specific list of official documents."""

from datetime import datetime, timezone
from hashlib import sha256
import json
from pathlib import Path
import re
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen


def read_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8-sig"))


def json_text(value):
    return json.dumps(value, ensure_ascii=False, indent=2) + "\n"


def official(url):
    parsed = urlparse(url)
    return parsed.scheme == "https" and parsed.netloc == "www.jra.go.jp"


def fetch_sources(manifest, cache, refresh=False, only=None, allowed=official):
    cache.mkdir(parents=True, exist_ok=True)
    index_path = cache / "snapshot.json"
    index = read_json(index_path) if index_path.exists() else {}
    requested = set(only or ())
    if not requested <= {source["id"] for source in manifest["sources"]}:
        raise ValueError("Unknown source ID")
    for source in manifest["sources"]:
        key, url = source["id"], source["url"]
        if requested and key not in requested:
            continue
        if not allowed(url) or not re.fullmatch(r"[a-z0-9-]+", key):
            raise ValueError(f"Invalid official source: {source}")
        previous = index.get(key, {})
        if not refresh and previous.get("url") == url and previous.get("sha256"):
            cached = cache / previous["sha256"]
            if cached.is_file() and sha256(cached.read_bytes()).hexdigest() == previous["sha256"]:
                continue
        stamp = datetime.now(timezone.utc).isoformat(timespec="seconds")
        entry = {"url": url, "retrievedAt": stamp}
        try:
            request = Request(url, headers={"User-Agent": "RaceAtlas/1.0 (public race schedule data)"})
            with urlopen(request, timeout=25) as response:
                if not allowed(response.url):
                    raise ValueError(f"Unexpected redirect: {response.url}")
                body = response.read(32_000_001)
                if not body or len(body) > 32_000_000:
                    raise ValueError("Empty or oversized response")
                suffix = Path(urlparse(url).path).suffix
                if suffix == ".pdf" and not body.startswith(b"%PDF-"):
                    raise ValueError("Response is not a PDF")
                if suffix == ".zip" and not body.startswith(b"PK"):
                    raise ValueError("Response is not a ZIP")
                digest = sha256(body).hexdigest()
                temporary_blob = cache / (digest + ".tmp")
                temporary_blob.write_bytes(body)
                temporary_blob.replace(cache / digest)
                entry.update(status=response.status, finalUrl=response.url, sha256=digest, bytes=len(body))
                for field, header in (("lastModified", "Last-Modified"), ("etag", "ETag")):
                    if response.headers.get(header):
                        entry[field] = response.headers[header]
        except (HTTPError, URLError, OSError, ValueError) as error:
            entry.update(status=getattr(error, "code", None), error=str(error))
        index[key] = entry
        temporary = index_path.with_suffix(".tmp")
        temporary.write_text(json_text(index), encoding="utf-8")
        temporary.replace(index_path)
        print(key, entry["status"], entry.get("error", ""), flush=True)
        time.sleep(0.65)
    return index


def source_bytes(cache, snapshot, key):
    entry = snapshot.get(key, {})
    digest = entry.get("sha256")
    if not digest or not re.fullmatch(r"[a-f0-9]{64}", digest):
        raise ValueError(f"Official source unavailable: {key}")
    body = (cache / digest).read_bytes()
    if sha256(body).hexdigest() != digest:
        raise ValueError(f"Hash mismatch: {key}")
    return body
